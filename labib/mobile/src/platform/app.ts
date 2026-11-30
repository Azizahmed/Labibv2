/**
 * The phone app's model: one store the screens read (`useApp`, ui/hooks.ts) and the actions they call. It holds the
 * paired computers, the settings, the connection to the active computer (platform/link.ts) and what that computer
 * said (core/store.ts). Nothing here draws; React only subscribes.
 *
 * Pairing is the client package's: `findRoute` (core/route.ts) reaches the computer (an address on the same network, or
 * the relay), `pairWithCode` posts the 6-digit code through that route (inside the encrypted channel when the computer's
 * key came with the QR), and the token the computer answers with is kept in the secure store.
 */
import { CLOUD_READY_TIMEOUT_MS, GatewayError, pairWithCode } from '@appubot/client';
import { currentChat, mergeHosts, newId, type EventName, type GroupMessage, type Message, type MethodName, type MethodParams, type MethodResult, type Thread } from '@appubot/protocol';
import { isLocalId, localMessages, localTime, newLocalId, openQuestion, replyIdOf } from '@appubot/chat-core';
import { createStore } from '../core/observable';
import {
  EMPTY_COMPUTERS, activeComputer, addComputer, canAdd, computerFrom, noteRoute, removeComputer, setActive, sameComputer,
  type Computer, type ComputersFile,
} from '../core/computers';
import { isConnected, isTransient, type Conn } from '../core/conn';
import { applyLanguage, isRtl, resolveLang, type Lang, type LangSetting } from '../core/i18n';
import { cardAhead, cardCall, type CardPart } from '../core/cards';
import type { FormValues } from '../core/forms';
import type { ThemeSetting } from '../core/theme';
import type { UiEvent } from '@labib/genui';
import { pushRegistration, supportsPush } from '../core/push';
import { fetchWithSignal, pairingDevice, type PairInfo } from '../core/pairing';
import { cloudAddress, findRoute } from '../core/route';
import { DEFAULT_SETTINGS, type PhoneSettings } from '../core/settings';
import {
  applyEvent, dropGroupMessage, emptyData, finishesReply, markLearnedUndone, markLoading, markGroupLoading, markRead, markUnread, mergeGroupHistory, mergeHistory,
  putCardPart, putLocalGroupMessage, putMessages, settleSend, upsert, type Data,
} from '../core/store';
import { ComputerLink } from './link';
import { ensurePush, type PushAvailability } from './push';
import * as storage from './storage';

export interface Model {
  /** the saved state has been read */
  booted: boolean;
  computers: ComputersFile;
  settings: PhoneSettings;
  lang: Lang;
  conn: Conn;
  data: Data;
  /** the thread on screen (so a reply there is not marked unread) */
  openThreadId: string | null;
  /** sends that did not go (local ids): the chat shows them with Try again */
  failedSends: Record<string, { threadId: string; text: string }>;
  push: PushAvailability | { state: 'unknown' };
}

export const model = createStore<Model>({
  booted: false,
  computers: EMPTY_COMPUTERS,
  settings: DEFAULT_SETTINGS,
  lang: 'en',
  conn: { phase: 'none' },
  data: emptyData(),
  openThreadId: null,
  failedSends: {},
  push: { state: 'unknown' },
});

const patch = (f: (m: Model) => Partial<Model>) => model.set((m) => ({ ...m, ...f(m) }));
const patchData = (f: (d: Data) => Data) => model.set((m) => { const data = f(m.data); return data === m.data ? m : { ...m, data }; });

let link: ComputerLink | null = null;
let systemTags: readonly string[] = ['en'];

/* ---------- start ---------- */

/** The language the phone speaks and its direction, from the setting and the phone's own languages. */
export function languageOf(setting: LangSetting): { lang: Lang; rtl: boolean } {
  const lang = resolveLang(setting, systemTags);
  return { lang, rtl: isRtl(lang) };
}

/** Read what was saved and connect to the active computer. `tags`: the phone's languages (expo-localization). */
export async function boot(tags: readonly string[]): Promise<void> {
  systemTags = tags;
  const [computers, settings] = await Promise.all([storage.loadComputers(), storage.loadSettings()]);
  const { lang } = languageOf(settings.lang);
  applyLanguage(lang);
  patch(() => ({ booted: true, computers, settings, lang }));
  const active = activeComputer(computers);
  if (active) await connect(active);
}

/* ---------- connecting ---------- */

async function connect(c: Computer): Promise<void> {
  link?.stop();
  link = null;
  patch(() => ({ data: emptyData(), openThreadId: null, failedSends: {}, conn: { phase: 'finding' } }));
  const token = await storage.getToken(c.id);
  if (!token) { patch(() => ({ conn: { phase: 'unauthorized' } })); return; }
  const device = await storage.deviceIdentity();
  const l = new ComputerLink(c, token, device, {
    onConn: (conn) => { if (link === l) patch(() => ({ conn })); },
    onEvent: (event, payload) => { if (link === l) onEvent(event, payload); },
    onHello: (info) => { if (link === l) void onHello(info); },
    onHost: (host) => { if (link === l) noteHost(c.id, host); },
  });
  link = l;
  void l.start();
}

function onEvent(event: EventName | 'hello', payload: unknown): void {
  const done = finishesReply(event, payload);
  model.set((m) => {
    let data = applyEvent(m.data, event, payload);
    // a reply finished in a chat that isn't on screen: a dot on it
    if (done && done !== m.openThreadId) data = markUnread(data, done);
    return data === m.data ? m : { ...m, data };
  });
  if (event === 'hello') learnAddresses();
}

/** The hello's addresses for this computer join the saved ones (the Wi-Fi address may have changed since pairing). */
function learnAddresses(): void {
  const m = model.get();
  const c = activeComputer(m.computers);
  const fresh = m.data.system?.gateway.candidates;
  // a cloud computer is reached by its one public address: the addresses it knows itself are inside its container
  if (!c || !fresh?.length || cloudAddress(c)) return;
  const hosts = mergeHosts(c.hosts, fresh);
  if (hosts.length === c.hosts.length && hosts.every((h, i) => h === c.hosts[i])) return;
  void persistComputers(noteRoute(m.computers, c.id, { fresh }));
}

function noteHost(id: string, host: string): void {
  const m = model.get();
  const c = m.computers.computers.find((x) => x.id === id);
  if (!c || c.lastHost === host) return;
  void persistComputers(noteRoute(m.computers, id, { lastHost: host }));
}

async function persistComputers(file: ComputersFile): Promise<void> {
  patch(() => ({ computers: file }));
  await storage.saveComputers(file);
}

/** Set by a pairing just made: the first hello after it is when the phone asks for notification permission (never at startup). */
let askPushOnHello = false;

async function onHello(info: { resumed: boolean; protocolVersion: number }): Promise<void> {
  const open = model.get().openThreadId;
  // the stream broke and could not be continued: what is on screen may have missed events
  if (!info.resumed && open) void loadHistory(open, { fresh: true });
  const ask = askPushOnHello;
  askPushOnHello = false;
  void syncPush(ask);
}

/** The app came to the front or went to the background. */
export function setForeground(front: boolean): void {
  link?.setForeground(front);
}

export function retryConnection(): void {
  link?.retryNow();
}

/* ---------- pairing ---------- */

export type PairStep = 'finding' | 'pairing';

/**
 * Pair with a computer from what its QR (or the typed address and code) holds. Throws a `GatewayError` the screen words
 * (`bad_code`, `no_host`, `unreachable`, `limit`, ...). On success the computer is saved, its token kept safe and it
 * becomes the active one. `signal`: the person gave up (nothing is kept then; an `AbortError` is thrown).
 */
export async function pairWith(info: PairInfo, onStep?: (s: PairStep) => void, signal?: AbortSignal): Promise<Computer> {
  const m = model.get();
  const probe = { hosts: info.hosts, port: info.port, ...(info.connectId ? { connectId: info.connectId } : {}), ...(info.connectKey ? { connectKey: info.connectKey } : {}) };
  if (!canAdd(m.computers, probe)) throw new GatewayError('limit', 'Too many computers');
  const device = await storage.deviceIdentity();
  onStep?.('finding');
  const route = await findRoute(info);
  onStep?.('pairing');
  // the relay may need a moment to wake a computer: give pairing longer than a plain request gets
  // a cloud computer's link names the id its account recorded for this phone (it knows a device by that); a computer
  // asleep is woken by the connection itself, which can take minutes
  const cloud = route.kind === 'cloud';
  const res = await pairWithCode(route.baseUrl, { code: info.code, device: pairingDevice(device, info, cloud) }, signal ? fetchWithSignal(route.fetch, signal) : route.fetch, cloud ? CLOUD_READY_TIMEOUT_MS + 20_000 : 20_000);
  const computer: Computer = { ...computerFrom(info, res, newId('pc')), ...(route.host ? { lastHost: route.host } : {}) };
  await storage.setToken(computer.id, res.token);
  const { file, replacedId } = addComputer(model.get().computers, computer);
  if (replacedId) await storage.deleteToken(replacedId).catch(() => undefined);
  await persistComputers(file);
  askPushOnHello = true;
  await connect(computer);
  return computer;
}

/** Forget a computer: its token goes, and the phone shows another (or the pairing screen). The computer still lists this phone until it is removed there. */
export async function unpair(id: string): Promise<void> {
  const m = model.get();
  const wasActive = activeComputer(m.computers)?.id === id;
  // tell the computer to forget this phone while the line is up (best effort: the person may be unpairing because it is gone)
  if (wasActive && link && isConnected(m.conn)) {
    const mine = m.computers.computers.find((c) => c.id === id)?.deviceId;
    if (mine) await link.call('devices.revoke', { id: mine }, { timeoutMs: 4000 }).catch(() => undefined);
  }
  await storage.deleteToken(id).catch(() => undefined);
  const file = removeComputer(m.computers, id);
  await persistComputers(file);
  if (!wasActive) return;
  link?.stop();
  link = null;
  const next = activeComputer(file);
  if (next) await connect(next);
  else patch(() => ({ conn: { phase: 'none' }, data: emptyData(), openThreadId: null }));
}

export async function switchComputer(id: string): Promise<void> {
  const m = model.get();
  if (activeComputer(m.computers)?.id === id) return;
  const file = setActive(m.computers, id);
  await persistComputers(file);
  const c = activeComputer(file);
  if (c) await connect(c);
}

export const hasComputer = (m: Model): boolean => !!activeComputer(m.computers);
export const computerNamed = (m: Model, id: string): Computer | undefined => m.computers.computers.find((c) => c.id === id);
export { sameComputer };

/* ---------- settings ---------- */

export async function setLanguage(setting: LangSetting): Promise<{ lang: Lang; rtl: boolean }> {
  const settings = { ...model.get().settings, lang: setting };
  const out = languageOf(setting);
  applyLanguage(out.lang);
  patch(() => ({ settings, lang: out.lang }));
  await storage.saveSettings(settings);
  return out;
}

/** Light, dark, or like the phone (the screens follow at once: ui/theme.ts). */
export async function setTheme(theme: ThemeSetting): Promise<void> {
  const settings = { ...model.get().settings, theme };
  patch(() => ({ settings }));
  await storage.saveSettings(settings);
}

export async function setPushPrefs(next: Partial<PhoneSettings['push']>): Promise<void> {
  const settings = { ...model.get().settings, push: { ...model.get().settings.push, ...next } };
  patch(() => ({ settings }));
  await storage.saveSettings(settings);
  await syncPush(typeof next.on === 'boolean' && next.on);
}

/**
 * Tell the active computer this phone's notification token (or that it wants none). `ask`: the person just switched
 * them on, so the OS may ask for permission now.
 */
export async function syncPush(ask: boolean): Promise<void> {
  const m = model.get();
  if (!link || !isConnected(m.conn) || !supportsPush(m.conn.protocolVersion)) return;
  if (!m.settings.push.on) {
    await link.call('devices.setPush', { push: null }, { background: true }).catch(() => undefined);
    return;
  }
  const available = await ensurePush(ask);
  patch(() => ({ push: available }));
  if (available.state !== 'ready') return;
  await link.call('devices.setPush', { push: pushRegistration(available.token, available.platform, m.settings.push), ...(ask ? { turnOn: true } : {}) }, { background: true }).catch(() => undefined);
}

/* ---------- reading ---------- */

export function openThread(id: string | null): void {
  patch((m) => ({ openThreadId: id, data: id ? markRead(m.data, id) : m.data }));
}

/** A thread's messages: the newest page (`fresh`) or the page before what is held. */
export async function loadHistory(threadId: string, o: { fresh?: boolean } = {}): Promise<void> {
  const l = link;
  const state = model.get().data.chats[threadId];
  if (!l || state?.loading || isLocalId(threadId)) return;
  if (!o.fresh && state?.loaded && !state.hasMore) return;
  patchData((d) => markLoading(d, threadId, true));
  try {
    const held = model.get().data.messages[threadId]?.filter((m) => !isLocalId(m.id)) ?? [];
    const oldest = !o.fresh && held.length ? held[0] : undefined;
    const res = await l.call('threads.history', { id: threadId, limit: 40, ...(oldest ? { before: { createdAt: oldest.createdAt, role: oldest.role, id: oldest.id } } : {}) });
    if (link !== l) return;
    patchData((d) => mergeHistory(d, threadId, res.messages, res.hasMore));
  } catch {
    if (link === l) patchData((d) => markLoading(d, threadId, false));
  }
}

export async function loadGroupHistory(groupId: string, chatId: string | undefined, o: { fresh?: boolean } = {}): Promise<void> {
  const l = link;
  const key = chatId ?? groupId;
  const state = model.get().data.groupChats[key];
  if (!l || state?.loading) return;
  if (!o.fresh && state?.loaded && !state.hasMore) return;
  patchData((d) => markGroupLoading(d, key, true));
  try {
    const held = model.get().data.groupMessages[key]?.filter((m) => !m.id.startsWith('local:')) ?? [];
    const oldest = !o.fresh && held.length ? held[0] : undefined;
    const res = await l.call('groups.history', { id: groupId, ...(chatId ? { chatId } : {}), limit: 40, ...(oldest ? { before: oldest.createdAt } : {}) });
    if (link !== l) return;
    patchData((d) => mergeGroupHistory(d, key, res.messages, res.hasMore));
  } catch {
    if (link === l) patchData((d) => markGroupLoading(d, key, false));
  }
}

/* ---------- sending ---------- */

/** Resolves when the line is up (or after `ms`, false). */
function whenConnected(ms: number): Promise<boolean> {
  if (isConnected(model.get().conn)) return Promise.resolve(true);
  return new Promise((resolve) => {
    const off = model.subscribe(() => { if (isConnected(model.get().conn)) { clean(); resolve(true); } });
    const t = setTimeout(() => { clean(); resolve(false); }, ms);
    function clean() { off(); clearTimeout(t); }
  });
}

/** The bot's current thread, made when it has none yet. */
async function chatFor(botId: string, threadId?: string): Promise<Thread> {
  // a thread opened from the Threads list: what is said there goes to it
  const wanted = threadId ? model.get().data.threads.find((t) => t.id === threadId && t.botId === botId) : undefined;
  if (wanted) return wanted;
  const have = currentChat(model.get().data.threads, botId);
  if (have) return have;
  const made = await link!.call('threads.create', { botId });
  patchData((d) => ({ ...d, threads: upsert(d.threads, made) }));
  return made;
}

/**
 * Say something to a bot. It shows at once as a local copy (chat-core's send queue), goes with that id as its
 * `clientId` (a send repeated after a dropped line is taken once), and the computer's own messages take the copy's
 * place. `retryId`: send a failed one again. While the bot waits on a question, the words answer it instead.
 */
export async function sendToBot(botId: string, text: string, retryId?: string, inThread?: string): Promise<Sent | undefined> {
  const l = link;
  const body = text.trim();
  if (!l || !body) return;
  let thread: Thread;
  try { thread = await chatFor(botId, inThread); } catch { return; }
  const threadId = thread.id;
  const list = model.get().data.messages[threadId] ?? [];
  const question = retryId ? undefined : openQuestion(list);
  if (question) {
    await l.call('chat.answer', { questionId: question, answer: body, clientId: newLocalId() }).catch(() => undefined);
    return { threadId };
  }
  const localId = retryId ?? newLocalId();
  if (!retryId) {
    const busy = list.some((m) => m.role === 'agent' && m.status === 'streaming');
    const last = list.reduce((t, m) => Math.max(t, m.createdAt), 0);
    patchData((d) => putMessages(d, threadId, (cur) => [...cur, ...localMessages({ localId, threadId, text: body, images: [], via: 'mobile', at: localTime(Date.now(), last), withReply: !busy })]));
  } else {
    patch((m) => { const f = { ...m.failedSends }; delete f[localId]; return { failedSends: f }; });
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await link!.call('chat.send', { threadId, text: body, clientId: localId });
      patchData((d) => settleSend(d, threadId, localId, res.userMessage, res.agentMessageId));
      return { threadId, replyId: res.agentMessageId };
    } catch (e) {
      // the line failed, not the computer: it may or may not have the message, so it is sent again with the same id
      if (isTransient(e) && attempt < 2 && (await whenConnected(20_000))) continue;
      patchData((d) => putMessages(d, threadId, (cur) => cur.filter((x) => x.id !== replyIdOf(localId))));
      patch((m) => ({ failedSends: { ...m.failedSends, [localId]: { threadId, text: body } } }));
      return;
    }
  }
}

/** Send a failed message again. */
export async function retrySend(localId: string): Promise<void> {
  const f = model.get().failedSends[localId];
  const botId = f ? model.get().data.threads.find((t) => t.id === f.threadId)?.botId : undefined;
  if (f && botId) await sendToBot(botId, f.text, localId, f.threadId);
}

/** Where a message went: its chat, and the bot's reply to it (none when it answered a question). */
export interface Sent { threadId: string; replyId?: string }

/** A call to the active computer (voice mode's `voice.*`, a form's `chat.answerForm`); fails when there is no line. */
export function callComputer<M extends MethodName>(method: M, params?: MethodParams<M>, opts?: { timeoutMs?: number; background?: boolean }): Promise<MethodResult<M>> {
  if (!link) return Promise.reject(Object.assign(new Error('Not connected'), { code: 'not_connected' }));
  return link.call(method, params, opts);
}

/** Stop the bot's running turn. */
export async function stopTurn(threadId: string): Promise<void> {
  await link?.call('chat.cancel', { threadId }).catch(() => undefined);
}

/** Answer a multiple-choice question a bot asked (its option, as the person's words). */
export async function answerQuestion(questionId: string, answer: string): Promise<void> {
  await link?.call('chat.answer', { questionId, answer, clientId: newLocalId() }).catch(() => undefined);
}

/** One of the answers a request offers: allow once / always, or reject. Resolves false when it did not go. */
export async function respond(requestId: string, optionId: string): Promise<boolean> {
  if (!link) return false;
  try {
    await link.call('permissions.respond', { id: requestId, optionId });
    // the computer's `permission.resolved` removes it; drop it now so the card doesn't wait on the round trip
    patchData((d) => ({ ...d, pending: d.pending.filter((p) => p.id !== requestId) }));
    return true;
  } catch {
    return false;
  }
}

/** Say something in a group's room. */
export async function sendToGroup(groupId: string, chatId: string | undefined, text: string): Promise<void> {
  const l = link;
  const body = text.trim();
  if (!l || !body) return;
  const clientId = newLocalId();
  const now = Date.now();
  const local: GroupMessage = { id: clientId, groupId, from: { kind: 'user' }, text: body, ...(chatId ? { chatId } : {}), mentions: [], hop: 0, clientId, createdAt: now };
  patchData((d) => putLocalGroupMessage(d, local));
  try {
    const sent = await l.call('groups.send', { id: groupId, ...(chatId ? { chatId } : {}), text: body, clientId });
    patchData((d) => applyEvent(dropGroupMessage(d, chatId ?? groupId, clientId), 'group.message', sent));
  } catch {
    patchData((d) => dropGroupMessage(d, chatId ?? groupId, clientId));
  }
}

export async function stopGroup(groupId: string): Promise<void> {
  await link?.call('groups.stop', { id: groupId }).catch(() => undefined);
}

/** URL of a file the computer holds (an image the bot sent), token included. */
export const fileUrl = (file: Parameters<ComputerLink['fileUrl']>[0]): string | null => link?.fileUrl(file) ?? null;

/** A file the computer holds, read through the connection (platform/files.ts keeps it on the phone). */
export function fetchFileBytes(file: Parameters<ComputerLink['fetchBytes']>[0]): Promise<{ bytes: Uint8Array; type: string }> {
  if (!link) return Promise.reject(Object.assign(new Error('Not connected'), { code: 'not_connected' }));
  return link.fetchBytes(file);
}

/* ---------- pulling to refresh ---------- */

/**
 * The person pulled a list down: when the line is up, the computer's lists again (and the chat on screen); when it
 * isn't, a connection attempt now instead of waiting out the backoff.
 */
export async function refresh(): Promise<void> {
  const l = link;
  if (!l) return;
  if (!isConnected(model.get().conn)) { l.retryNow(); return; }
  try {
    const [bots, threads, pending] = await Promise.all([l.call('bots.list'), l.call('threads.list'), l.call('permissions.list')]);
    if (link !== l) return;
    patchData((d) => ({ ...d, bots, threads, pending }));
  } catch { /* what is on screen stays */ }
  const open = model.get().openThreadId;
  if (open) await loadHistory(open, { fresh: true });
}

/* ---------- a bot's cards, forms and what it learned ---------- */

/**
 * What the person did on a bot's card (`chat.ui`): a tick, an added or removed item and a typed value show at once
 * (the card as the computer will make it, @labib/genui's `cardAfterEvent`); the computer's own copy replaces it when
 * it comes, and a refusal puts the card back. A button press starts a turn: nothing shows ahead of it. Throws the
 * computer's words when it refuses.
 */
export async function sendCardEvent(threadId: string, messageId: string, part: CardPart, ev: UiEvent): Promise<void> {
  const l = link;
  if (!l) throw new Error('Not connected to your computer');
  const ahead = cardAhead(part, ev);
  if (ahead) patchData((d) => putCardPart(d, threadId, messageId, ahead));
  try {
    await l.call('chat.ui', cardCall(threadId, messageId, part, ev));
  } catch (e) {
    if (ahead) patchData((d) => putCardPart(d, threadId, messageId, part));
    throw e instanceof Error ? e : new Error(String(e));
  }
}

export type FormAnswer = { ok: true } | { ok: false; message: string };

/**
 * Answer a form card (`chat.answerForm`): its values, a Vault item already saved (`savedId`), or `decline`. The
 * computer's copy of the question comes back with the answer; the card shows it was sent meanwhile.
 */
export async function answerForm(questionId: string, values: FormValues, o: { decline?: boolean; savedId?: string } = {}): Promise<FormAnswer> {
  const l = link;
  if (!l) return { ok: false, message: 'Not connected to your computer' };
  try {
    await l.call('chat.answerForm', { questionId, values: o.decline ? {} : values, ...(o.decline ? { decline: true } : {}), ...(o.savedId ? { savedId: o.savedId } : {}), clientId: newLocalId() });
    return { ok: true };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

/** Take back what a bot learned from the chat on its own (`learning.undo`). Resolves false when the computer didn't. */
export async function undoLearned(id: string): Promise<boolean> {
  const l = link;
  if (!l) return false;
  try {
    await l.call('learning.undo', { id });
    patchData((d) => markLearnedUndone(d, id));
    return true;
  } catch {
    return false;
  }
}

export type { Message };

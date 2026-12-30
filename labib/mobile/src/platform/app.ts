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
import { heard, OUTWARD_RESULT_MS } from '../core/outward';
import { currentChat, mergeHosts, newId, voiceThread, type EventName, type SyncStatus, type GroupMessage, type LearnedItem, type Meeting, type MeetingSegment, type MeetingStartInput, type MeetingUpdatePatch, type Message, type MethodName, type Note, type MethodParams, type MethodResult, type SharedPage, type Snapshot, type SystemInfo, type Task, type TaskPatch, type TaskStatus, type Thread, type Workspace } from '@appubot/protocol';
import { chatsToPrefetch, isLocalId, localMessages, localTime, newLocalId, openQuestion, replyIdOf } from '@appubot/chat-core';
import { createStore } from '../core/observable';
import {
  EMPTY_COMPUTERS, activeComputer, addComputer, canAdd, computerFrom, noteRoute, removeComputer, setActive, sameComputer,
  type Computer, type ComputersFile,
} from '../core/computers';
import { codedError, errorCode, isConnected, isTransient, type Conn } from '../core/conn';
import { isConnectingPhase } from '../core/connectQuiet';
import { answerInWords, type AnswerOutcome } from '../core/answer'; // LABIB: an answer to a question that is gone
import { applyLanguage, isRtl, resolveLang, translate, type Lang, type LangSetting } from '../core/i18n';
import { cardAhead, cardCall, type CardPart } from '../core/cards';
import type { FormValues } from '../core/forms';
import type { ThemeSetting } from '../core/theme';
import type { UiEvent } from '@labib/genui';
import { isOnScreen, pushRegistration, supportsPush } from '../core/push';
import { fetchWithSignal, parsePairingText, pairingDevice, type PairInfo } from '../core/pairing';
import { cloudAddress, findRoute } from '../core/route';
import { homeOf, isCloudCopy, noteLabib, otherCopies, standIn, type Runs } from '../core/oneLabib';
import { cloudToUse, endedOf, needsCloudPairing, noteEnded, noteHome, otherHomeCopy, type Linking, type Move } from '../core/home';
import { DEFAULT_SETTINGS, type PhoneSettings } from '../core/settings';
import {
  applyEvent, dropGroupMessage, emptyData, finishesReply, markLoading, markGroupLoading, markRead, markUnread, mergeGroupHistory, mergeHistory, putLearned,
  putCardPart, putLocalGroupMessage, putMessages, settleSend, upsert, type Data,
} from '../core/store';
import {
  SWITCH_WAIT_MS, emptyWorkspaces, forgetComputer, listUnavailable, pickAction, requestSwitch, resynced, shownWorkspace, switchTimedOut, withItem, withList,
  type Shown, type Switching, type WorkspacesModel,
} from '../core/workspaces';
import type { Mark } from '@labib/workspaces/marks';
import { emptyTasks, tasksAnswered, tasksNotRead, tasksOnArrival, withTask, type PhoneTasks } from '../core/tasks';
import { rosterToKeep, shownRoster, type KeptRoster } from '../core/rosterKept';
import { emptyNotes, withNote, type NoteSave, type PhoneNotes } from '../core/notes';
import {
  buildPhoneComposioPrompt,
  buildPhoneMeetingNoteBody,
  buildPhoneMinutesPrompt,
  emptyMeetings,
  withMeeting,
  type PhoneMeetings,
} from '../core/meetings';
import { parseMobileCache, serializeMobileCache, type MobileCacheData } from '../core/localCache';
import {
  CLOUD_SEND_WAIT_MS, LOCAL_SEND_WAIT_MS, addOutboxItem, dropOutboxForComputer, dueOutboxItems, emptyOutbox, expireOutboxItems,
  failOutboxForComputer, isLocalThreadId, localThreadIdFor, mergeOutboxItems, patchOutboxItem, removeOutboxItem, rethreadOutbox,
  type Outbox, type OutboxItem, type QueuedBotSend, type QueuedGroupSend, type QueuedTaskAdd, type QueuedTaskUpdate,
} from '../core/outbox';
import { ComputerLink } from './link';
import { ensurePush, forgetPushToken, type PushAvailability } from './push';
import * as storage from './storage';

export interface Model {
  /** the saved state has been read */
  booted: boolean;
  computers: ComputersFile;
  settings: PhoneSettings;
  lang: Lang;
  conn: Conn;
  data: Data;
  /** its agents as this phone last saw them, on screen until its hello comes (core/rosterKept.ts) */
  kept: KeptRoster | null;
  /** the thread on screen (so a reply there is not marked unread) */
  openThreadId: string | null;
  /** sends that did not go (local ids): the chat shows them with Try again */
  failedSends: Record<string, { threadId: string; text: string }>;
  push: PushAvailability | { state: 'unknown' };
  /** the paired computers' workspaces and a switch under way (core/workspaces.ts) */
  workspaces: WorkspacesModel;
  /** My tasks on the computer on screen (core/tasks.ts) */
  tasks: PhoneTasks;
  /** Notes on the computer on screen (core/notes.ts): read once the person opens them, cached locally */
  notes: PhoneNotes;
  /** full note bodies cached on this phone for instant offline reading */
  noteBodies: Record<string, Note>;
  /** Meetings on the computer on screen (core/meetings.ts): read once the person opens them */
  meetings: PhoneMeetings;
  /** full meeting transcripts cached on this phone */
  meetingBodies: Record<string, Meeting>;
  /** shared pages & dashboards last seen on the cloud computer */
  shares: SharedPage[];
  sharesLoaded: boolean;
  /** queued bot/group messages and task edits waiting for the computer to wake or reconnect (core/outbox.ts) */
  outbox: Outbox;
  /** when the current connecting/waking attempt began (for quiet-connect timing across screen transitions) */
  connSince: number;
  /** where the person's Labib runs now, as the computer on screen says; null: it is on that computer alone, or not known (core/oneLabib.ts) */
  runs: Runs | null;
  /* where Labib works (core/home.ts), beside what is kept with each computer */
  /** a move under way, as the computer on screen says */
  move: Move | null;
  /** when the computer on screen last swapped changes with the cloud */
  copyAt: number | null;
  /** the computer on screen was looked for in full and didn't answer */
  unreached: boolean;
  /** the cloud computer didn't answer a moment ago */
  cloudAway: boolean;
  /** getting the cloud computer paired by itself */
  linking: Linking;
}

export const model = createStore<Model>({
  booted: false,
  computers: EMPTY_COMPUTERS,
  settings: DEFAULT_SETTINGS,
  lang: 'en',
  conn: { phase: 'none' },
  data: emptyData(),
  kept: null,
  openThreadId: null,
  failedSends: {},
  push: { state: 'unknown' },
  workspaces: emptyWorkspaces(),
  tasks: emptyTasks(),
  notes: emptyNotes(),
  noteBodies: {},
  meetings: emptyMeetings(),
  meetingBodies: {},
  shares: [],
  sharesLoaded: false,
  outbox: emptyOutbox(),
  connSince: 0,
  runs: null,
  move: null,
  copyAt: null,
  unreached: false,
  cloudAway: false,
  linking: 'none',
});

const patch = (f: (m: Model) => Partial<Model>) => model.set((m) => ({ ...m, ...f(m) }));
const patchData = (f: (d: Data) => Data) => model.set((m) => { const data = f(m.data); return data === m.data ? m : { ...m, data }; });

let link: ComputerLink | null = null;
type ComputerEventListener = (event: EventName | 'hello', payload: unknown) => void;
const computerEventListeners = new Set<ComputerEventListener>();

/** Subscribe directly to computer events without going through the reactive model store. */
export function onComputerEvent(fn: ComputerEventListener): () => void {
  computerEventListeners.add(fn);
  return () => { computerEventListeners.delete(fn); };
}
/** the computer the link is to */
let linkComputer: string | null = null;
/** how many times a computer was connected to: the newest one counts */
let connects = 0;
/**
 * each computer's list as this phone last saw it: a switch back shows it at once while it is asked again, and it is kept
 * in the secure store too (storage.keptTasks), so the next launch shows it at once
 */
const keptTasks = new Map<string, Task[]>();

/** The list kept from an earlier launch, on screen while nothing newer is: the computer's own answer hasn't come. */
async function restoreTasks(id: string): Promise<void> {
  const items = await storage.keptTasks.load(id).catch(() => null);
  if (!items || linkComputer !== id || keptTasks.has(id)) return;
  keptTasks.set(id, items);
  patch((m) => (m.tasks.stale && !m.tasks.loaded ? { tasks: tasksOnArrival(items) } : {}));
}

/** each computer's agents as this phone last saw them, for its next launch and for a switch back (core/rosterKept.ts) */
const keptRosters = new Map<string, KeptRoster>();
/** a change waits this long before it is written: a reply changes its chat's last line often */
const KEEP_ROSTER_MS = 4000;
let rosterTimer: ReturnType<typeof setTimeout> | null = null;

async function restoreRoster(id: string): Promise<void> {
  const kept = await storage.keptRoster.load(id).catch(() => null);
  if (!kept || linkComputer !== id || keptRosters.has(id)) return;
  keptRosters.set(id, kept);
  patch((m) => (m.data.hydrated ? {} : { kept }));
}

/** Keep the agents on screen now, if they are that of a computer still paired and connected. */
function keepRoster(): void {
  if (rosterTimer) clearTimeout(rosterTimer);
  rosterTimer = null;
  const id = linkComputer;
  const m = model.get();
  if (!id || !m.data.hydrated || !isConnected(m.conn) || !m.computers.computers.some((c) => c.id === id)) return;
  const kept = rosterToKeep(m.data);
  keptRosters.set(id, kept);
  void storage.keptRoster.save(id, kept).catch(() => undefined);
}
const keepRosterSoon = (): void => { rosterTimer ??= setTimeout(keepRoster, KEEP_ROSTER_MS); };

/** each computer's cached chats, group rooms, notes, shares and outbox (core/localCache.ts) */
const keptCaches = new Map<string, MobileCacheData>();
const KEEP_CACHE_MS = 2500;
let cacheTimer: ReturnType<typeof setTimeout> | null = null;

function applyLocalCache(id: string, cache: MobileCacheData): void {
  if (linkComputer !== id) return;
  model.set((m) => {
    const messages = { ...m.data.messages };
    const chats = { ...m.data.chats };
    for (const [tid, entry] of Object.entries(cache.messages)) {
      if (!messages[tid]?.length && entry.messages.length) {
        messages[tid] = entry.messages;
        chats[tid] = { hasMore: entry.hasMore, loading: false, loaded: false };
      }
    }
    const groupMessages = { ...m.data.groupMessages };
    const groupChats = { ...m.data.groupChats };
    for (const [gid, entry] of Object.entries(cache.groupMessages)) {
      if (!groupMessages[gid]?.length && entry.messages.length) {
        groupMessages[gid] = entry.messages;
        groupChats[gid] = { hasMore: entry.hasMore, loading: false, loaded: false };
      }
    }
    const outbox = mergeOutboxItems(m.outbox, cache.outbox);
    const failedSends = { ...m.failedSends };
    let tasks = m.tasks;
    for (const item of cache.outbox) {
      if (item.kind === 'bot') {
        const cur = messages[item.threadId] ?? [];
        if (!cur.some((x) => x.id === item.localId || x.clientId === item.localId)) {
          const last = cur.reduce((t, x) => Math.max(t, x.createdAt), 0);
          const busy = cur.some((x) => x.role === 'agent' && x.status === 'streaming');
          messages[item.threadId] = [...cur, ...localMessages({ localId: item.localId, threadId: item.threadId, text: item.text, images: [], via: 'mobile', at: localTime(item.sentAt, last), withReply: item.state !== 'failed' && !busy })];
        }
        if (item.state === 'failed') failedSends[item.localId] = { threadId: item.threadId, text: item.text };
      } else if (item.kind === 'group') {
        const key = item.chatId ?? item.groupId;
        const cur = groupMessages[key] ?? [];
        if (!cur.some((x) => x.id === item.localId || x.clientId === item.localId)) {
          const local: GroupMessage = { id: item.localId, groupId: item.groupId, from: { kind: 'user' }, text: item.text, ...(item.chatId ? { chatId: item.chatId } : {}), mentions: [], hop: 0, clientId: item.localId, createdAt: item.sentAt };
          groupMessages[key] = [...cur, local].sort((a, b) => a.createdAt - b.createdAt);
        }
      } else if (item.kind === 'task_add' && item.state !== 'failed') {
        if (!tasks.items.some((t) => t.id === item.localId)) {
          const localTask: Task = {
            id: item.localId, title: item.title, notes: '', status: item.status, priority: 'normal',
            assignee: { kind: 'person' }, shared: false, blockedBy: [], source: { kind: 'person' }, suggested: [],
            createdAt: item.sentAt, updatedAt: item.sentAt,
          };
          tasks = { ...tasks, items: withTask(tasks.items, localTask), loaded: true };
        }
      }
    }
    const notes: PhoneNotes = !m.notes.loaded && cache.notes.length
      ? { ...m.notes, items: cache.notes, loaded: true }
      : m.notes;
    const noteBodies = Object.keys(cache.noteBodies).length ? { ...cache.noteBodies, ...m.noteBodies } : m.noteBodies;
    const shares = !m.sharesLoaded && cache.shares.length ? cache.shares : m.shares;
    const sharesLoaded = m.sharesLoaded || cache.shares.length > 0;
    return {
      ...m,
      data: { ...m.data, messages, chats, groupMessages, groupChats },
      notes,
      noteBodies,
      shares,
      sharesLoaded,
      outbox,
      failedSends,
      tasks,
    };
  });
}

async function restoreLocalCache(id: string): Promise<void> {
  const raw = await storage.sealedCache?.load(id).catch(() => null);
  if (!raw || linkComputer !== id || keptCaches.has(id)) return;
  const parsed = parseMobileCache(raw, id);
  if (!parsed) return;
  keptCaches.set(id, parsed);
  applyLocalCache(id, parsed);
  pumpOutbox();
}

function keepLocalCache(): void {
  if (cacheTimer) clearTimeout(cacheTimer);
  cacheTimer = null;
  const id = linkComputer;
  const m = model.get();
  if (!id || !m.computers.computers.some((c) => c.id === id)) return;
  const outboxForId = m.outbox.items.filter((x) => x.computerId === id);
  const hasAny = Object.keys(m.data.messages).length > 0
    || Object.keys(m.data.groupMessages).length > 0
    || m.notes.items.length > 0
    || Object.keys(m.noteBodies).length > 0
    || m.shares.length > 0
    || outboxForId.length > 0;
  if (!hasAny) return;
  const json = serializeMobileCache({
    data: m.data,
    notes: m.notes.items,
    noteBodies: m.noteBodies,
    shares: m.shares,
    outbox: outboxForId,
    openThreadId: m.openThreadId,
  });
  const parsed = parseMobileCache(json, id);
  if (parsed) keptCaches.set(id, parsed);
  void storage.sealedCache?.save(id, json).catch(() => undefined);
}
const keepLocalCacheSoon = (): void => { cacheTimer ??= setTimeout(keepLocalCache, KEEP_CACHE_MS); };

/** What is kept of a computer is forgotten, here and in the secure store: unpaired, forgotten, or this phone removed there. */
async function forgetKept(id: string): Promise<void> {
  keptTasks.delete(id);
  keptRosters.delete(id);
  keptCaches.delete(id);
  patch((m) => ({ outbox: dropOutboxForComputer(m.outbox, id) }));
  if (linkComputer === id) {
    if (rosterTimer) clearTimeout(rosterTimer);
    rosterTimer = null;
    if (cacheTimer) clearTimeout(cacheTimer);
    cacheTimer = null;
    patch((m) => (m.kept ? { kept: null } : {}));
  }
  await Promise.all([
    storage.keptTasks.clear(id).catch(() => undefined),
    storage.keptRoster.clear(id).catch(() => undefined),
    storage.sealedCache?.clear(id).catch(() => undefined),
  ]);
}
let systemTags: readonly string[] = ['en'];

/* ---------- start ---------- */

/** The language the phone speaks and its direction, from the setting and the phone's own languages. */
export function languageOf(setting: LangSetting): { lang: Lang; rtl: boolean } {
  const lang = resolveLang(setting, systemTags);
  return { lang, rtl: isRtl(lang) };
}

/** Max time boot waits for local cached roster/tasks/chats before revealing the first frame (never stalls launch). */
const BOOT_CACHE_WAIT_MS = 250;

/** Read what was saved, preload local cache for instant first paint, and connect to the active computer in background. */
export async function boot(tags: readonly string[]): Promise<void> {
  systemTags = tags;
  const [computers, settings, lists] = await Promise.all([storage.loadComputers(), storage.loadSettings(), storage.loadWorkspaceLists().catch(() => ({}))]);
  const { lang } = languageOf(settings.lang);
  applyLanguage(lang);
  const active = activeComputer(computers);
  if (active) {
    // preload cached roster, tasks, and sealed chats/notes/outbox in parallel, bounded to BOOT_CACHE_WAIT_MS so the
    // very first painted frame after splash already has full content with zero flash of empty state
    const preload = Promise.all([
      storage.keptRoster.load(active.id).then((k) => { if (k) keptRosters.set(active.id, k); }).catch(() => undefined),
      storage.keptTasks.load(active.id).then((items) => { if (items) keptTasks.set(active.id, items); }).catch(() => undefined),
      storage.sealedCache?.load(active.id).then((raw) => {
        if (!raw) return;
        const parsed = parseMobileCache(raw, active.id);
        if (parsed) keptCaches.set(active.id, parsed);
      }).catch(() => undefined),
    ]);
    await Promise.race([preload, new Promise<void>((r) => setTimeout(r, BOOT_CACHE_WAIT_MS))]);
  }
  patch(() => ({
    booted: true,
    computers,
    settings,
    lang,
    workspaces: { lists, switching: null },
    ...(active ? { kept: keptRosters.get(active.id) ?? null, tasks: tasksOnArrival(keptTasks.get(active.id)) } : {}),
  }));
  if (active) void connect(active);
}

/* ---------- connecting ---------- */

/** `same`: the computer holds the Labib that is on screen already, so what is shown stays while it answers */
async function connect(c: Computer, same = false): Promise<void> {
  if (rosterTimer) keepRoster();
  if (cacheTimer) keepLocalCache();
  stopPrefetch();
  clearOutboxTimer();
  link?.stop();
  link = null;
  const turn = ++connects;
  endSwitching();
  linkComputer = c.id;
  if (homeTimer) { clearTimeout(homeTimer); homeTimer = null; }
  if (followTimer) { clearTimeout(followTimer); followTimer = null; }
  stopLooking();
  const now = Date.now();
  // said of one computer: nothing of it is the next one's
  patch(() => ({ move: null, copyAt: null, unreached: false, linking: 'none', connSince: now }));
  if (same) patch(() => ({ conn: { phase: 'finding' } }));
  else {
    patch(() => ({
      data: emptyData(),
      kept: keptRosters.get(c.id) ?? null,
      openThreadId: null,
      failedSends: {},
      conn: { phase: 'finding' },
      tasks: tasksOnArrival(keptTasks.get(c.id)),
      notes: emptyNotes(),
      noteBodies: {},
      meetings: emptyMeetings(),
      meetingBodies: {},
      shares: [],
      sharesLoaded: false,
      runs: null,
    }));
    const cached = keptCaches.get(c.id);
    if (cached) applyLocalCache(c.id, cached);
    if (!keptTasks.has(c.id)) void restoreTasks(c.id);
    if (!keptRosters.has(c.id)) void restoreRoster(c.id);
    if (!keptCaches.has(c.id)) void restoreLocalCache(c.id);
  }
  const [token, device] = await Promise.all([storage.getToken(c.id), storage.deviceIdentity()]);
  if (turn !== connects) return; // another computer was chosen meanwhile
  if (!token) { patch(() => ({ conn: { phase: 'unauthorized' } })); void forgetKept(c.id); return; }
  const l = new ComputerLink(c, token, device, {
    onConn: (conn) => {
      if (link !== l) return;
      patch((m) => ({
        conn,
        connSince: conn.phase === 'connected' ? 0 : isConnectingPhase(conn.phase) ? (m.connSince || Date.now()) : m.connSince,
      }));
      if (conn.phase === 'connected') {
        patch(() => ({ unreached: false, ...(cloudAddress(c) ? { cloudAway: false } : {}) }));
        if (cloudAddress(c)) cloudAwayAt = 0;
      }
      // the computer removed this phone: what it kept of that computer's tasks and agents goes too
      if (conn.phase === 'unauthorized') void forgetKept(c.id);
      if (conn.phase === 'unauthorized') void leaveCopy(c.id);
      if (conn.phase === 'unauthorized' || conn.phase === 'incompatible') failPendingForComputer(c.id);
    },
    onLost: () => { if (link === l) lost(c.id); },
    onEvent: (event, payload) => {
      if (link !== l) return;
      for (const fn of computerEventListeners) fn(event, payload);
      if (event === 'voice.live.event' || event === 'voice.speak.audio') return;
      // the computer's workspaces changed (made, renamed, muted, archived): the switcher's list follows
      if (event === 'workspaces.updated') setWorkspaces(c.id, (payload as { items: Workspace[] }).items);
      // My tasks changed on the computer (from its window, another phone or a bot): read the list again
      if (event === 'tasks.changed') void loadTasks();
      // Notes changed on the computer (its window, another phone, a bot): the list again, once the person opened Notes
      if (event === 'notes.changed' && model.get().notes.opened) void loadNotes();
      // Meetings changed on the computer: refresh once the person opened Meetings
      if (event === 'meetings.changed' && model.get().meetings.opened) void loadMeetings();
      // where the person's Labib runs moved
      if (event === 'sync.updated') heardSync(c.id, payload as SyncStatus);
      onEvent(event, payload);
      if (event === 'system.updated' || event === 'hello') noteCloudState(c.id);
    },
    onHello: (info) => { if (link === l) void onHello(info, l, c.id); },
    onHost: (host) => { if (link === l) noteHost(c.id, host); },
  });
  link = l;
  void l.start();
}

/** what changes the agents' lists */
const ROSTER_EVENTS: ReadonlySet<string> = new Set(['hello', 'bot.updated', 'bot.deleted', 'thread.updated', 'thread.deleted', 'message.created', 'message.completed', 'group.updated', 'group.removed']);
/** what changes cached chat/group histories */
const CACHE_EVENTS: ReadonlySet<string> = new Set(['message.created', 'message.completed', 'group.message', 'thread.deleted', 'bot.deleted', 'group.removed']);

function onEvent(event: EventName | 'hello', payload: unknown): void {
  const done = finishesReply(event, payload);
  model.set((m) => {
    let data = applyEvent(m.data, event, payload);
    // a reply finished in a chat that isn't on screen: a dot on it
    if (done && done !== m.openThreadId) data = markUnread(data, done);
    // a message confirmed by the computer absorbs its queued outbox entry
    let outbox = m.outbox;
    if (event === 'message.created') {
      const cid = (payload as Message).clientId;
      if (cid && isLocalId(cid)) outbox = removeOutboxItem(outbox, cid);
    } else if (event === 'group.message') {
      const cid = (payload as GroupMessage).clientId;
      if (cid && isLocalId(cid)) outbox = removeOutboxItem(outbox, cid);
    }
    return data === m.data && outbox === m.outbox ? m : { ...m, data, outbox };
  });
  if (event === 'hello') learnAddresses();
  if (ROSTER_EVENTS.has(event)) keepRosterSoon();
  if (CACHE_EVENTS.has(event)) keepLocalCacheSoon();
  // what became of an outward action shows for a moment, then its card goes
  if (event === 'outward.settled') { const id = (payload as { id: string }).id; setTimeout(() => dropOutward(id), OUTWARD_RESULT_MS); }
}

function dropOutward(id: string): void {
  patchData((d) => ({ ...d, outward: d.outward.filter((x) => x.id !== id) }));
}

/** What is counting down on the computer now (a phone that just connected); a computer from before has none. */
async function loadOutward(l: ComputerLink): Promise<void> {
  try {
    const { items, netHold } = await l.call('outward.list');
    if (link !== l) return;
    const now = Date.now();
    patchData((d) => ({ ...d, netHold: netHold === true, outward: [...items.map((h) => heard(h, now)), ...d.outward.filter((x) => x.outcome && !items.some((h) => h.id === x.id))] }));
  } catch { /* none to show */ }
}

/** The browsers asking to sign in now (Labib in Chrome); a computer from before knows of none. */
async function loadSignIns(l: ComputerLink): Promise<void> {
  let items: Data['signIns'] = [];
  try { items = (await l.call('signin.list')).items; } catch { /* none to show */ }
  if (link === l) patchData((d) => ({ ...d, signIns: items }));
}

/**
 * The person's answer to a browser asking to sign in. This phone has no account session: its computer passes the answer
 * on. `gone`: it had ended or was answered elsewhere; `failed`: the answer didn't reach Labib's server.
 */
export async function answerSignIn(id: string, approve: boolean): Promise<'ok' | 'gone' | 'failed'> {
  if (!link) return 'failed';
  try { await link.call('signin.answer', { id, approve }); return 'ok'; } catch (e) {
    return (e as { code?: string }).code === 'not_found' ? 'gone' : 'failed';
  }
}

/**
 * The person's Undo on a bot's outward action. The computer's `outward.settled` says how it ended; when it had
 * already gone, the card says it was too late. Resolves false when the computer couldn't be reached.
 */
export async function undoOutward(id: string): Promise<boolean> {
  if (!link) return false;
  patchData((d) => ({ ...d, outward: d.outward.map((x) => (x.id === id ? { ...x, undoing: true } : x)) }));
  try {
    const { undone } = await link.call('outward.undo', { id });
    if (!undone) {
      patchData((d) => ({ ...d, outward: d.outward.map((x) => (x.id === id && !x.outcome ? { ...x, outcome: 'tooLate' as const, undoing: false } : x)) }));
      setTimeout(() => dropOutward(id), OUTWARD_RESULT_MS);
    }
    return true;
  } catch {
    patchData((d) => ({ ...d, outward: d.outward.map((x) => (x.id === id ? { ...x, undoing: false } : x)) }));
    return false;
  }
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

async function onHello(info: { resumed: boolean; protocolVersion: number; bootId: string | null }, l: ComputerLink, computerId: string): Promise<void> {
  // a switch under way ends once the new workspace list arrives on the new run (avoids flashing the old name)
  const doneSwitch = resynced(model.get().workspaces.switching, info);
  void loadWorkspaces(l, computerId).finally(() => { if (doneSwitch) endSwitching(); });
  void loadTasks();
  void loadSync(l, computerId);
  void loadOutward(l);
  void loadSignIns(l);
  if (model.get().notes.opened) void loadNotes();
  if (model.get().meetings.opened) void loadMeetings();
  // flush messages & task edits queued while waking/connecting before refreshing open history
  pumpOutbox();
  const open = model.get().openThreadId;
  // the stream broke and could not be continued: what is on screen may have missed events
  if (!info.resumed && open && !isLocalThreadId(open)) void loadHistory(open, { fresh: true });
  schedulePrefetch(l);
  const ask = askPushOnHello;
  askPushOnHello = false;
  void syncPush(ask);
}

/* ---------- background chat prefetch (desktop parity: PREFETCH_DELAY_MS = 1500) ---------- */

const PREFETCH_DELAY_MS = 1500;
const PREFETCH_LIMIT = 8;
let prefetchTimer: ReturnType<typeof setTimeout> | null = null;
let prefetching = false;

function stopPrefetch(): void {
  if (prefetchTimer) clearTimeout(prefetchTimer);
  prefetchTimer = null;
}

function schedulePrefetch(l: ComputerLink): void {
  stopPrefetch();
  prefetchTimer = setTimeout(() => {
    prefetchTimer = null;
    void prefetchChats(l);
  }, PREFETCH_DELAY_MS);
}

/** Quietly fetch the newest page of the top recent bots' chats so opening them next time (even offline) is instant. */
async function prefetchChats(l: ComputerLink): Promise<void> {
  if (prefetching || link !== l || !isConnected(model.get().conn)) return;
  prefetching = true;
  try {
    const m = model.get();
    const has = (id: string) => {
      const c = model.get().data.chats[id];
      return !!c && (c.loaded || c.loading);
    };
    const ids = chatsToPrefetch(m.data.threads, has).slice(0, PREFETCH_LIMIT);
    for (const id of ids) {
      if (link !== l || !isConnected(model.get().conn)) return;
      if (has(id)) continue;
      try {
        const res = await l.call('threads.history', { id, limit: 40 }, { background: true });
        if (link !== l) return;
        patchData((d) => mergeHistory(d, id, res.messages, res.hasMore));
        keepLocalCacheSoon();
      } catch {
        /* quiet: opening the chat will load it */
      }
    }
  } finally {
    prefetching = false;
  }
}

/** Pre-warm an agent's session when its chat opens while connected (same as desktop ThreadView.tsx). */
export function warmBotChat(botId: string, threadId?: string): void {
  const l = link;
  if (!l || !isConnected(model.get().conn) || isLocalId(botId)) return;
  const tid = threadId && !isLocalId(threadId) ? threadId : undefined;
  void l.call('threads.warm', { botId, ...(tid ? { threadId: tid } : {}), session: true }, { background: true }).catch(() => undefined);
}

/* ---------- one Labib on several computers (core/oneLabib.ts) ---------- */

/** how long after a look for the person's own computer the next one waits, while the cloud computer stands in for it */
const HOME_AGAIN_MS = 60_000;
let homeTimer: ReturnType<typeof setTimeout> | null = null;
let lookingHome = false;
/** something that must not be moved to another computer is under way (a voice call: platform/voiceCall.ts) */
const holds = new Set<() => boolean>();
export function holdComputer(fn: () => boolean): void { holds.add(fn); }
const inUse = (): boolean => [...holds].some((f) => f()) || model.get().data.threads.some((t) => t.status !== 'idle');

/** Which Labib a computer holds, and where that one runs and works; a computer from before, or one that won't say, holds its own. */
async function loadSync(l: ComputerLink, computerId: string): Promise<void> {
  try {
    const s = await l.call('sync.status', {}, { background: true });
    if (link !== l) return;
    heardSync(computerId, s);
    if (s.home) void loadAccount(l, computerId);
  } catch (e) {
    if (link === l && !isTransient(e)) heardSync(computerId, { on: false, one: false });
  }
}

function heardSync(computerId: string, s: SyncStatus): void {
  const file = noteHome(noteLabib(model.get().computers, computerId, s.labib), computerId, s.home);
  if (file !== model.get().computers) void persistComputers(file);
  patch(() => ({ runs: s.runs ?? null, move: s.move ?? null, copyAt: s.lastAt ?? null }));
  noteCloudState(computerId);
  follow();
  void goHome();
}

/** To another copy of the Labib on screen: what is shown stays. */
async function moveTo(c: Computer): Promise<void> {
  if (!(await storage.getToken(c.id))) return;
  await persistComputers(setActive(model.get().computers, c.id));
  await connect(c, true);
}

/** The computer on screen doesn't answer: the other copy of its Labib does its part, unless it is only changing workspaces. */
function lost(from: string): void {
  const m = model.get();
  if (m.workspaces.switching) return;
  const c = m.computers.computers.find((x) => x.id === from);
  const wasCloud = !!c && isCloudCopy(c);
  if (wasCloud) cloudAwayAt = Date.now();
  patch(() => ({ unreached: true, ...(wasCloud ? { cloudAway: true } : {}) }));
  const cloud = standIn(m.computers, from);
  if (cloud) void moveTo(cloud);
  else if (homeOf(m.computers, from, null)) { patch(() => ({ runs: null })); void goHome(true); }
  else if (c?.home === 'here') void lookInCloud(from);
}

/**
 * From the cloud computer back to the person's own, once that one runs Labib (or the cloud doesn't answer: `down`) and it
 * can be reached from here. Never under a reply or a call; looked for again a minute later.
 */
async function goHome(down = false): Promise<void> {
  const from = linkComputer;
  const m = model.get();
  // a cloud computer whose plan stopped is left whatever it says runs
  const over = !!from && !!endedOf(m.computers, from);
  const home = from ? homeOf(m.computers, from, down || over ? null : m.runs) : undefined;
  if (!home || (!down && !over && !m.runs) || lookingHome) return;
  const later = () => {
    if (homeTimer) clearTimeout(homeTimer);
    homeTimer = setTimeout(() => { homeTimer = null; void goHome(); }, HOME_AGAIN_MS);
  };
  if (!down && inUse()) { later(); return; }
  lookingHome = true;
  try {
    await findRoute(home, { prefer: home.lastHost });
    if (linkComputer !== from) return;
    if (down ? isConnected(model.get().conn) : inUse()) { later(); return; }
    await moveTo(home);
  } catch {
    if (linkComputer === from) later();
  } finally { lookingHome = false; }
}

/* ---------- where Labib works (core/home.ts) ---------- */

/** a cloud computer may be asleep: asking it for a pairing wakes it */
const LINK_TIMEOUT_MS = CLOUD_READY_TIMEOUT_MS + 20_000;
let cloudAwayAt = 0;
let followTimer: ReturnType<typeof setTimeout> | null = null;
/** the connection the cloud's pairing was asked on: once each, so a computer that says no isn't asked again and again */
let askedOn = 0;
/** the id this phone pairs as with the cloud: a try that failed is made again as the same device */
let pairingAs: string | null = null;
/** a quiet second line to the cloud, to hear whether Labib works there now: once a connection, like the pairing */
let looking: ComputerLink | null = null;
let lookedOn = 0;

/** From the person's own computer to where Labib works now, when that is elsewhere. */
function follow(): void {
  const from = linkComputer;
  const m = model.get();
  if (!from || m.workspaces.switching) return;
  const cloud = cloudToUse(m.computers, from, m.move);
  if (cloud) {
    // one that didn't answer a moment ago is given a while before it is tried again
    const wait = cloudAwayAt ? cloudAwayAt + HOME_AGAIN_MS - Date.now() : 0;
    if (wait <= 0 && !inUse()) { void moveTo(cloud); return; }
    if (followTimer) clearTimeout(followTimer);
    followTimer = setTimeout(() => { followTimer = null; follow(); }, wait > 0 ? wait : HOME_AGAIN_MS);
    return;
  }
  // stopped when last heard: asked quietly whether it is paid again
  if (m.computers.computers.find((c) => c.id === from)?.home === 'cloud' && !m.move && endedOf(m.computers, from)) { void lookInCloud(from); return; }
  const other = otherHomeCopy(m.computers, from);
  if (other) void findRoute(other, { prefer: other.lastHost }).then(() => (linkComputer === from && !inUse() ? moveTo(other) : undefined)).catch(() => undefined);
  else if (needsCloudPairing(m.computers, from, m.move) && !m.unreached && askedOn !== connects) void linkCloud(from);
}

/**
 * The home is in the cloud and this phone isn't paired with it: the person's computer is signed in, so it is asked for
 * the pairing its own "Pair a phone" would show, and the phone pairs by itself. A computer that says no leaves the card
 * that says how (core/home.ts).
 */
async function linkCloud(from: string): Promise<void> {
  const l = link;
  if (!l) return;
  askedOn = connects;
  const labib = model.get().computers.computers.find((c) => c.id === from)?.labib;
  patch(() => ({ linking: 'asking' }));
  try {
    const r = await l.call('cloudAccount.pairPhone', pairingAs ? { deviceId: pairingAs } : {}, { timeoutMs: LINK_TIMEOUT_MS });
    if (link !== l) return;
    pairingAs = r.deviceId;
    const parsed = parsePairingText(r.url);
    if (!parsed.ok) throw codedError('pair_failed');
    await pairWith(parsed.info, undefined, undefined, labib);
    pairingAs = null;
  } catch (e) {
    if (link !== l) return;
    const code = errorCode(e);
    patch(() => ({ linking: code === 'forbidden' || code === 'unsupported' ? 'manual' : code === 'not_signed_in' ? 'signin' : code === 'limit' ? 'full' : 'failed' }));
  }
}

/** The person asked to try again. */
export function retryHome(): void {
  cloudAwayAt = 0;
  askedOn = 0;
  lookedOn = 0;
  patch(() => ({ cloudAway: false, linking: 'none' }));
  retryConnection();
  follow();
}

function stopLooking(): void {
  looking?.stop();
  looking = null;
}

/**
 * What was last heard says Labib doesn't work in the cloud (the computer is the home and is off, or the plan stopped),
 * and it may be old: the person subscribed or paid since. The cloud copy is asked, without leaving what is on screen.
 */
async function lookInCloud(from: string): Promise<void> {
  const file = model.get().computers;
  const cloud = otherCopies(file, file.computers.find((c) => c.id === from) ?? null).find(isCloudCopy);
  if (!cloud || looking || lookedOn === connects) return;
  lookedOn = connects;
  const [token, device] = await Promise.all([storage.getToken(cloud.id), storage.deviceIdentity()]);
  if (!token || linkComputer !== from || looking) return;
  let stopped = false;
  const l: ComputerLink = new ComputerLink(cloud, token, device, {
    onConn: () => undefined,
    onEvent: (event, payload) => {
      if (event !== 'hello' && event !== 'system.updated') return;
      const state = (event === 'hello' ? (payload as Snapshot).system : (payload as SystemInfo))?.cloud?.state;
      stopped = !!state && state !== 'ok';
    },
    onHost: () => undefined,
    onLost: () => { if (looking === l) stopLooking(); },
    onHello: () => {
      void (async () => {
        const s = await l.call('sync.status', {}, { background: true }).catch(() => null);
        if (looking !== l) return;
        stopLooking();
        if (linkComputer !== from || stopped || s?.runs?.where !== 'cloud') return;
        await persistComputers(noteEnded(noteHome(model.get().computers, from, { where: 'cloud', here: false }), from, false));
        cloudAwayAt = 0;
        await moveTo(cloud);
      })();
    },
  });
  looking = l;
  void l.start();
}

/** The plan and its date, from a computer that tells its account. */
async function loadAccount(l: ComputerLink, computerId: string): Promise<void> {
  try {
    const view = await l.call('cloudAccount.status', {}, { background: true });
    const status = view.account?.status;
    if (link !== l || !status || status === 'suspended' || status === 'deleted') return;
    const file = noteEnded(model.get().computers, computerId, status === 'ended' || status === 'on_hold', view.account?.exportUntil ?? view.computer?.exportUntil);
    if (file !== model.get().computers) void persistComputers(file);
  } catch { /* it keeps its account to itself: the cloud computer says when the plan stops */ }
}

/** A cloud computer whose plan stopped says so while it is still up; only an account that syncs has a home. */
function noteCloudState(computerId: string): void {
  const m = model.get();
  const c = m.computers.computers.find((x) => x.id === computerId);
  const state = m.data.system?.cloud?.state;
  if (!c?.labib || !isCloudCopy(c) || !state) return;
  const file = noteEnded(m.computers, computerId, state !== 'ok');
  if (file === m.computers) return;
  void persistComputers(file);
  if (state !== 'ok') void goHome();
}

/** The computer on screen no longer knows this phone: it is shown by itself from now on, and the other copy of its Labib is used. */
async function leaveCopy(id: string): Promise<void> {
  const m = model.get();
  const other = otherCopies(m.computers, m.computers.computers.find((c) => c.id === id) ?? null)[0];
  if (!other) return;
  await persistComputers(noteLabib(m.computers, id, undefined));
  await moveTo(other);
}

/** The app came to the front or went to the background. */
export function setForeground(front: boolean): void {
  // the phone may stop the app once it is behind another
  if (!front && rosterTimer) keepRoster();
  if (!front && cacheTimer) keepLocalCache();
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
export async function pairWith(info: PairInfo, onStep?: (s: PairStep) => void, signal?: AbortSignal, /** a copy of the Labib on screen: what is shown stays */ labib?: string): Promise<Computer> {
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
  const computer: Computer = { ...computerFrom(info, res, newId('pc')), ...(route.host ? { lastHost: route.host } : {}), ...(labib ? { labib } : {}) };
  await storage.setToken(computer.id, res.token);
  const { file, replacedId } = addComputer(model.get().computers, computer);
  if (replacedId) { await storage.deleteToken(replacedId).catch(() => undefined); await forgetKept(replacedId); }
  await persistComputers(file);
  askPushOnHello = true;
  await connect(computer, !!labib);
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
  // whatever that computer does, it can't notify this phone any more; the ones left are told the new token
  void forgetPushToken().then(() => syncPush(false));
  await storage.deleteToken(id).catch(() => undefined);
  await forgetKept(id);
  patchWorkspaces((w) => forgetComputer(w, id));
  const file = removeComputer(m.computers, id);
  await persistComputers(file);
  if (!wasActive) return;
  link?.stop();
  link = null;
  const next = activeComputer(file);
  const was = m.computers.computers.find((c) => c.id === id);
  if (next) await connect(next, !!next.labib && next.labib === was?.labib);
  else patch(() => ({ conn: { phase: 'none' }, connSince: 0, data: emptyData(), kept: null, openThreadId: null, tasks: emptyTasks(), notes: emptyNotes(), noteBodies: {}, meetings: emptyMeetings(), meetingBodies: {}, shares: [], sharesLoaded: false, runs: null, move: null, copyAt: null, unreached: false, cloudAway: false, linking: 'none' }));
}

export async function switchComputer(id: string): Promise<void> {
  const m = model.get();
  if (activeComputer(m.computers)?.id === id) return;
  const same = otherCopies(m.computers, activeComputer(m.computers)).some((c) => c.id === id);
  const file = setActive(m.computers, id);
  await persistComputers(file);
  const c = activeComputer(file);
  if (c) await connect(c, same);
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
  // the computer says this phone's notifications in its language: it hears of the change
  void syncPush(false);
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
  // off is off for every paired computer, not only the one that could just be told
  if (next.on === false) await forgetPushToken();
}

/** Whether a notification is about the chat this phone is showing. */
export function showsNotice(data: unknown): boolean {
  const m = model.get();
  return isOnScreen(data, { deviceId: activeComputer(m.computers)?.deviceId, threadId: m.openThreadId });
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
  await link.call('devices.setPush', { push: pushRegistration(available.token, available.platform, m.settings.push, model.get().lang), ...(ask ? { turnOn: true } : {}) }, { background: true }).catch(() => undefined);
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
    model.set((m) => {
      let outbox = m.outbox;
      for (const msg of res.messages) {
        if (msg.clientId && isLocalId(msg.clientId)) outbox = removeOutboxItem(outbox, msg.clientId);
      }
      return { ...m, data: mergeHistory(m.data, threadId, res.messages, res.hasMore), outbox };
    });
    keepLocalCacheSoon();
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
    model.set((m) => {
      let outbox = m.outbox;
      for (const msg of res.messages) {
        if (msg.clientId && isLocalId(msg.clientId)) outbox = removeOutboxItem(outbox, msg.clientId);
      }
      return { ...m, data: mergeGroupHistory(m.data, key, res.messages, res.hasMore), outbox };
    });
    keepLocalCacheSoon();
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
 * LABIB: the bot's voice conversation (wave 4, `threads.voice`), made on first use: where a call's turns go. Null from a
 * computer that predates it (or with no line): the call then talks in the bot's chat.
 */
export async function voiceChatFor(botId: string): Promise<string | null> {
  const have = voiceThread(model.get().data.threads, botId);
  if (have) return have.id;
  if (!link) return null;
  try {
    const made = await link.call('threads.voice', { botId });
    patchData((d) => ({ ...d, threads: upsert(d.threads, made) }));
    return made.id;
  } catch {
    return null;
  }
}

/* ---------- sending & outbox (core/outbox.ts) ---------- */

let outboxTimer: ReturnType<typeof setTimeout> | null = null;
let outboxPumping = false;
const OUTBOX_RETRY_MS = 1000;

function clearOutboxTimer(): void {
  if (outboxTimer) clearTimeout(outboxTimer);
  outboxTimer = null;
}

function wakeLinkForSend(): void {
  const m = model.get();
  if (link && !isConnected(m.conn) && m.conn.phase !== 'unauthorized' && m.conn.phase !== 'incompatible') {
    if (m.conn.phase === 'offline') link.retryNow();
  }
}

function markOutboxItemFailed(item: OutboxItem): void {
  model.set((m) => {
    const outbox = patchOutboxItem(m.outbox, item.localId, { state: 'failed' });
    if (item.kind === 'bot') {
      const data = putMessages(m.data, item.threadId, (cur) => cur.filter((x) => x.id !== replyIdOf(item.localId)));
      const failedSends = { ...m.failedSends, [item.localId]: { threadId: item.threadId, text: item.text } };
      return { ...m, data, outbox, failedSends };
    }
    if (item.kind === 'group') {
      const key = item.chatId ?? item.groupId;
      return { ...m, data: dropGroupMessage(m.data, key, item.localId), outbox: removeOutboxItem(outbox, item.localId) };
    }
    if (item.kind === 'task_add') {
      return { ...m, tasks: { ...m.tasks, items: m.tasks.items.filter((t) => t.id !== item.localId) }, outbox: removeOutboxItem(outbox, item.localId) };
    }
    return { ...m, outbox: removeOutboxItem(outbox, item.localId) };
  });
  keepLocalCacheSoon();
}

function failPendingForComputer(computerId: string): void {
  const { box, failed } = failOutboxForComputer(model.get().outbox, computerId);
  if (!failed.length) return;
  patch(() => ({ outbox: box }));
  for (const item of failed) markOutboxItemFailed(item);
}

/** Moves local messages placed under a temporary `local:thread:<botId>` into the computer's real thread id. */
function moveLocalThreadMessages(computerId: string, fromThreadId: string, toThreadId: string): void {
  if (fromThreadId === toThreadId) return;
  model.set((m) => {
    const moving = (m.data.messages[fromThreadId] ?? []).map((msg) => ({ ...msg, threadId: toThreadId }));
    const existing = m.data.messages[toThreadId] ?? [];
    const seen = new Set(existing.map((x) => x.id));
    const merged = [...existing, ...moving.filter((x) => !seen.has(x.id))];
    const messages = { ...m.data.messages, [toThreadId]: merged };
    delete messages[fromThreadId];
    const failedSends = Object.fromEntries(
      Object.entries(m.failedSends).map(([k, v]) => [k, v.threadId === fromThreadId ? { ...v, threadId: toThreadId } : v]),
    );
    return {
      ...m,
      data: { ...m.data, messages },
      outbox: rethreadOutbox(m.outbox, computerId, fromThreadId, toThreadId),
      failedSends,
      openThreadId: m.openThreadId === fromThreadId ? toThreadId : m.openThreadId,
    };
  });
}

function sendWaitMsFor(computerId: string): number {
  const c = model.get().computers.computers.find((x) => x.id === computerId);
  return c && cloudAddress(c) ? CLOUD_SEND_WAIT_MS : LOCAL_SEND_WAIT_MS;
}

/** Pump queued messages and task edits in FIFO order once the active computer is connected and hydrated. */
export function pumpOutbox(now = Date.now()): void {
  clearOutboxTimer();
  const computerId = linkComputer;
  if (!computerId) return;
  const m = model.get();
  const due = dueOutboxItems(m.outbox, computerId);
  if (!due.length) return;

  const l = link;
  const ready = !!l && isConnected(m.conn) && m.data.hydrated;
  if (!ready) {
    const waitMs = sendWaitMsFor(computerId);
    const { box, expired, nextCheckMs } = expireOutboxItems(m.outbox, computerId, waitMs, now);
    if (expired.length) {
      patch(() => ({ outbox: box }));
      for (const item of expired) markOutboxItemFailed(item);
    }
    if (nextCheckMs !== null) {
      outboxTimer = setTimeout(() => { outboxTimer = null; pumpOutbox(); }, Math.max(250, nextCheckMs + 50));
    }
    return;
  }

  if (outboxPumping) return;
  outboxPumping = true;
  let dropped = false;
  void (async () => {
    try {
      for (const queuedItem of due) {
        const cur = model.get().outbox.items.find((x) => x.localId === queuedItem.localId);
        if (!cur || cur.state !== 'queued' || cur.computerId !== linkComputer || link !== l || !isConnected(model.get().conn)) break;
        patch((st) => ({ outbox: patchOutboxItem(st.outbox, cur.localId, { state: 'sending' }) }));
        try {
          if (cur.kind === 'bot') {
            await flushBotSend(l, cur);
          } else if (cur.kind === 'group') {
            await flushGroupSend(l, cur);
          } else if (cur.kind === 'task_add') {
            await flushTaskAdd(l, cur);
          } else if (cur.kind === 'task_update') {
            await flushTaskUpdate(l, cur);
          }
          patch((st) => ({ outbox: removeOutboxItem(st.outbox, cur.localId) }));
          keepLocalCacheSoon();
        } catch (e) {
          const still = model.get().outbox.items.find((x) => x.localId === cur.localId);
          if (!still) continue;
          if (isTransient(e)) {
            patch((st) => ({ outbox: patchOutboxItem(st.outbox, cur.localId, { state: 'queued' }) }));
            dropped = true;
            break;
          }
          markOutboxItemFailed(still);
          arrivals.get(cur.localId)?.failed();
        }
      }
    } finally {
      outboxPumping = false;
    }
    if (linkComputer === computerId && dueOutboxItems(model.get().outbox, computerId).length) {
      if (dropped) outboxTimer = setTimeout(() => { outboxTimer = null; pumpOutbox(); }, OUTBOX_RETRY_MS);
      else pumpOutbox();
    }
  })();
}

async function flushBotSend(l: ComputerLink, item: QueuedBotSend): Promise<void> {
  let threadId = item.threadId;
  if (isLocalThreadId(threadId)) {
    const real = await chatFor(item.botId);
    moveLocalThreadMessages(item.computerId, threadId, real.id);
    threadId = real.id;
  } else if (!model.get().data.threads.some((t) => t.id === threadId)) {
    // the cached thread no longer exists on the computer: move to the bot's current or new thread
    const real = await chatFor(item.botId);
    moveLocalThreadMessages(item.computerId, threadId, real.id);
    threadId = real.id;
  }
  const res = await l.call('chat.send', { threadId, text: item.text, clientId: item.localId });
  patchData((d) => settleSend(d, threadId, item.localId, res.userMessage, res.agentMessageId));
  arrivals.get(item.localId)?.ok({ threadId, replyId: res.agentMessageId });
}

/** who waits for a message to reach the computer (a call reads the reply aloud, so it needs to know which one it is) */
const arrivals = new Map<string, { ok(at: Arrived): void; failed(): void }>();
function arrival(localId: string): Promise<Arrived> {
  const p = new Promise<Arrived>((ok, no) => arrivals.set(localId, { ok, failed: () => no(new Error('send')) })).finally(() => arrivals.delete(localId));
  p.catch(() => undefined); // most senders don't wait
  return p;
}

async function flushGroupSend(l: ComputerLink, item: QueuedGroupSend): Promise<void> {
  const sent = await l.call('groups.send', { id: item.groupId, ...(item.chatId ? { chatId: item.chatId } : {}), text: item.text, clientId: item.localId });
  patchData((d) => applyEvent(dropGroupMessage(d, item.chatId ?? item.groupId, item.localId), 'group.message', sent));
}

async function flushTaskAdd(l: ComputerLink, item: QueuedTaskAdd): Promise<void> {
  const t = await l.call('tasks.add', { title: item.title, status: item.status, ...(item.note ? { note: item.note } : {}) });
  patch((m) => ({
    tasks: {
      ...m.tasks,
      items: withTask(m.tasks.items.filter((x) => x.id !== item.localId), t),
    },
  }));
}

async function flushTaskUpdate(l: ComputerLink, item: QueuedTaskUpdate): Promise<void> {
  const t = await l.call('tasks.update', { id: item.taskId, patch: item.patch });
  patch((m) => ({ tasks: { ...m.tasks, items: withTask(m.tasks.items, t) } }));
}

/**
 * Say something to a bot. Works immediately even while a cloud computer is still waking or connecting (desktop parity:
 * core/outbox.ts): shows at once as a local copy with the bot's optimistic working indicator, persists in the sealed
 * local cache, wakes the link if needed, and delivers in order with its `local:` id as `clientId` once `hello` arrives.
 * While connected and waiting on an open question, the words answer it instead.
 */
export async function sendToBot(botId: string, text: string, retryId?: string, inThread?: string): Promise<Sent | undefined> {
  const body = text.trim();
  const computerId = linkComputer;
  if (!computerId || !body) return;

  const m = model.get();
  const roster = shownRoster(m);
  const existingThread = inThread
    ? (roster.threads.find((t) => t.id === inThread && t.botId === botId)?.id ?? (isLocalThreadId(inThread) ? inThread : inThread))
    : currentChat(roster.threads, botId)?.id;
  const threadId = existingThread ?? localThreadIdFor(botId);

  // if already connected and the bot is waiting on an open question, answer it immediately
  const l = link;
  if (l && isConnected(m.conn) && !isLocalThreadId(threadId) && !retryId) {
    const list = m.data.messages[threadId] ?? [];
    const question = openQuestion(list);
    // LABIB: a question the computer no longer has (Labib restarted since it was asked): the words go as a message below
    if (question && (await answerInWords((questionId, answer) => l.call('chat.answer', { questionId, answer, clientId: newLocalId() }), question, body)) !== 'gone') {
      return { threadId };
    }
  }

  const now = Date.now();
  const localId = retryId ?? newLocalId(now);
  const list = model.get().data.messages[threadId] ?? [];
  const busy = list.some((msg) => msg.role === 'agent' && msg.status === 'streaming');
  const last = list.reduce((t, msg) => Math.max(t, msg.createdAt), 0);

  model.set((st) => {
    const failedSends = { ...st.failedSends };
    delete failedSends[localId];
    const data = !retryId
      ? putMessages(st.data, threadId, (cur) => [...cur, ...localMessages({ localId, threadId, text: body, images: [], via: 'mobile', at: localTime(now, last), withReply: !busy })])
      : putMessages(st.data, threadId, (cur) => {
        const withoutReply = cur.filter((x) => x.id !== replyIdOf(localId));
        if (busy) return withoutReply;
        const reply = localMessages({ localId, threadId, text: body, images: [], via: 'mobile', at: localTime(now, last), withReply: true })[1];
        return reply ? [...withoutReply, reply] : withoutReply;
      });
    const cleaned = removeOutboxItem(st.outbox, localId);
    const outbox = addOutboxItem(cleaned, {
      kind: 'bot',
      localId,
      computerId,
      botId,
      threadId,
      text: body,
      sentAt: now,
      state: 'queued',
    });
    return { ...st, data, failedSends, outbox };
  });

  const arrived = arrival(localId);
  keepLocalCacheSoon();
  wakeLinkForSend();
  pumpOutbox(now);
  return { threadId, arrived };
}

/** Send a failed message again (works even while offline/waking: re-queues it). */
export async function retrySend(localId: string): Promise<void> {
  const m = model.get();
  const f = m.failedSends[localId];
  const queued = m.outbox.items.find((x) => x.localId === localId && x.kind === 'bot') as QueuedBotSend | undefined;
  const threadId = f?.threadId ?? queued?.threadId;
  const text = f?.text ?? queued?.text;
  const botId = queued?.botId ?? (threadId ? shownRoster(m).threads.find((t) => t.id === threadId)?.botId : undefined);
  if (text && botId) await sendToBot(botId, text, localId, threadId);
}

/** a message on the computer: its real chat (a new agent's chat is made as its first message goes), and the bot's reply to it */
export interface Arrived { threadId: string; replyId: string }
/** Where a message went: its chat, and when it reaches the computer (none when it answered a question). */
export interface Sent { threadId: string; arrived?: Promise<Arrived> }

/** A call to the active computer (voice mode's `voice.*`, a form's `chat.answerForm`); fails when there is no line. */
export function callComputer<M extends MethodName>(method: M, params?: MethodParams<M>, opts?: { timeoutMs?: number; background?: boolean }): Promise<MethodResult<M>> {
  if (!link) return Promise.reject(Object.assign(new Error('Not connected'), { code: 'not_connected' }));
  return link.call(method, params, opts);
}

/** Stop the bot's running turn. */
export async function stopTurn(threadId: string): Promise<void> {
  await link?.call('chat.cancel', { threadId }).catch(() => undefined);
}

/** Take back one message its agent hasn't read yet (it waits for a free place on the cloud computer). */
export async function takeBack(threadId: string, messageId: string): Promise<void> {
  await link?.call('chat.cancel', { threadId, messageId }).catch(() => undefined);
}

/**
 * Answer a multiple-choice question a bot asked (its option, as the person's words). LABIB: `gone` when the computer
 * no longer has the question (the card then says to write in the chat box).
 */
export async function answerQuestion(questionId: string, answer: string): Promise<AnswerOutcome> {
  const l = link;
  if (!l) return 'failed';
  return answerInWords((id, words) => l.call('chat.answer', { questionId: id, answer: words, clientId: newLocalId() }), questionId, answer);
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

/** Say something in a group's room: queues seamlessly while waking/connecting and flushes on hello. */
export async function sendToGroup(groupId: string, chatId: string | undefined, text: string): Promise<void> {
  const body = text.trim();
  const computerId = linkComputer;
  if (!computerId || !body) return;
  const now = Date.now();
  const clientId = newLocalId(now);
  const local: GroupMessage = { id: clientId, groupId, from: { kind: 'user' }, text: body, ...(chatId ? { chatId } : {}), mentions: [], hop: 0, clientId, createdAt: now };
  model.set((st) => ({
    ...st,
    data: putLocalGroupMessage(st.data, local),
    outbox: addOutboxItem(st.outbox, {
      kind: 'group',
      localId: clientId,
      computerId,
      groupId,
      ...(chatId ? { chatId } : {}),
      text: body,
      sentAt: now,
      state: 'queued',
    }),
  }));
  keepLocalCacheSoon();
  wakeLinkForSend();
  pumpOutbox(now);
}

export async function stopGroup(groupId: string): Promise<void> {
  await link?.call('groups.stop', { id: groupId }).catch(() => undefined);
}

/** A file the computer holds, read through the connection (platform/files.ts keeps it on the phone). */
export function fetchFileBytes(file: Parameters<ComputerLink['fetchBytes']>[0]): Promise<{ bytes: Uint8Array; type: string }> {
  if (!link) return Promise.reject(Object.assign(new Error('Not connected'), { code: 'not_connected' }));
  return link.fetchBytes(file);
}

/* ---------- workspaces ---------- */

const patchWorkspaces = (f: (w: WorkspacesModel) => WorkspacesModel) => {
  const before = model.get().workspaces;
  model.set((m) => { const workspaces = f(m.workspaces); return workspaces === m.workspaces ? m : { ...m, workspaces }; });
  const after = model.get().workspaces;
  if (after.lists !== before.lists) void storage.saveWorkspaceLists(after.lists).catch(() => undefined);
};

function setWorkspaces(computerId: string, items: readonly Workspace[]): void {
  patchWorkspaces((w) => withList(w, computerId, items));
}

/** The computer's workspaces again (every hello): none to show when it has none, or this phone may not ask. */
async function loadWorkspaces(l: ComputerLink, computerId: string): Promise<void> {
  try {
    const r = await l.call('workspaces.list', {}, { timeoutMs: 15_000, background: true });
    if (link === l) setWorkspaces(computerId, r.items);
  } catch (e) {
    if (link === l && listUnavailable(errorCode(e))) setWorkspaces(computerId, []);
  }
}

/** What the switcher shows for the computer on screen (core/workspaces.ts `shownWorkspace`). */
export const shownOf = (m: Model): Shown => shownWorkspace(m.workspaces, m.computers.computers, activeComputer(m.computers)?.id ?? null);

let switchTimer: ReturnType<typeof setTimeout> | null = null;

function startSwitching(s: Switching): void {
  patchWorkspaces((w) => ({ ...w, switching: s }));
  if (switchTimer) clearTimeout(switchTimer);
  // should the computer not come back on a new run in time, "Switching to…" lets go and the list is read again
  switchTimer = setTimeout(() => {
    switchTimer = null;
    if (!switchTimedOut(model.get().workspaces.switching, Date.now() + 1000)) return;
    endSwitching();
    const l = link;
    const c = activeComputer(model.get().computers);
    if (l && c) void loadWorkspaces(l, c.id);
  }, SWITCH_WAIT_MS);
}

function endSwitching(): void {
  if (switchTimer) clearTimeout(switchTimer);
  switchTimer = null;
  if (model.get().workspaces.switching) patchWorkspaces((w) => ({ ...w, switching: null }));
}

/** What picking a workspace came to: done (switching, or another computer opened), or the sheet has something to say. */
export type PickResult = { kind: 'done' } | { kind: 'busy'; names: string[] } | { kind: 'unpaired' } | { kind: 'refused'; code: string; message: string };

const NOT_CONNECTED: PickResult = { kind: 'refused', code: 'not_connected', message: 'Not connected to your computer' };

/** The computer on screen moves to `target` (`workspaces.switch`; `force` stops the bots' turns). */
async function switchTo(target: Workspace, force: boolean): Promise<PickResult> {
  const l = link;
  if (!l || !isConnected(model.get().conn)) return NOT_CONNECTED;
  const out = await requestSwitch((method, params) => l.call(method, params, { timeoutMs: 20_000 }), target, {
    force, bootId: l.bootId, now: Date.now(), personal: translate(model.get().lang, 'ws.personal'),
  });
  if (out.kind === 'switching') { startSwitching(out.switching); return { kind: 'done' }; }
  return out;
}

/**
 * Pick a workspace in the switcher: the computer on screen moves to it, or a team's computer this phone is paired with
 * opens (and from a team's computer, the person's own computer again, then the switch there). A bot mid-turn makes
 * the switch a question (`busy`), whose Switch anyway comes back here with `force`.
 */
export async function pickWorkspace(target: Workspace, force = false): Promise<PickResult> {
  const m = model.get();
  const action = pickAction(target, shownOf(m), m.computers.computers);
  switch (action.kind) {
    case 'none': return { kind: 'done' };
    case 'unpaired': return { kind: 'unpaired' };
    case 'switch': return switchTo(target, force);
    case 'computer': {
      await switchComputer(action.computerId);
      if (!action.thenSwitch) return { kind: 'done' };
      if (!(await whenConnected(30_000))) return NOT_CONNECTED;
      return switchTo(target, force);
    }
  }
}

/**
 * New workspace (Just me): made on the computer on screen, then switched to as any pick is (`made`: the new one, for the
 * busy question's Switch anyway).
 */
export async function createWorkspace(name: string, mark: Pick<Mark, 'colour' | 'pattern'>): Promise<PickResult & { made?: Workspace }> {
  const l = link;
  const c = activeComputer(model.get().computers);
  if (!l || !c) return NOT_CONNECTED;
  try {
    const made = await l.call('workspaces.create', { name: name.trim(), mark: { colour: mark.colour, pattern: mark.pattern }, switchTo: false });
    const list = model.get().workspaces.lists[c.id] ?? [];
    if (!list.some((w) => w.id === made.id)) setWorkspaces(c.id, [...list, made]);
    return { ...(await pickWorkspace(made)), made };
  } catch (e) {
    return { kind: 'refused', code: errorCode(e) || 'error', message: e instanceof Error ? e.message : String(e) };
  }
}

export type JoinResult = { status: 'pending' } | { status: 'joined'; workspace?: Workspace; name?: string } | { error: string; message: string };

/** Ask to join a team's workspace with its code or link (`workspaces.join`): pending until an admin accepts, or joined. */
export async function joinWorkspace(code: string): Promise<JoinResult> {
  const l = link;
  const c = activeComputer(model.get().computers);
  if (!l || !c) return { error: 'not_connected', message: 'Not connected to your computer' };
  try {
    const r = await l.call('workspaces.join', { code }, { timeoutMs: 30_000 });
    if (r.status === 'pending') return { status: 'pending' };
    const joined = r.workspace;
    if (joined) {
      const list = model.get().workspaces.lists[c.id] ?? [];
      if (!list.some((w) => w.id === joined.id)) setWorkspaces(c.id, [...list, joined]);
    }
    return { status: 'joined', ...(joined ? { workspace: joined } : {}), ...(r.team ? { name: r.team } : {}) };
  } catch (e) {
    return { error: errorCode(e) || 'error', message: e instanceof Error ? e.message : String(e) };
  }
}

/** Mute or unmute a workspace on the computer on screen (its phone and system notifications). Resolves false when it didn't. */
export async function setWorkspaceMuted(w: Workspace, muted: boolean): Promise<boolean> {
  const l = link;
  const c = activeComputer(model.get().computers);
  if (!l || !c) return false;
  try {
    const item = await l.call('workspaces.update', { id: w.id, muted });
    patchWorkspaces((x) => withItem(x, c.id, item));
    return true;
  } catch {
    return false;
  }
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
 * it comes, and a refusal puts the card back. A button press starts a turn: nothing shows ahead of it. Throws a coded
 * error when offline or refused; the card says it by its code (`errorKey`).
 */
export async function sendCardEvent(threadId: string, messageId: string, part: CardPart, ev: UiEvent): Promise<void> {
  const l = link;
  if (!l) throw codedError('not_connected');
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
    const { item } = await l.call('learning.undo', { id });
    patchData((d) => putLearned(d, item));
    return true;
  } catch {
    return false;
  }
}

/** A lesson as the computer has it (a waiting skill's text is not in the chat's line); undefined when it can't be read. */
export async function readLearned(id: string): Promise<LearnedItem | undefined> {
  try {
    return (await link?.call('learning.get', { id }))?.items[0];
  } catch {
    return undefined;
  }
}

/** Keep a lesson that waits (`text`: in the person's own wording; a skill's: its steps), or turn it down. The computer's words when it refused. */
export async function answerLearned(id: string, answer: 'keep' | 'discard', text?: string): Promise<{ ok: true } | { ok: false; message?: string }> {
  const l = link;
  if (!l) return { ok: false };
  try {
    const { item } = answer === 'keep' ? await l.call('learning.keep', { id, ...(text !== undefined ? { text } : {}) }) : await l.call('learning.discard', { id });
    patchData((d) => putLearned(d, item));
    return { ok: true };
  } catch (e) {
    return { ok: false, ...((e as { code?: string }).code === 'invalid_params' && e instanceof Error ? { message: e.message } : {}) };
  }
}

export type { Message };

/* ---------- My tasks ---------- */

/** The computer's list again (what this phone may see of it: on a team's computer, the member's own and the shared). */
export async function loadTasks(): Promise<void> {
  const l = link;
  if (!l) return;
  try {
    const { items } = await l.call('tasks.list', { dismissed: false });
    if (link !== l) return;
    if (linkComputer) {
      keptTasks.set(linkComputer, items);
      void storage.keptTasks.save(linkComputer, items).catch(() => undefined);
    }
    patch((m) => {
      // keep any local tasks queued while waking/offline until pumpOutbox finishes adding them
      const pendingAdds = m.outbox.items
        .filter((x): x is QueuedTaskAdd => x.kind === 'task_add' && x.computerId === linkComputer && x.state !== 'failed')
        .map((x) => m.tasks.items.find((t) => t.id === x.localId))
        .filter((t): t is Task => !!t);
      const merged = pendingAdds.reduce((acc, t) => withTask(acc, t), items);
      return { tasks: tasksAnswered(merged) };
    });
  } catch (e) {
    if (link === l) patch((m) => ({ tasks: tasksNotRead(m.tasks, errorCode(e)) }));
  }
}

/**
 * A new task of the person's, in a group (To do by default); `note`: the note a checklist line was sent from (Send to
 * Tasks). Works immediately even while waking/connecting by showing a local optimistic task and flushing on `hello`.
 */
export async function addPhoneTask(title: string, status: TaskStatus = 'todo', note?: string): Promise<Task | null> {
  const m = model.get();
  if (link && isConnected(m.conn)) {
    try {
      const t = await callComputer('tasks.add', { title, status, ...(note ? { note } : {}) });
      patch((st) => ({ tasks: { ...st.tasks, items: withTask(st.tasks.items, t) } }));
      return t;
    } catch (e) {
      if (!isTransient(e)) return null;
    }
  }
  const computerId = linkComputer;
  if (!computerId) return null;
  const now = Date.now();
  const localId = newLocalId(now);
  const localTask: Task = {
    id: localId, title, notes: '', status, priority: 'normal', assignee: { kind: 'person' }, shared: false,
    blockedBy: [], source: { kind: 'person' }, suggested: [], createdAt: now, updatedAt: now,
  };
  model.set((st) => ({
    ...st,
    tasks: { ...st.tasks, items: withTask(st.tasks.items, localTask), loaded: true },
    outbox: addOutboxItem(st.outbox, {
      kind: 'task_add',
      localId,
      computerId,
      title,
      status,
      ...(note ? { note } : {}),
      sentAt: now,
      state: 'queued',
    }),
  }));
  keepLocalCacheSoon();
  wakeLinkForSend();
  pumpOutbox(now);
  return localTask;
}

/**
 * Tick a task off (or back), Keep or Dismiss a captured one: shown at once; queues seamlessly while waking/connecting
 * and syncs on `hello`. A real refusal puts it back and answers false.
 */
export async function changePhoneTask(id: string, change: Pick<TaskPatch, 'status' | 'review'>): Promise<boolean> {
  const m = model.get();
  const before = m.tasks.items.find((x) => x.id === id);
  if (before) patch((st) => ({ tasks: { ...st.tasks, items: withTask(st.tasks.items, { ...before, ...change }) } }));
  if (isLocalId(id)) return true;
  if (link && isConnected(m.conn)) {
    try {
      const t = await callComputer('tasks.update', { id, patch: change });
      patch((st) => ({ tasks: { ...st.tasks, items: withTask(st.tasks.items, t) } }));
      return true;
    } catch (e) {
      if (!isTransient(e)) {
        if (before) patch((st) => ({ tasks: { ...st.tasks, items: st.tasks.items.some((x) => x.id === id) ? st.tasks.items.map((x) => (x.id === id ? before : x)) : [...st.tasks.items, before] } }));
        return false;
      }
    }
  }
  const computerId = linkComputer;
  if (!computerId) return false;
  const now = Date.now();
  patch((st) => ({
    outbox: addOutboxItem(st.outbox, {
      kind: 'task_update',
      localId: newLocalId(now),
      computerId,
      taskId: id,
      patch: change,
      sentAt: now,
      state: 'queued',
    }),
  }));
  keepLocalCacheSoon();
  wakeLinkForSend();
  pumpOutbox(now);
  return true;
}

/* ---------- Notes ---------- */

/** The computer's notes again (what this phone may see: on a team's computer, the member's own and the shared), with the search on screen. */
export async function loadNotes(query: string = model.get().notes.query): Promise<void> {
  // opened even with no link yet: the reconnect (onHello) reads it then
  patch((m) => ({ notes: { ...m.notes, query, opened: true } }));
  const l = link;
  if (!l || !isConnected(model.get().conn)) return;
  try {
    const { items } = await l.call('notes.list', query.trim() ? { query: query.trim() } : {});
    if (link === l && model.get().notes.query === query) {
      patch((m) => ({ notes: { ...m.notes, items, loaded: true, unavailable: false } }));
      if (!query.trim()) keepLocalCacheSoon();
    }
  } catch (e) {
    const code = errorCode(e);
    // an older computer has no Notes; any other failure (the link dropped) keeps what was on screen, and a reconnect reads again
    if (link === l && (code === 'unavailable' || code === 'method_not_found')) patch((m) => ({ notes: { ...m.notes, loaded: true, unavailable: true, items: [] } }));
  }
}

/** Cached note body on this phone (instant, never hits the network). */
export function cachedPhoneNote(id: string): Note | undefined {
  return model.get().noteBodies[id];
}

/** One note in full, or cached copy while waking/offline, or null when it is truly gone. */
export async function openPhoneNote(id: string): Promise<Note | null> {
  const cached = model.get().noteBodies[id];
  if (!link || !isConnected(model.get().conn)) return cached ?? null;
  try {
    const note = await callComputer('notes.get', { id });
    patch((m) => ({ noteBodies: { ...m.noteBodies, [note.id]: note } }));
    keepLocalCacheSoon();
    return note;
  } catch (e) {
    return errorCode(e) === 'not_found' ? null : (cached ?? null);
  }
}

/** A new, empty note of the person's. */
export async function addPhoneNote(): Promise<Note | null> {
  try {
    const n = await callComputer('notes.add', { title: '', body: '' });
    patch((m) => ({ notes: { ...m.notes, items: withNote(m.notes.items, n) }, noteBodies: { ...m.noteBodies, [n.id]: n } }));
    keepLocalCacheSoon();
    return n;
  } catch {
    return null;
  }
}

/**
 * Save the note's title and words, from the copy read at `base` (its `updatedAt`). Another screen saved first: the
 * computer refuses (`conflict`) and the newer note comes back, so nothing is written over.
 */
export async function savePhoneNote(id: string, change: { title: string; body: string }, base: number): Promise<NoteSave> {
  try {
    const n = await callComputer('notes.update', { id, patch: change, base });
    patch((m) => ({ notes: { ...m.notes, items: withNote(m.notes.items, n) }, noteBodies: { ...m.noteBodies, [n.id]: n } }));
    keepLocalCacheSoon();
    return { ok: true, note: n };
  } catch (e) {
    if (errorCode(e) === 'conflict') {
      const newer = await openPhoneNote(id);
      if (newer) return { ok: false, conflict: newer };
    }
    return { ok: false };
  }
}

export async function removePhoneNote(id: string): Promise<boolean> {
  try {
    await callComputer('notes.remove', { id });
    patch((m) => {
      const noteBodies = { ...m.noteBodies };
      delete noteBodies[id];
      return { notes: { ...m.notes, items: m.notes.items.filter((x) => x.id !== id) }, noteBodies };
    });
    keepLocalCacheSoon();
    return true;
  } catch {
    return false;
  }
}

/* ---------- Shared pages & dashboards (cached locally for instant offline browsing) ---------- */

export async function loadSharedPages(): Promise<'ready' | 'unavailable' | 'failed'> {
  const l = link;
  if (!l || !isConnected(model.get().conn)) return model.get().sharesLoaded ? 'ready' : 'failed';
  try {
    const { items } = await l.call('shares.list', {});
    if (link === l) {
      patch(() => ({ shares: items, sharesLoaded: true }));
      keepLocalCacheSoon();
    }
    return 'ready';
  } catch (e) {
    return errorCode(e) === 'unavailable' ? 'unavailable' : 'failed';
  }
}

export async function revokeSharedPage(id: string): Promise<boolean> {
  try {
    await callComputer('shares.revoke', { id });
    patch((m) => ({ shares: m.shares.filter((x) => x.id !== id) }));
    keepLocalCacheSoon();
    return true;
  } catch {
    return false;
  }
}

/* ---------- Meetings ---------- */

export async function loadMeetings(query: string = model.get().meetings.query): Promise<void> {
  patch((m) => ({ meetings: { ...m.meetings, query, opened: true } }));
  const l = link;
  if (!l || !isConnected(model.get().conn)) return;
  try {
    const { items } = await l.call('meetings.list', query.trim() ? { query: query.trim() } : {});
    if (link === l && model.get().meetings.query === query) {
      patch((m) => ({ meetings: { ...m.meetings, items, loaded: true, unavailable: false } }));
    }
  } catch (e) {
    const code = errorCode(e);
    if (link === l && (code === 'unavailable' || code === 'method_not_found')) {
      patch((m) => ({ meetings: { ...m.meetings, loaded: true, unavailable: true, items: [] } }));
    }
  }
}

export function cachedPhoneMeeting(id: string): Meeting | undefined {
  return model.get().meetingBodies[id];
}

export async function openPhoneMeeting(id: string): Promise<Meeting | null> {
  const cached = model.get().meetingBodies[id];
  if (!link || !isConnected(model.get().conn)) return cached ?? null;
  try {
    const meeting = await callComputer('meetings.get', { id });
    patch((m) => ({ meetingBodies: { ...m.meetingBodies, [meeting.id]: meeting } }));
    return meeting;
  } catch (e) {
    return errorCode(e) === 'not_found' ? null : (cached ?? null);
  }
}

export async function startPhoneMeeting(input: MeetingStartInput): Promise<Meeting | null> {
  try {
    const meeting = await callComputer('meetings.start', input);
    patch((m) => ({
      meetings: { ...m.meetings, items: withMeeting(m.meetings.items, meeting), unavailable: false, loaded: true },
      meetingBodies: { ...m.meetingBodies, [meeting.id]: meeting },
    }));
    return meeting;
  } catch (e) {
    const code = errorCode(e);
    if (code === 'unavailable' || code === 'method_not_found') {
      patch((m) => ({ meetings: { ...m.meetings, unavailable: true, loaded: true } }));
    }
    return null;
  }
}

export async function appendPhoneMeeting(id: string, segments: MeetingSegment[]): Promise<boolean> {
  if (!segments.length) return true;
  try {
    await callComputer('meetings.append', { id, segments });
    patch((m) => {
      const cur = m.meetingBodies[id];
      if (!cur) return {};
      const next: Meeting = { ...cur, segments: [...cur.segments, ...segments], updatedAt: Date.now() };
      return {
        meetingBodies: { ...m.meetingBodies, [id]: next },
        meetings: { ...m.meetings, items: withMeeting(m.meetings.items, next) },
      };
    });
    return true;
  } catch {
    return false;
  }
}

export async function finishPhoneMeeting(id: string, durationMs?: number): Promise<Meeting | null> {
  try {
    const meeting = await callComputer('meetings.finish', { id, ...(durationMs !== undefined ? { durationMs } : {}) });
    patch((m) => ({
      meetings: { ...m.meetings, items: withMeeting(m.meetings.items, meeting) },
      meetingBodies: { ...m.meetingBodies, [meeting.id]: meeting },
    }));
    return meeting;
  } catch {
    return null;
  }
}

export async function updatePhoneMeeting(id: string, change: MeetingUpdatePatch): Promise<Meeting | null> {
  try {
    const meeting = await callComputer('meetings.update', { id, patch: change });
    patch((m) => ({
      meetings: { ...m.meetings, items: withMeeting(m.meetings.items, meeting) },
      meetingBodies: { ...m.meetingBodies, [meeting.id]: meeting },
    }));
    return meeting;
  } catch {
    return null;
  }
}

export async function removePhoneMeeting(id: string): Promise<boolean> {
  try {
    await callComputer('meetings.remove', { id });
    patch((m) => {
      const meetingBodies = { ...m.meetingBodies };
      delete meetingBodies[id];
      return { meetings: { ...m.meetings, items: m.meetings.items.filter((x) => x.id !== id) }, meetingBodies };
    });
    return true;
  } catch {
    return false;
  }
}

export async function savePhoneMeetingToNote(meeting: Meeting, lang: 'en' | 'ar'): Promise<Note | null> {
  try {
    const note = await callComputer('notes.add', {
      title: meeting.title,
      body: buildPhoneMeetingNoteBody(meeting, lang),
    });
    patch((m) => ({
      notes: { ...m.notes, items: withNote(m.notes.items, note) },
      noteBodies: { ...m.noteBodies, [note.id]: note },
    }));
    keepLocalCacheSoon();
    await updatePhoneMeeting(meeting.id, { noteId: note.id });
    return note;
  } catch {
    return null;
  }
}

export async function summarizePhoneMeeting(
  meeting: Meeting,
  botId: string,
  botName: string | undefined,
  lang: 'en' | 'ar',
): Promise<void> {
  await sendToBot(botId, buildPhoneMinutesPrompt(meeting, lang, botName), undefined, meeting.threadId);
}

export async function pullPhoneComposioMeetings(botId: string, lang: 'en' | 'ar'): Promise<void> {
  await sendToBot(botId, buildPhoneComposioPrompt(lang));
}

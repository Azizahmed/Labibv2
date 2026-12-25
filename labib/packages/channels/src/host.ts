/**
 * The chat channels' host: Slack, Discord, WhatsApp and Microsoft Teams beside AppuBot's Telegram, the same way.
 *
 *  - A channel is one app or bot of the person's own on a platform (its credentials), answering as one of their bots.
 *  - Only the owner may command it: a stranger is told how to pair, and `pair <code>` with the code shown in Settings
 *    (new after each pairing; five wrong tries lock that person out for 15 minutes) adds them to `allowedUsers`.
 *  - Each conversation there (a DM, a Slack thread, a Discord channel, a WhatsApp number, a Teams chat) is a thread
 *    of its own (`source: 'channel'`, `channel: '<channel id>:<conversation>'`); `!new` starts another.
 *  - A message becomes a turn in that thread (files with it, a voice note heard here when the speech model is); what
 *    the bot says mid-turn (`send_message`, `send_file`, `show_page`) goes at once, the rest when the turn completes.
 *    Its questions and approvals are asked there too, answered by a reply.
 *  - WhatsApp and Teams deliver to a webhook: only where this computer has a public address (a Labib cloud computer,
 *    `/hooks/<platform>/<id>` on its public port). Elsewhere they say so instead of pretending.
 * AppuBot's core reaches it through `CoreDeps.chatChannels` (apps/desktop/src/main/core/context.ts).
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { randomBytes, randomInt } from 'node:crypto';
import WebSocket from 'ws';
import { ChatChannelSchema, type ChatChannel, type ChatPlatform, type FileAttachment, type MethodParams, type Part } from '@appubot/protocol';
import type { ChannelsCore } from './core';
import { ChatStore, type StoredChat } from './store';
import { langOf, say, type Lang } from './texts';
import { BACKOFF_MS, ChannelError, isTransient, type Connector, type ConnectorEnv, type Incoming, type PlatformSpec, type SocketFactory, type Target } from './types';
import { SLACK } from './slack';
import { DISCORD } from './discord';
import { WHATSAPP } from './whatsapp';
import { TEAMS } from './teams';

export const PLATFORMS: Record<ChatPlatform, PlatformSpec> = { slack: SLACK, discord: DISCORD, whatsapp: WHATSAPP, teams: TEAMS };

/** Where a cloud computer's webhooks are (the gateway's route, apps/desktop/src/main/core/gateway.ts `CHAT_HOOKS_PATH`). */
export const HOOKS_PATH = '/hooks/';
/** What a channel that needs a webhook says on a computer without a public address. */
export const NO_PUBLIC_URL = 'This needs a public web address for the platform to deliver messages to, and this computer has none. Connect it on your Labib cloud computer instead.';
/** What a channel says when its saved credentials can't be opened on this computer (the key that sealed them is gone or another). */
export const CREDENTIALS_LOCKED = 'Its saved credentials can’t be opened on this computer. Paste them again to reconnect.';
/** the waits between a start that failed for a passing reason and the next try (then every last one) */
export const START_RETRY_DELAYS_MS = [15_000, 60_000, 300_000];
/** the most a file may weigh, either way */
const FETCH_MAX = 25 * 1024 * 1024;
const SEND_MAX = 50 * 1024 * 1024;
/** wrong pairing codes before a person is locked out, and for how long */
const PAIR_TRIES = 5;
const PAIR_LOCK_MS = 15 * 60_000;
/** a stranger is told how to pair at most once a minute */
const STRANGER_EVERY_MS = 60_000;
const TYPING_MAX_MS = 15 * 60_000;
const SEEN_KEPT = 2000;

export class HostError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = 'HostError';
  }
}

export const newCode = (): string => String(randomInt(0, 1_000_000)).padStart(6, '0');
const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** `ws` as the connectors' socket (the app's). */
export const wsSocket: SocketFactory = (url, h) => {
  const ws = new WebSocket(url, { handshakeTimeout: 15_000 });
  ws.on('open', () => h.open());
  ws.on('message', (data) => h.message(data.toString()));
  ws.on('close', (code, reason) => h.close(code, reason.toString()));
  ws.on('error', (e) => h.error(e));
  return {
    send: (text) => { if (ws.readyState === WebSocket.OPEN) ws.send(text); },
    close: (code) => { try { if (ws.readyState === WebSocket.CONNECTING) ws.terminate(); else ws.close(code ?? 1000); } catch { /* gone */ } },
  };
};

export interface ChatChannelsOptions {
  /** the platforms (tests replace one) */
  platforms?: Partial<Record<ChatPlatform, PlatformSpec>>;
  /** the sockets Slack and Discord use (default `ws`) */
  socket?: SocketFactory;
  retryDelays?: number[];
  backoffMs?: number[];
}

/** A turn a chat channel started: where its reply goes. */
interface Turn {
  channelId: string;
  conversation: string;
  target: Target;
  threadId: string;
  lang: Lang;
  /** files that went out mid-turn: not sent again with the reply */
  sentFiles: Set<string>;
  /** what goes out mid-turn, in order; the reply waits for it */
  sending: Promise<void>;
}

type Pending =
  | { kind: 'question'; id: string; options: string[] }
  | { kind: 'permission'; id: string; title: string; allow?: string; deny?: string };

/** One channel's connection: its start, stop, retries and "typing…". */
class Runner {
  conn: Connector | null = null;
  /** while the person's other copy of Labib listens: what a reply under way here still goes out with */
  spare: Connector | null = null;
  /** what `conn` was made with (credentials changed on the other copy start it anew) */
  key = '';
  private starting: Promise<void> = Promise.resolve();
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retries = 0;
  private typing = new Map<string, ReturnType<typeof setInterval>>();
  /** conversations told this run that voice notes need the speech model */
  hinted = new Set<string>();

  constructor(private host: ChatChannelsService, readonly id: string) {}

  get listening(): boolean { return !!this.conn; }

  start(retry = false): Promise<void> {
    const run = this.starting.then(() => this.doStart(retry));
    this.starting = run.catch(() => undefined);
    return run;
  }

  private async doStart(retry: boolean): Promise<void> {
    const set = this.host.store.get(this.id);
    if (set?.enabled && !this.host.may(set)) { await this.doRest(); return; }
    if (retry && this.conn && set && this.key === this.host.keyOf(set)) return;
    if (!retry) this.retries = 0;
    await this.stop(false);
    const c = this.host.store.get(this.id);
    if (!c || !c.enabled) return;
    const spec = this.host.platforms[c.platform];
    if (this.host.store.locked(c)) { this.host.save(this.id, { status: 'error', error: CREDENTIALS_LOCKED }); return; }
    const creds = this.host.store.credentials(c);
    const missing = spec.credentials.filter((s) => s.required && !creds[s.key]).map((s) => s.key);
    if (missing.length) { this.host.save(this.id, { status: 'error', error: `Add its ${missing.join(', ')} first.` }); return; }
    if (spec.webhook && !this.host.publicUrl()) { this.host.save(this.id, { status: 'error', error: NO_PUBLIC_URL }); return; }
    let conn: Connector | null = null;
    const env: ConnectorEnv = {
      id: this.id, creds, fetch: this.host.fetch, socket: this.host.socket, log: this.host.core.log,
      receive: (m) => { if (conn && this.conn === conn) this.host.receive(this, m); },
      down: (e) => { if (conn && this.conn === conn) void this.lost(conn, e); },
      ...(c.verifyToken ? { verifyToken: c.verifyToken } : {}),
      ...(this.host.backoffMs ? { backoffMs: this.host.backoffMs } : {}),
    };
    conn = spec.make(env);
    try {
      const { handle } = await conn.start();
      if (!this.host.store.get(this.id)?.enabled) { await conn.stop().catch(() => undefined); return; }
      this.conn = conn;
      this.spare = null;
      this.key = this.host.keyOf(c);
      const now = this.host.store.get(this.id)!;
      this.host.save(this.id, { status: 'running', error: undefined, handle, pairingCode: now.pairingCode ?? newCode() });
      this.host.core.log.info(`chat channel ${this.id} (${spec.name}): connected as ${handle}`);
    } catch (e) {
      await conn.stop().catch(() => undefined);
      this.failed(e);
    }
  }

  /** the connection went after it started (a revoked token, the network for too long) */
  private async lost(conn: Connector, e: Error): Promise<void> {
    this.conn = null;
    this.stopAllTyping();
    await conn.stop().catch(() => undefined);
    this.failed(e);
  }

  private failed(e: unknown): void {
    const text = errText(e);
    this.host.core.log.warn(`chat channel ${this.id}: start failed`, text);
    const again = isTransient(e) && this.scheduleRetry();
    if (this.host.store.get(this.id)?.enabled) this.host.save(this.id, { status: 'error', error: again ? `${text} Labib will try again.` : text });
  }

  private scheduleRetry(): boolean {
    const delays = this.host.retryDelays;
    if (!delays.length) return false;
    const ms = delays[Math.min(this.retries, delays.length - 1)]!;
    this.retries += 1;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.host.store.get(this.id)?.enabled || this.conn) return;
      void this.start(true).catch((err) => this.host.core.log.warn(`chat channel ${this.id}: retry failed`, errText(err)));
    }, ms);
    this.retryTimer.unref?.();
    return true;
  }

  /** the other copy listens now: nothing more is taken in here, and what is being answered still goes out */
  rest(): Promise<void> {
    const run = this.starting.then(() => this.doRest());
    this.starting = run.catch(() => undefined);
    return run;
  }

  private async doRest(): Promise<void> {
    if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null; }
    this.stopAllTyping();
    const conn = this.conn;
    if (conn) {
      this.spare = conn;
      this.conn = null;
      await conn.stop().catch((e) => this.host.core.log.warn(`chat channel ${this.id}: stop failed`, errText(e)));
      this.host.core.log.info(`chat channel ${this.id}: the other copy of Labib answers now`);
    }
    // it is connected, on the other copy
    const c = this.host.store.get(this.id);
    if (c && (c.status !== 'running' || c.error)) this.host.save(this.id, { status: 'running', error: undefined });
  }

  async stop(markStopped = true): Promise<void> {
    const conn = this.conn;
    this.conn = null;
    this.spare = null;
    if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null; }
    this.stopAllTyping();
    this.hinted.clear();
    if (conn) await conn.stop().catch((e) => this.host.core.log.warn(`chat channel ${this.id}: stop failed`, errText(e)));
    const c = this.host.store.get(this.id);
    if (markStopped && c && c.status !== 'stopped') this.host.save(this.id, { status: 'stopped', error: undefined });
  }

  startTyping(conversation: string, target: Target): void {
    const conn = this.conn;
    if (!conn?.typing) return;
    this.stopTyping(conversation);
    const started = Date.now();
    const tick = () => {
      if (this.conn !== conn || Date.now() - started > TYPING_MAX_MS) { this.stopTyping(conversation); return; }
      void conn.typing!(target).catch(() => undefined);
    };
    tick();
    if (!conn.typingEveryMs) return;
    const t = setInterval(tick, conn.typingEveryMs);
    t.unref?.();
    this.typing.set(conversation, t);
  }

  stopTyping(conversation: string): void {
    const t = this.typing.get(conversation);
    if (t) { clearInterval(t); this.typing.delete(conversation); }
  }

  private stopAllTyping(): void { for (const k of [...this.typing.keys()]) this.stopTyping(k); }
}

export class ChatChannelsService {
  readonly store: ChatStore;
  readonly platforms: Record<ChatPlatform, PlatformSpec>;
  readonly socket: SocketFactory;
  readonly fetch: typeof fetch;
  retryDelays: number[];
  readonly backoffMs: number[] | undefined;
  private runners = new Map<string, Runner>();
  /** agent message id → the chat that asked */
  private turns = new Map<string, Turn>();
  /** `<channel id>:<conversation>` → the question or approval waiting for a reply there */
  private pending = new Map<string, Pending>();
  /** approvals answered from a chat here (no "answered in the app" note for them) */
  private answeredHere = new Set<string>();
  /** message ids heard already (a platform that delivers twice) */
  private seen = new Set<string>();
  /** each conversation's messages, one after another */
  private queues = new Map<string, Promise<void>>();
  /** wrong pairing codes per `<channel id>:<user>` */
  private pairFails = new Map<string, { n: number; until: number }>();
  private toldStranger = new Map<string, number>();
  private offs: (() => void)[] = [];

  constructor(readonly core: ChannelsCore, o: ChatChannelsOptions = {}) {
    this.store = new ChatStore(core, core.log);
    this.platforms = { ...PLATFORMS, ...o.platforms };
    this.socket = o.socket ?? wsSocket;
    this.fetch = core.deps.fetch ?? fetch;
    this.retryDelays = o.retryDelays ?? START_RETRY_DELAYS_MS;
    this.backoffMs = o.backoffMs;
    // a channel's status from before a restart isn't true any more: nothing runs until `start`
    for (const c of this.store.all()) if (c.status === 'running') this.store.update(c.id, { status: 'stopped' });
    this.offs.push(core.s.chat.onTurnCompleted((e) => {
      const t = this.turns.get(e.message.id);
      if (!t) return;
      this.turns.delete(e.message.id);
      void this.completed(t, e).catch((err) => core.log.warn('chat channel reply failed', errText(err)));
    }));
    this.offs.push(core.bus.on((ev) => {
      if (ev.event === 'question.asked') void this.question(ev.payload as QuestionAsked).catch(() => undefined);
      else if (ev.event === 'permission.requested') void this.permission(ev.payload as PermissionAsked).catch(() => undefined);
      else if (ev.event === 'permission.resolved') void this.permissionResolved((ev.payload as { id: string }).id).catch(() => undefined);
    }));
  }

  publicUrl(): string | null { return this.core.deps.cloud?.publicUrl?.replace(/\/+$/, '') || null; }

  /* -------------------------------------------------------------- settings */

  list(): { channels: ChatChannel[]; publicUrl: string | null } {
    return { channels: this.store.all().map((c) => this.toWire(c)), publicUrl: this.publicUrl() };
  }

  private toWire(c: StoredChat): ChatChannel {
    const spec = this.platforms[c.platform];
    const pub = this.publicUrl();
    return ChatChannelSchema.parse({
      id: c.id, platform: c.platform, enabled: c.enabled, status: c.status, allowedUsers: c.allowedUsers,
      saved: c.secrets ? Object.keys(this.store.credentials(c)) : [],
      ...(this.store.locked(c) ? { locked: true } : {}),
      ...(c.botId ? { botId: c.botId } : {}),
      ...(c.error ? { error: c.error } : {}),
      ...(c.handle ? { handle: c.handle } : {}),
      ...(c.pairingCode && c.status === 'running' ? { pairingCode: c.pairingCode } : {}),
      ...(spec.webhook && pub ? { webhookUrl: `${pub}${HOOKS_PATH}${c.platform}/${c.id}` } : {}),
      ...(c.verifyToken ? { verifyToken: c.verifyToken } : {}),
    });
  }

  save(id: string, patch: Partial<StoredChat>): StoredChat { return this.store.update(id, patch); }

  private runner(id: string): Runner {
    let r = this.runners.get(id);
    if (!r) { r = new Runner(this, id); this.runners.set(id, r); }
    return r;
  }

  /** the bot a channel answers as: its own pick, else the first bot */
  private botOf(c: StoredChat): string | undefined {
    return c.botId && this.core.s.bots.get(c.botId) ? c.botId : this.core.s.bots.list()[0]?.id;
  }

  async configure(p: MethodParams<'chatChannels.configure'>): Promise<ChatChannel> {
    let c = p.id ? this.store.get(p.id) : undefined;
    if (p.id && !c) throw new HostError('not_found', 'No such chat channel');
    if (p.botId && !this.core.s.bots.get(p.botId)) throw new HostError('not_found', `Bot not found: ${p.botId}`);
    if (c && p.platform && p.platform !== c.platform) throw new HostError('invalid_params', 'A channel stays on its platform: add another one instead');
    if (!c && !p.platform) throw new HostError('invalid_params', 'platform: Required');
    const spec = this.platforms[c?.platform ?? p.platform!];
    // every value checked before anything is made or kept
    for (const [k, raw] of Object.entries(p.credentials ?? {})) {
      const field = spec.credentials.find((f) => f.key === k);
      if (!field) throw new HostError('invalid_params', `${spec.name} takes no "${k}"`);
      const v = raw.trim();
      if (v && field.pattern && !field.pattern.test(v)) throw new HostError('invalid_params', `${k}: ${field.hint ?? 'not in the right form'}`);
    }
    // two channels on one app would take each other's messages
    const first = spec.credentials[0]!.key;
    const firstValue = p.credentials?.[first]?.trim();
    if (firstValue && this.store.all().some((o) => o.id !== p.id && o.platform === spec.platform && this.store.credentials(o)[first] === firstValue)) {
      throw new HostError('invalid_params', `Another of your bots already uses this ${spec.name} ${first}`);
    }
    if (!c) {
      const platform = p.platform!;
      const botId = p.botId ?? this.core.s.bots.list()[0]?.id;
      c = this.store.add({
        id: `${platform}-${randomBytes(4).toString('hex')}`, platform, enabled: false, status: 'stopped', allowedUsers: [],
        ...(botId ? { botId } : {}),
        ...(this.platforms[platform].webhook ? { verifyToken: randomBytes(18).toString('base64url') } : {}),
      });
    }
    const patch: Partial<StoredChat> = {};
    if (p.credentials) {
      const creds = { ...this.store.credentials(c) };
      for (const [k, raw] of Object.entries(p.credentials)) {
        const v = raw.trim();
        if (v) creds[k] = v;
        else delete creds[k];
      }
      try { patch.secrets = this.store.seal(creds); } catch (e) { throw new HostError('internal', e instanceof Error ? e.message : String(e)); }
    }
    if (p.botId !== undefined) patch.botId = p.botId;
    if (p.enabled !== undefined) patch.enabled = p.enabled;
    if (p.allowedUsers !== undefined) patch.allowedUsers = [...new Set(p.allowedUsers.map((u) => u.trim()).filter(Boolean))];
    c = this.save(c.id, patch);
    if (p.credentials !== undefined || p.enabled !== undefined || !this.runner(c.id).listening) {
      const r = this.runner(c.id);
      if (c.enabled) await r.start();
      else await r.stop();
    }
    return this.toWire(this.store.get(c.id)!);
  }

  async remove(id: string): Promise<{ ok: true }> {
    if (!this.store.get(id)) throw new HostError('not_found', 'No such chat channel');
    await this.runners.get(id)?.stop(false);
    this.runners.delete(id);
    this.store.remove(id);
    for (const [k, t] of this.turns) if (t.channelId === id) this.turns.delete(k);
    return { ok: true };
  }

  /* --------------- one synced Labib, several copies (docs/SYNC-PLAN.md, Phase 4) */

  /** whether this copy listens on it now (the core's `ChannelsService.mayListen`) */
  may(c: StoredChat): boolean {
    const s = this.core.s.channels;
    return !s?.shared || s.mayListen(this.platforms[c.platform].webhook ? 'webhook' : 'socket', c.botId);
  }

  keyOf(c: StoredChat): string { return JSON.stringify([this.store.credentials(c), c.verifyToken ?? '']); }

  get synced(): ChatStore['synced'] { return this.store.synced; }

  /** those that hold a connection open: the others are delivered to the cloud computer as it is */
  toHandOver(): boolean { return this.store.all().some((c) => c.enabled && !this.platforms[c.platform].webhook); }

  /** each channel listens here, or rests, as it should now; ones gone or switched off on the other copy stop */
  async follow(): Promise<void> {
    for (const [id, r] of [...this.runners]) if (!this.store.get(id)) { await r.stop(false); this.runners.delete(id); }
    await Promise.all(this.store.all().map(async (c) => {
      const r = this.runner(c.id);
      if (!c.enabled) await r.stop();
      else if (this.may(c)) await r.start(true);
      else await r.rest();
    }));
  }

  /** nothing more is taken in here (Labib quits, and the cloud computer goes on) */
  async rest(): Promise<void> { await Promise.all([...this.runners.values()].filter((r) => r.listening).map((r) => r.rest())); }

  /* ------------------------------------------------------------ lifecycle */

  async start(): Promise<void> {
    await Promise.all(this.store.all().filter((c) => c.enabled).map((c) => this.runner(c.id).start()));
  }

  async stop(markStopped = true): Promise<void> {
    await Promise.all([...this.runners.values()].map((r) => r.stop(markStopped)));
  }

  /** Back from sleep: a socket held over a sleep is likely dead, so those reconnect; one that failed tries again now. */
  async afterWake(why: string): Promise<void> {
    await Promise.all(this.store.all().filter((c) => c.enabled).map(async (c) => {
      const r = this.runner(c.id);
      try {
        if (!this.platforms[c.platform].webhook) await r.start();
        else if (!r.listening) await r.start(true);
      } catch (e) { this.core.log.warn(`chat channel ${c.id}: after ${why}`, errText(e)); }
    }));
  }

  listening(): string[] { return [...this.runners.values()].filter((r) => r.listening).map((r) => r.id); }

  /** A delivery to `/hooks/<platform>/<id>`; null when no running channel takes it. */
  async webhook(platform: string, id: string, req: Request): Promise<Response | null> {
    const c = this.store.get(id);
    const conn = this.runners.get(id)?.conn;
    if (!c || c.platform !== platform || !conn?.webhook) return null;
    return conn.webhook(req);
  }

  dispose(): void { for (const off of this.offs.splice(0)) off(); }

  /* ------------------------------------------------------------- messages */

  receive(r: Runner, m: Incoming): void {
    const seenKey = `${r.id}:${m.id}`;
    if (this.seen.has(seenKey)) return;
    this.seen.add(seenKey);
    if (this.seen.size > SEEN_KEPT) this.seen.delete(this.seen.values().next().value!);
    const key = `${r.id}:${m.conversation}`;
    const next = (this.queues.get(key) ?? Promise.resolve()).then(() => this.handle(r, m)).catch((e) => this.core.log.warn(`chat channel ${r.id}: a message failed`, errText(e)));
    this.queues.set(key, next);
    void next.then(() => { if (this.queues.get(key) === next) this.queues.delete(key); });
  }

  private async handle(r: Runner, m: Incoming): Promise<void> {
    const c = this.store.get(r.id);
    const conn = r.conn;
    if (!c || !conn) return;
    const lang = langOf(m.text);
    const reply = (text: string) => conn.sendText(m.target, text).catch((e) => this.core.log.warn(`chat channel ${c.id}: a reply failed`, errText(e)));
    if (!c.allowedUsers.includes(m.userId)) { await this.stranger(c, m, lang, reply); return; }
    const botId = this.botOf(c);
    if (!botId) return;
    const bot = this.core.s.bots.get(botId)!;
    const text = m.text.trim();
    const key = `${c.id}:${m.conversation}`;

    const cmd = /^[!/](new|stop|help|start)\s*$/i.exec(text)?.[1]?.toLowerCase();
    if (cmd === 'help' || cmd === 'start') { await reply(say(lang, 'help', { bot: bot.name })); return; }
    if (cmd === 'new') {
      this.newThread(c, m, botId);
      await reply(say(lang, 'newChat'));
      return;
    }
    if (cmd === 'stop') {
      r.stopTyping(m.conversation);
      const tid = c.threads?.[m.conversation];
      if (tid && this.core.s.threads.get(tid)) await this.core.s.chat.cancel(tid).catch(() => undefined);
      await reply(say(lang, 'stopped'));
      return;
    }

    const pend = this.pending.get(key);
    if (pend?.kind === 'permission') {
      const yes = /^[!/]?(allow|yes|approve|ok|نعم|موافق|اسمح)$/i.test(text);
      const no = /^[!/]?(deny|no|reject|لا|ارفض)$/i.test(text);
      if (yes || no) {
        this.pending.delete(key);
        const opt = yes ? pend.allow : pend.deny;
        let ok = false;
        if (opt) { try { this.answeredHere.add(pend.id); this.core.s.chat.respondPermission(pend.id, opt, c.platform); ok = true; } catch { /* answered already */ } }
        await reply(ok ? say(lang, yes ? 'allowed' : 'denied') : say(lang, 'answeredElsewhere', { title: pend.title }));
        if (ok) r.startTyping(m.conversation, m.target);
        return;
      }
    }
    if (pend?.kind === 'question' && text && !m.files.length) {
      this.pending.delete(key);
      const n = /^\d{1,2}$/.test(text) ? Number(text) : NaN;
      try {
        this.core.s.agentBridge.answer(pend.id, pend.options[n - 1] ?? text);
        r.startTyping(m.conversation, m.target);
        return;
      } catch { /* the question expired: a new message */ }
    }

    const threadId = this.threadFor(c, m, botId);
    const attachments: string[] = [];
    const notes: string[] = [];
    let voice: { recordingId: string; durationMs: number; text: string } | undefined;
    const texts = text ? [text] : [];
    for (const f of m.files) {
      if ((f.size ?? 0) > FETCH_MAX) { notes.push(say(lang, 'fetchTooBig', { name: f.name })); continue; }
      let bytes: Uint8Array;
      try { bytes = await f.fetch(); } catch (e) { notes.push(say(lang, 'fetchFailed', { name: f.name, error: errText(e) })); continue; }
      if (bytes.byteLength > FETCH_MAX) { notes.push(say(lang, 'fetchTooBig', { name: f.name })); continue; }
      const rec = this.core.s.files.upload(bytes, f.name, f.mime, threadId);
      if (f.voice && !voice && this.core.s.voice.ready('stt')) {
        r.startTyping(m.conversation, m.target);
        try {
          const ogg = /ogg|opus/i.test(f.mime ?? '') || /\.(ogg|oga|opus)$/i.test(f.name);
          const heard = await this.core.s.voice.transcribe({ audio: bytes, format: ogg ? 'ogg' : 'encoded', ...(f.mime ? { mimeType: f.mime } : {}) });
          this.core.s.files.markVoice?.(rec.id); // LABIB: never in Files even if silent (feedback 2026-12-20 #3)
          voice = { recordingId: rec.id, durationMs: Math.round((f.voice.seconds ?? 0) * 1000), text: heard.text.trim() };
          continue;
        } catch (e) {
          this.core.log.warn(`chat channel ${c.id}: hearing a voice note failed`, errText(e));
        }
      } else if (f.voice && !r.hinted.has(m.conversation)) {
        r.hinted.add(m.conversation);
        notes.push(say(lang, 'speechModel'));
      }
      if (f.voice) texts.push(`(A voice message${f.voice.seconds ? `, ${Math.round(f.voice.seconds)}s` : ''})`);
      attachments.push(rec.id);
    }
    if (notes.length) await reply(notes.map((n) => (n.startsWith('🎙') ? n : `⚠️ ${n}`)).join('\n'));
    if (voice && !voice.text) { r.stopTyping(m.conversation); await reply(say(lang, 'silence')); return; }
    const body = [...texts, ...(voice ? [voice.text] : [])].join('\n\n');
    if (!body && !attachments.length) { r.stopTyping(m.conversation); return; }
    let agentMessageId: string;
    try {
      ({ agentMessageId } = this.core.s.chat.send({
        threadId, text: body, attachments: attachments.map((id) => ({ id })), images: [],
        ...(voice ? { voice: { recordingId: voice.recordingId, durationMs: voice.durationMs } } : {}),
      }, 'channel'));
    } catch (e) {
      r.stopTyping(m.conversation);
      await reply(say(lang, 'failed', { error: errText(e) }));
      return;
    }
    this.turns.set(agentMessageId, { channelId: c.id, conversation: m.conversation, target: m.target, threadId, lang, sentFiles: new Set(), sending: Promise.resolve() });
    r.startTyping(m.conversation, m.target);
  }

  /** Someone not allowed yet: `pair <code>` lets them in; anything else is told how. */
  private async stranger(c: StoredChat, m: Incoming, lang: Lang, reply: (t: string) => Promise<unknown>): Promise<void> {
    const spec = this.platforms[c.platform];
    const who = `${c.id}:${m.userId}`;
    const pm = /^[!/]?pair\s+(\d{6})$/i.exec(m.text.trim());
    const now = Date.now();
    if (pm) {
      const f = this.pairFails.get(who);
      if (f && f.until > now) { await reply(say(lang, 'locked')); return; }
      if (c.pairingCode && pm[1] === c.pairingCode) {
        this.pairFails.delete(who);
        this.save(c.id, { allowedUsers: [...new Set([...c.allowedUsers, m.userId])], pairingCode: newCode() });
        const bot = this.core.s.bots.get(this.botOf(c) ?? '');
        await reply(say(lang, 'paired', { bot: bot?.name ?? 'Labib' }));
        this.core.s.notifications.notify({ title: `${spec.name} paired`, body: `${m.userName ?? 'Someone'} can now message ${bot?.name ?? 'your bot'}${c.handle ? ` (${c.handle})` : ''}.`, level: 'success' });
        return;
      }
      const n = (f?.n ?? 0) + 1;
      this.pairFails.set(who, n >= PAIR_TRIES ? { n: 0, until: now + PAIR_LOCK_MS } : { n, until: 0 });
      this.core.log.warn(`chat channel ${c.id}: a wrong pairing code from ${m.userId}`);
      await reply(say(lang, n >= PAIR_TRIES ? 'locked' : 'wrongCode', { platform: spec.name }));
      return;
    }
    if ((this.toldStranger.get(who) ?? 0) > now - STRANGER_EVERY_MS) return;
    this.toldStranger.set(who, now);
    await reply(say(lang, 'private', { platform: spec.name }));
  }

  /** The conversation's thread now, made on its first message. */
  private threadFor(c: StoredChat, m: Incoming, botId: string): string {
    const id = this.store.get(c.id)?.threads?.[m.conversation];
    const t = id ? this.core.s.threads.get(id) : undefined;
    if (t && t.botId === botId) return t.id;
    return this.newThread(c, m, botId);
  }

  private newThread(c: StoredChat, m: Incoming, botId: string): string {
    const spec = this.platforms[c.platform];
    const t = this.core.s.threads.create({ botId, title: `${spec.name} · ${m.title}`, source: 'channel', channel: `${c.id}:${m.conversation}` });
    const now = this.store.get(c.id);
    this.save(c.id, { threads: { ...now?.threads, [m.conversation]: t.id } });
    return t.id;
  }

  /* ---------------------------------------------------------------- turns */

  private conn(t: Turn): Connector | null { const r = this.runners.get(t.channelId); return r?.conn ?? r?.spare ?? null; }

  /** Where a turn's reply goes back to, as the core keeps it over a restart (a turn that waits for a free place), and set again after it. */
  routeOf(agentMessageId: string): Record<string, unknown> | undefined {
    const t = this.turns.get(agentMessageId);
    return t && { channelId: t.channelId, conversation: t.conversation, target: t.target, threadId: t.threadId, lang: t.lang };
  }
  reroute(agentMessageId: string, turn: Record<string, unknown>): void {
    this.turns.set(agentMessageId, { ...(turn as unknown as Turn), sentFiles: new Set(), sending: Promise.resolve() });
  }

  /** A message the bot sent mid-turn (`send_message`). */
  said(agentMessageId: string, text: string): void {
    const t = this.turns.get(agentMessageId);
    const conn = t && this.conn(t);
    if (!t || !conn) return;
    t.sending = t.sending.then(() => conn.sendText(t.target, text)).catch((e) => this.core.log.warn('chat channel message failed', errText(e)));
  }

  /** A file the bot sent mid-turn (`send_file`, `show_page`, `send_voice`). */
  fileSent(agentMessageId: string, file: FileAttachment): void {
    const t = this.turns.get(agentMessageId);
    if (!t) return;
    t.sentFiles.add(file.id);
    t.sending = t.sending.then(() => this.sendFile(t, file)).catch((e) => this.core.log.warn('chat channel file failed', errText(e)));
  }

  private async sendFile(t: Turn, file: FileAttachment): Promise<void> {
    const conn = this.conn(t);
    const rec = this.core.s.files.getRecord(file.id);
    if (!conn || !rec || !existsSync(rec.storedPath)) return;
    const c = this.store.get(t.channelId);
    const name = this.platforms[c?.platform ?? 'slack'].name;
    if (rec.size > SEND_MAX) { await conn.sendText(t.target, say(t.lang, 'fileTooBig', { name: rec.name })); return; }
    const bytes = new Uint8Array(await readFile(rec.storedPath));
    const ok = await conn.sendFile(t.target, { name: rec.name, mime: rec.mimeType || 'application/octet-stream', bytes, ...(file.caption ? { caption: file.caption } : {}) });
    if (!ok) await conn.sendText(t.target, say(t.lang, 'fileNotHere', { name: rec.name, platform: name }));
  }

  private async completed(t: Turn, e: { message: { parts: Part[]; error?: string }; status: string }): Promise<void> {
    const r = this.runners.get(t.channelId);
    r?.stopTyping(t.conversation);
    const conn = this.conn(t);
    if (!conn) return;
    if (e.status === 'error') { await conn.sendText(t.target, say(t.lang, 'failed', { error: e.message.error ?? say(t.lang, 'somethingWrong') })); return; }
    if (e.status !== 'complete') return;
    await t.sending;
    const text = e.message.parts.filter((p): p is Extract<Part, { type: 'text' }> => p.type === 'text' && !p.said).map((p) => p.text).join('\n\n').trim();
    if (text) await conn.sendText(t.target, text);
    for (const p of e.message.parts) {
      if (p.type !== 'file' || t.sentFiles.has(p.file.id)) continue;
      await this.sendFile(t, p.file).catch((err) => this.core.log.warn('chat channel file failed', errText(err)));
    }
  }

  /** the chat waiting on a turn in this thread (the latest, if several) */
  private turnIn(threadId: string): Turn | undefined {
    let found: Turn | undefined;
    for (const t of this.turns.values()) if (t.threadId === threadId) found = t;
    return found;
  }

  private async question(q: QuestionAsked): Promise<void> {
    const t = this.turnIn(q.threadId);
    const conn = t && this.conn(t);
    if (!t || !conn) return;
    this.runners.get(t.channelId)?.stopTyping(t.conversation);
    const key = `${t.channelId}:${t.conversation}`;
    const kind = q.form?.kind;
    if (kind === 'vault' || kind === 'telegram') { await conn.sendText(t.target, say(t.lang, 'secretCard', { question: q.question })); return; }
    if (kind === 'app') { await conn.sendText(t.target, say(t.lang, 'appCard', { question: q.question })); return; }
    if (q.form && kind !== 'routine' && kind !== 'bot' && q.form.fields?.length) {
      const fields = q.form.fields.map((f) => `• ${f.label}${f.required ? ` (${say(t.lang, 'required')})` : ''}${f.options?.length ? `: ${f.options.join(' / ')}` : ''}`);
      this.pending.set(key, { kind: 'question', id: q.questionId, options: [] });
      await conn.sendText(t.target, say(t.lang, 'form', { question: q.question, fields: fields.join('\n') }));
      return;
    }
    const options = q.options.slice(0, 20);
    this.pending.set(key, { kind: 'question', id: q.questionId, options });
    await conn.sendText(t.target, options.length
      ? say(t.lang, 'question', { question: q.question, options: options.map((o, i) => `${i + 1}. ${o}`).join('\n') })
      : say(t.lang, 'questionOpen', { question: q.question }));
  }

  private async permission(p: PermissionAsked): Promise<void> {
    const t = this.turnIn(p.threadId);
    const conn = t && this.conn(t);
    if (!t || !conn) return;
    this.runners.get(t.channelId)?.stopTyping(t.conversation);
    const allow = p.options.find((o) => o.kind === 'allow_once')?.optionId ?? p.options.find((o) => o.kind.startsWith('allow'))?.optionId;
    const deny = p.options.find((o) => o.kind === 'reject_once')?.optionId ?? p.options.find((o) => o.kind.startsWith('reject'))?.optionId;
    this.pending.set(`${t.channelId}:${t.conversation}`, { kind: 'permission', id: p.id, title: p.title, ...(allow ? { allow } : {}), ...(deny ? { deny } : {}) });
    await conn.sendText(t.target, say(t.lang, 'permission', { title: p.title }));
  }

  private async permissionResolved(id: string): Promise<void> {
    const here = this.answeredHere.delete(id);
    for (const [key, p] of this.pending) {
      if (p.kind !== 'permission' || p.id !== id) continue;
      this.pending.delete(key);
      if (here) continue;
      const t = [...this.turns.values()].find((x) => `${x.channelId}:${x.conversation}` === key);
      const conn = t && this.conn(t);
      if (t && conn) await conn.sendText(t.target, say(t.lang, 'answeredElsewhere', { title: p.title }));
    }
  }
}

interface QuestionAsked {
  threadId: string; questionId: string; question: string; options: string[];
  form?: { kind: string; fields?: { label: string; required?: boolean; options?: string[] }[] };
}
interface PermissionAsked { id: string; threadId: string; title: string; options: { optionId: string; kind: string }[] }

/** The host as AppuBot's core takes it (`CoreDeps.chatChannels`). */
export function createChatChannels(core: ChannelsCore, o: ChatChannelsOptions = {}): ChatChannelsService {
  return new ChatChannelsService(core, o);
}

export { ChannelError, BACKOFF_MS };

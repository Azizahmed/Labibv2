/**
 * Channels: Telegram bots (grammY long polling) → threads (one per chat), replies on completion. There can be several,
 * each its own token and @handle wired to one AppuBot bot (`TelegramRunner` per channel). A Telegram bot wears its
 * AppuBot bot's face: its name, its job as the description and its avatar as the profile photo, pushed when Telegram
 * connects and whenever that bot changes (only what changed since the last push, `StoredChannel.profile`).
 * A Telegram message goes to its bot's current chat (`threads.chatFor`), like a message from the app, and only the
 * turns Telegram started answer there (`telegramTurns`): what is asked from the app stays in the app.
 * A voice note is heard on this computer (`VoiceService.transcribe`): the bot gets its words and the message keeps
 * the recording (`chat.send` `voice`); its reply then goes back as a voice note too, with the text under it
 * (`settings.voice.telegramVoiceReplies`, /voice). A bot may also send a voice note itself mid-turn (`send_voice`,
 * `voiceSent`), whatever the user wrote with; then its reply isn't read aloud again.
 */
import type { Context as HonoContext } from 'hono';
import { ChannelSchema, newId, type Channel, type FileAttachment, type MethodParams, type MethodResult, type QuestionForm } from '@appubot/protocol';
import { TELEGRAM_FORM_FIELDS } from '@appubot/chat-core';
import type { AgentContext } from '../auth';
import type { CoreCtx } from '../context';
import type { StoredChannel } from '../store';
import { errMsg, RpcError } from '../util';
import type { TurnRoute } from './places'; // LABIB
import { TelegramRunner } from './telegramRunner';
import { FIRST_TELEGRAM, START_RETRY_DELAYS_MS, type TelegramTurn, telegramAgent, telegramErrorText } from './telegramShared';
export { FIRST_TELEGRAM, TOKEN_ELSEWHERE, START_RETRY_DELAYS_MS, telegramErrorText, isTransientTelegramError, telegramAbout, photoKey } from './telegramShared';
export { TelegramRunner, speakable, mediaOf, describe, sendKind } from './telegramRunner';

export class ChannelsService {
  private runners = new Map<string, TelegramRunner>();
  /** agent message id → the Telegram chat that asked for it */
  private telegramTurns = new Map<string, TelegramTurn>();
  /** who hears of a webhook delivery on the cloud (CloudPresence: what woke the computer) */
  private webhookListeners = new Set<(channelId: string) => void>();

  constructor(private ctx: CoreCtx) {
    // the cloud computer's payment was sorted (or it is back after a stop): its Telegram bots listen again. On hold or
    // after its plan ended it may be up for a copy: it takes no messages, they wait for whoever answers next
    if (ctx.deps.cloud) ctx.s.system.onCloudState((info, prev) => {
      if (!prev || (info.state === 'ok') === (prev.state === 'ok')) return;
      const go = info.state !== 'ok' ? (this.started ? this.stop(false) : Promise.resolve()) : this.wanted && !this.started ? this.start() : this.resumeWebhooks();
      void go.catch((e) => this.ctx.log.warn(`channels: following the state ${info.state} failed`, errMsg(e)));
    });
    ctx.s.chat.onTurnCompleted((e) => {
      const t = this.telegramTurns.get(e.message.id);
      if (!t) return;
      this.telegramTurns.delete(e.message.id);
      void this.runners.get(t.runnerId)?.onCompleted(t, e).catch((err) => this.ctx.log.warn('telegram reply failed', errMsg(err)));
    });
    ctx.bus.on((ev) => {
      if (ev.event === 'question.asked') {
        const q = ev.payload as { threadId: string; questionId: string; question: string; options: string[]; form?: QuestionForm };
        const t = this.askingIn(q.threadId);
        if (t) void this.runners.get(t.runnerId)?.forwardQuestion(t.chatId, q);
      }
      if (ev.event === 'permission.requested') {
        const p = ev.payload as { id: string; threadId: string; title: string; options: { optionId: string; kind: string; name: string }[] };
        const t = this.askingIn(p.threadId);
        if (t) void this.runners.get(t.runnerId)?.forwardPermission(t.chatId, p);
      }
      if (ev.event === 'permission.resolved') {
        const id = (ev.payload as { id: string }).id;
        for (const r of this.runners.values()) r.permissionResolved(id);
      }
      if (ev.event === 'bot.updated' || ev.event === 'bot.deleted') {
        const id = (ev.payload as { id?: string }).id;
        for (const r of this.runners.values()) r.botChanged(id);
      }
    });
  }

  all(): StoredChannel[] { return this.ctx.store.channels.get(); }

  stored(id: string): StoredChannel | undefined { return this.all().find((c) => c.id === id); }

  save(id: string, patch: Partial<StoredChannel>, emit = true): StoredChannel {
    const prev = this.stored(id);
    if (!prev) throw new RpcError('not_found', 'No such Telegram bot');
    const next: StoredChannel = { ...prev, ...patch, id };
    this.ctx.store.channels.update((l) => l.map((c) => (c.id === id ? next : c)));
    if (emit) this.ctx.bus.emit('channel.updated', ChannelSchema.parse(next));
    return next;
  }

  list(): Channel[] { return this.all().map((c) => ChannelSchema.parse(c)); }

  private runner(id: string): TelegramRunner {
    let r = this.runners.get(id);
    if (!r) { r = new TelegramRunner(this.ctx, this, id); this.runners.set(id, r); }
    return r;
  }

  /** A message the bot sent on its own mid-turn (`send_message`): a turn Telegram started gets it there at once. */
  said(agentMessageId: string, text: string): void {
    this.ctx.s.messengers.said(agentMessageId, text);
    this.ctx.s.chatChannels?.said(agentMessageId, text); // LABIB: a turn Slack, Discord, WhatsApp or Teams started gets it too
    const t = this.telegramTurns.get(agentMessageId);
    const runner = t && this.runners.get(t.runnerId);
    // LABIB: into a Telegram group it waits the countdown with Undo first (`goesOut`)
    if (t && runner) void runner.goesOut(t, 'message', () => runner.sendText(t.chatId, text)).catch((e) => this.ctx.log.warn('telegram message failed', errMsg(e)));
  }

  /** A file the bot sent mid-turn (`send_file`): a turn Telegram started gets it there at once. */
  fileSent(agentMessageId: string, file: FileAttachment): void {
    this.ctx.s.messengers.fileSent(agentMessageId, file);
    this.ctx.s.chatChannels?.fileSent(agentMessageId, file); // LABIB: likewise for Labib's other chat channels
    const t = this.telegramTurns.get(agentMessageId);
    if (!t) return;
    (t.sentFiles ??= new Set()).add(file.id);
    const runner = this.runners.get(t.runnerId);
    // LABIB: into a Telegram group it waits the countdown with Undo first (`goesOut`)
    void runner?.goesOut(t, 'file', () => runner.sendFile(t.chatId, file)).catch((e) => this.ctx.log.warn('telegram file failed', errMsg(e)));
  }

  /**
   * A voice message the bot sent mid-turn (`send_voice`, a `voice` part of `kind: 'reply'`): a turn Telegram started
   * gets it there at once as a voice note, `caption` under it, and no reading of its own reply at the end.
   */
  voiceSent(agentMessageId: string, file: FileAttachment, caption?: string): void {
    this.ctx.s.messengers.fileSent(agentMessageId, caption ? { ...file, caption } : file);
    this.ctx.s.chatChannels?.fileSent(agentMessageId, caption ? { ...file, caption } : file); // LABIB: there, the recording as a file
    const t = this.telegramTurns.get(agentMessageId);
    if (!t) return;
    t.spoken = true;
    (t.sentFiles ??= new Set()).add(file.id);
    const runner = this.runners.get(t.runnerId);
    if (!runner) return;
    t.sending = (t.sending ?? Promise.resolve())
      // LABIB: into a Telegram group it waits the countdown with Undo first (`goesOut`)
      .then(() => runner.goesOut(t, 'voice', () => runner.sendFile(t.chatId, caption ? { ...file, caption } : file)))
      .catch((e) => this.ctx.log.warn('telegram voice message failed', errMsg(e)));
  }

  /** a turn sent from Telegram: its reply goes back there */
  trackTurn(agentMessageId: string, t: TelegramTurn): void { this.telegramTurns.set(agentMessageId, t); }

  /** LABIB: where a turn's reply goes back to, on Telegram or another service, as it is kept over a restart (places.ts). */
  routeOf(replyId: string): TurnRoute | undefined {
    const t = this.telegramTurns.get(replyId);
    if (t) { const { sentFiles: _f, sending: _s, ...turn } = t; return { service: 'telegram', turn }; }
    const m = this.ctx.s.messengers?.routeOf(replyId);
    if (m) return { service: 'messenger', turn: m };
    const c = this.ctx.s.chatChannels?.routeOf?.(replyId);
    return c ? { service: 'chat', turn: c } : undefined;
  }

  /** LABIB: that reply (after a restart, or another reply in its place) goes back there. */
  reroute(replyId: string, route: TurnRoute): void {
    if (route.service === 'telegram') this.trackTurn(replyId, route.turn as unknown as TelegramTurn);
    else if (route.service === 'messenger') this.ctx.s.messengers.reroute(replyId, route.turn);
    else this.ctx.s.chatChannels?.reroute?.(replyId, route.turn);
  }

  /** the Telegram chat waiting on a turn in this thread (the latest one, if several) */
  private askingIn(threadId: string): TelegramTurn | undefined {
    let found: TelegramTurn | undefined;
    for (const t of this.telegramTurns.values()) if (t.threadId === threadId) found = t;
    return found;
  }

  /** The bot this channel answers as: its own pick, else the first bot. */
  botIdOf(c: StoredChannel): string | undefined {
    return c.botId && this.ctx.s.bots.get(c.botId) ? c.botId : this.ctx.s.bots.list()[0]?.id;
  }

  /* ----------------------------------------- LABIB: one synced Labib, several copies (docs/SYNC-PLAN.md, Phase 4) */

  /** there is another copy of this Labib its channels are shared with */
  get shared(): boolean { return !!this.ctx.s.runner && !this.ctx.s.runner.alone; }

  /**
   * Whether this copy listens on a channel now. Two copies never both do: Telegram, and what holds a socket open, go
   * where the routines run (sync/runner.ts); what is delivered to a public address (WhatsApp Business, Teams) stays
   * with the cloud computer, the one that has an address. `botId`: the agent it answers as, which may not be here yet
   * (nobody else answers in its place).
   */
  mayListen(how: 'telegram' | 'socket' | 'webhook', botId?: string): boolean {
    if (this.paused()) return false;
    const r = this.ctx.s.runner;
    if (!r || r.alone) return true;
    if (botId && !this.ctx.s.bots.get(botId)) return false;
    // LABIB: with a home, a webhook too is answered only where Labib works (not in the cloud after a plan's end either)
    if (how === 'webhook') return !!this.ctx.deps.cloud && (!r.home || r.mine);
    // Telegram itself lets one listen at a time; two sockets would both be told every message
    return r.mine && (how === 'telegram' || !r.unsure);
  }

  /** this computer took over from its cloud computer: that one's public address, whose webhooks it may take off */
  ownCloudUrl(): string | null {
    const r = this.ctx.s.runner;
    if (this.ctx.deps.cloud || !r || r.alone || !r.mine || r.unsure) return null;
    return this.ctx.s.cloudAccount?.connection()?.publicUrl ?? null;
  }

  /** channels the cloud computer has to take over once this computer is gone */
  toHandOver(): boolean {
    return this.all().some((c) => c.enabled && c.token) || this.ctx.s.messengers.toHandOver() || !!this.ctx.s.chatChannels?.toHandOver?.();
  }

  private started = false;
  /** the core has started its channels, whether they may listen yet or not */
  private wanted = false;
  private held = false;
  private following: Promise<void> = Promise.resolve();
  private offRunner: (() => void) | null = null;

  /** The lease moved, or a channel changed on the other copy: what may listen here does, and the rest doesn't. */
  follow(): Promise<void> {
    this.following = this.following.then(() => this.doFollow()).catch((e) => this.ctx.log.warn('channels: following the other copy failed', errMsg(e)));
    return this.following;
  }

  private async doFollow(): Promise<void> {
    if (!this.started || this.paused()) return;
    const mine = !!this.ctx.s.runner?.mine;
    // what the other copy connected or renewed last, before anything here signs in with it
    if (mine && !this.held && this.shared) await this.ctx.s.shelf?.pull(5_000);
    this.held = mine;
    if (!this.started) return;
    for (const [id, r] of [...this.runners]) if (!this.stored(id)) { await r.stop(); this.runners.delete(id); }
    await Promise.all([
      ...this.all().map(async (c) => {
        const r = this.runner(c.id);
        if (!c.enabled || !c.token) await r.stop();
        else if (!this.mayListen('telegram', c.botId)) await r.rest();
        else if (!r.current) await r.start(true);
        else if (this.ctx.deps.cloud) await r.recheckWebhook().catch((e) => this.ctx.log.warn(`telegram ${c.id}: checking the webhook failed`, telegramErrorText(e)));
      }),
      this.ctx.s.messengers.follow(),
      this.ctx.s.chatChannels?.follow?.(),
    ]);
  }

  private offHome: (() => void) | null = null;
  private homing: Promise<void> = Promise.resolve();

  /** LABIB: nothing is taken in here while Labib works elsewhere (sync/home.ts), and all of it again after, one at a time */
  homeMoved(): Promise<void> {
    this.homing = this.homing.then(async () => {
      if (!this.wanted) return;
      if (this.ctx.s.home?.quiet) { if (this.started) await this.stop(false); }
      else if (!this.started) await this.start();
    }).catch((e) => this.ctx.log.warn('channels: following where Labib works failed', errMsg(e)));
    return this.homing;
  }

  private followHome(): void {
    this.offHome ??= this.ctx.s.home?.onChange(() => { void this.homeMoved(); }) ?? null;
  }

  /** The lease is followed from now: as the channels start, or when sync begins after that (sync/switch.ts). */
  followRunner(): void {
    this.followHome(); // LABIB
    this.offRunner ??= this.ctx.s.runner?.onChange(() => { void this.follow(); }) ?? null;
  }

  /** As Labib quits on this computer: nothing more is taken in here, so the cloud computer gets it. */
  async handOver(): Promise<void> {
    if (!this.started || !this.shared) return;
    this.started = false;
    await Promise.all([...[...this.runners.values()].map((r) => r.rest()), this.ctx.s.messengers.rest(), this.ctx.s.chatChannels?.rest?.()]);
  }

  add(p: MethodParams<'channels.add'>): Channel {
    if (p.botId) this.ctx.s.bots.require(p.botId);
    const taken = new Set(this.all().map((c) => c.botId).filter(Boolean));
    const botId = p.botId ?? this.ctx.s.bots.list().find((b) => !taken.has(b.id))?.id ?? this.ctx.s.bots.list()[0]?.id;
    const id = this.all().some((c) => c.id === FIRST_TELEGRAM) ? newId('tg') : FIRST_TELEGRAM;
    const c: StoredChannel = { id, enabled: false, status: 'stopped', allowedUsers: [], ...(botId ? { botId } : {}) };
    this.ctx.store.channels.update((l) => [...l, c]);
    const out = ChannelSchema.parse(c);
    this.ctx.bus.emit('channel.updated', out);
    return out;
  }

  async remove(id: string): Promise<{ ok: true }> {
    if (!this.stored(id)) throw new RpcError('not_found', 'No such Telegram bot');
    await this.runners.get(id)?.stop(false);
    this.runners.delete(id);
    this.ctx.store.channels.update((l) => l.filter((c) => c.id !== id));
    this.ctx.bus.emit('channel.removed', { id });
    return { ok: true };
  }

  async configure(p: MethodParams<'channels.configure'>): Promise<Channel> {
    // the settings page from before there could be several: the first channel, made on first use
    if (!this.stored(p.id) && p.id === FIRST_TELEGRAM) this.add({});
    if (!this.stored(p.id)) throw new RpcError('not_found', 'No such Telegram bot');
    if (p.botId) this.ctx.s.bots.require(p.botId);
    const patch: Partial<StoredChannel> = {};
    if (p.token !== undefined) {
      const token = p.token.trim() || undefined;
      // two channels polling one token would steal each other's messages
      if (token && this.all().some((c) => c.id !== p.id && c.token === token)) throw new RpcError('invalid_params', 'Another bot already uses this Telegram token');
      patch.token = token;
    }
    if (p.botId !== undefined) patch.botId = p.botId;
    if (p.enabled !== undefined) patch.enabled = p.enabled;
    if (p.allowedUsers !== undefined) patch.allowedUsers = p.allowedUsers;
    const c = this.save(p.id, patch);
    const r = this.runner(p.id);
    if (c.enabled && c.token) await r.start();
    else await r.stop();
    return ChannelSchema.parse(this.stored(p.id));
  }

  /** Deliver a text message or reaction via a running Telegram channel (for workflow outputs). */
  async deliver(id: string, chatId: string, o: { text?: string; replyTo?: string; emoji?: string }): Promise<'ok' | 'off' | 'down'> {
    const c = this.stored(id);
    if (!c?.enabled) return 'off';
    const r = this.runners.get(id);
    if (this.shared && !this.mayListen('telegram', c.botId)) { if (!this.runner(id).forSending()) return 'down'; return this.sendVia(this.runner(id), chatId, o); } // LABIB
    if (!r || c.status !== 'running') return 'down';
    return this.sendVia(r, chatId, o);
  }

  private async sendVia(r: TelegramRunner, chatId: string, o: { text?: string; replyTo?: string; emoji?: string }): Promise<'ok'> {
    const replyTo = o.replyTo && /^\d+$/.test(o.replyTo) ? Number(o.replyTo) : undefined;
    if (o.emoji) {
      if (!replyTo) throw new Error('Reaction requires a message to reply to.');
      const reactFn = (r as { react?: (chat: string, msgId: number, emoji: string) => Promise<void> }).react;
      if (reactFn) await reactFn.call(r, chatId, replyTo, o.emoji);
    } else {
      const sendFn = (r as { sendText?: (chat: string, text: string, replyTo?: number) => Promise<void> }).sendText;
      if (sendFn) await sendFn.call(r, chatId, o.text ?? '', replyTo);
    }
    return 'ok';
  }

  /**
   * A bot asks the user to connect a Telegram bot to it, on a card in its chat (`telegram_request`): the token is typed
   * in on the computer (the window, or an owner device; never a phone that may not, never the chat) into the bot's own
   * channel (made here when it has none), which starts at once; a token Telegram refuses keeps the card open with the
   * reason. The bot gets the channel (its @handle and pairing code) to tell the user how to reach it.
   */
  async request(a: AgentContext, p: MethodParams<'agent.telegram.request'>): Promise<MethodResult<'agent.telegram.request'>> {
    const bot = this.ctx.s.bots.require(a.botId);
    const own = () => this.all().find((c) => c.botId === bot.id);
    const running = own();
    if (running?.token && running.enabled && running.status === 'running') return { channel: ChannelSchema.parse(running), already: true };
    const form: QuestionForm = { kind: 'telegram', fields: TELEGRAM_FORM_FIELDS, telegram: { botName: bot.name, ...(p.reason?.trim() ? { reason: p.reason.trim() } : {}) } };
    let made: Channel | undefined;
    const o = await this.ctx.s.agentBridge.open(a, { question: `${bot.name} wants a Telegram bot of its own`, options: [], form }, p.timeoutSec ?? 900, async (sub) => {
      const token = typeof sub.values.token === 'string' ? sub.values.token.trim() : '';
      if (!token) throw new RpcError('invalid_params', 'Bot token: Required', { problems: { token: 'Required' } });
      if (sub.role !== 'owner') throw new RpcError('forbidden', 'The token is typed in on your computer: paste it on this card there.');
      if (!/^\d{6,}:[A-Za-z0-9_-]{30,}$/.test(token)) throw new RpcError('invalid_params', 'Bot token: not a Telegram bot token (123456789:AAH…)', { problems: { token: 'Not a bot token' } });
      const c = own() ?? this.add({ botId: bot.id });
      const next = await this.configure({ id: c.id, token, enabled: true, botId: bot.id });
      if (next.status === 'error') {
        // the token didn't take: forget it so the card can be tried again, and say why
        await this.configure({ id: c.id, token: '', enabled: false });
        throw new RpcError('invalid_params', `Telegram didn't take this token: ${next.error ?? 'unknown error'}`, { problems: { token: 'Telegram refused it' } });
      }
      made = next;
      return { answer: `Connected${next.botUsername ? ` @${next.botUsername}` : ''}`, values: { connected: 'yes' } };
    });
    if (!o) return { channel: null };
    if (o.declined) return { channel: null, declined: true };
    return { channel: made ?? null };
  }

  /** every enabled channel with a token (none while "Only in the cloud" holds: `paused`) */
  async start(): Promise<void> {
    this.wanted = true;
    // this computer's Telegram bots stop while only the cloud is used, and start again as they were when it isn't
    this.offCloudOnly ??= this.ctx.s.cloudAccount?.onCloudOnlyChange((on) => {
      void (on ? this.stop() : this.start()).catch((e) => this.ctx.log.warn('telegram: following "only in the cloud" failed', errMsg(e)));
    }) ?? null;
    this.followHome(); // LABIB
    if (this.paused()) return;
    this.started = true; // LABIB
    this.held = !!this.ctx.s.runner?.mine;
    this.followRunner();
    // LABIB: Labib's other chat channels start and stop with Telegram's (and pause with them while only the cloud is used)
    const labib = this.ctx.s.chatChannels?.start().catch((e) => this.ctx.log.warn('chat channels start failed', errMsg(e)));
    await Promise.all([
      ...this.all().filter((c) => c.enabled && c.token).map((c) => this.runner(c.id).start()),
      this.ctx.s.messengers.start().catch((e) => this.ctx.log.warn('messengers start failed', errMsg(e))),
    ]);
    await labib; // LABIB
  }

  private offCloudOnly: (() => void) | null = null;

  /**
   * "Only in the cloud" holds on this computer (settings.cloudOnly), or this is a cloud computer on hold or whose plan
   * ended: its Telegram bots don't listen; nothing about them is changed
   */
  paused(): boolean { return !this.ctx.s.system.cloudWorking() || !!this.ctx.s.home?.quiet /* LABIB */ || !!this.ctx.s.cloudAccount?.cloudOnly(); }

  async stop(markStopped = true): Promise<void> {
    this.started = false; // LABIB
    await Promise.all([
      ...[...this.runners.values()].map((r) => r.stop(markStopped)),
      this.ctx.s.messengers.stop(markStopped),
    ]);
    // LABIB: Labib's other chat channels start and stop with Telegram, and get what the bot sends mid-turn
    await this.ctx.s.chatChannels?.stop(markStopped).catch((e) => this.ctx.log.warn('chat channels stop failed', errMsg(e))); // LABIB
  }

  /** push the linked bot's face to one Telegram bot (all of them without an id) */
  async syncProfile(id?: string): Promise<void> {
    for (const r of this.runners.values()) if (!id || r.id === id) await r.syncProfile();
  }

  /* ------------------------------------------------------- AppuBot Cloud */

  /**
   * A Telegram update for channel `id` (the gateway's `/telegram/:id` on an AppuBot Cloud computer): handed to that
   * bot's webhook handler, which checks Telegram's secret token. 404 for a channel that isn't listening (Telegram
   * retries, and the update waits with it).
   */
  async webhook(id: string, c: HonoContext): Promise<Response> {
    const r = this.runners.get(id);
    const res = r ? await r.handleWebhook(c) : null;
    if (!res) return c.json({ error: 'Not found' }, 404);
    if (res.status < 400) for (const l of this.webhookListeners) { try { l(id); } catch (e) { this.ctx.log.warn('webhook listener failed', errMsg(e)); } }
    return res;
  }

  onWebhook(fn: (channelId: string) => void): () => void {
    this.webhookListeners.add(fn);
    return () => this.webhookListeners.delete(fn);
  }

  /**
   * The computer is about to stop (`/control/prepare`): every webhook is removed, keeping Telegram's pending updates,
   * so they wait for the next start instead of hitting a computer that is down. The runners stay as they are.
   */
  async pauseWebhooks(): Promise<void> {
    await Promise.all([...this.runners.values()].map((r) => r.pauseWebhook().catch((e) => this.ctx.log.warn(`telegram ${r.id}: removing the webhook failed`, errMsg(e)))));
  }

  /** The webhooks are set again (the computer is back, it started): the updates Telegram kept arrive. */
  async resumeWebhooks(): Promise<void> {
    if (!(await this.stillMine())) return; // LABIB
    await Promise.all([...this.runners.values()].map((r) => r.resumeWebhook().catch((e) => this.ctx.log.warn(`telegram ${r.id}: setting the webhook failed`, errMsg(e)))));
  }

  /** After a restore from sleep (or a start): each webhook is checked against Telegram and set again where it differs. */
  async recheckWebhooks(): Promise<void> {
    if (!(await this.stillMine())) return; // LABIB
    await Promise.all([...this.runners.values()].map((r) => r.recheckWebhook().catch((e) => this.ctx.log.warn(`telegram ${r.id}: checking the webhook failed`, errMsg(e)))));
  }

  /**
   * LABIB: after a sleep the person's computer may have taken over: asked first, or a webhook set again here would take
   * its messages. Not known (the backend can't be asked): left alone, and looked at when it is (`follow`).
   */
  private async stillMine(): Promise<boolean> {
    const r = this.ctx.s.runner;
    if (!r) return true;
    await r.tick();
    return r.alone || (r.mine && !r.unsure);
  }

  /** the waits between a start that failed for a passing reason and the next try (tests shorten them) */
  retryDelays: number[] = START_RETRY_DELAYS_MS;

  /**
   * The computer is back (a sleep checkpoint restored on the cloud, a Mac's wake): the kept connections to Telegram
   * are dead, so they go; a bot that listens has its webhook checked (cloud); one that failed to start (the network
   * at the time, a passing Telegram error) is started again now rather than at its next scheduled try.
   */
  async afterWake(why: string): Promise<void> {
    telegramAgent.destroy();
    if (this.ctx.s.runner && !this.ctx.s.runner.alone) await this.ctx.s.runner.tick(); // LABIB: who listens may have changed meanwhile
    void this.ctx.s.messengers.afterWake().catch((e) => this.ctx.log.warn(`messengers: after ${why}`, errMsg(e)));
    // LABIB: Labib's other chat channels start and stop with Telegram, and get what the bot sends mid-turn
    void this.ctx.s.chatChannels?.afterWake(why).catch((e) => this.ctx.log.warn(`chat channels: after ${why}`, errMsg(e))); // LABIB
    await Promise.all(this.all().filter((c) => c.enabled && c.token).map(async (c) => {
      const r = this.runner(c.id);
      try {
        if (r.listening && this.shared && !this.mayListen('telegram', c.botId)) await r.rest(); // LABIB
        else if (r.listening) { if (this.ctx.deps.cloud && !this.ctx.s.runner?.unsure) await r.recheckWebhook(); }
        else await r.start(true);
      } catch (e) { this.ctx.log.warn(`telegram ${c.id}: after ${why}`, telegramErrorText(e)); }
    }));
  }

  /** The channels that listen now (the control API's status). */
  listening(): string[] {
    // LABIB: Labib's other chat channels listen too
    return [...[...this.runners.values()].filter((r) => r.listening).map((r) => r.id), ...(this.ctx.s.chatChannels?.listening() ?? [])];
  }
}

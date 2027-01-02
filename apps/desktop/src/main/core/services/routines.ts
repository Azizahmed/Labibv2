/**
 * Routines: cron-scheduled prompts (croner), each run sent to the bot's current chat (`via: 'routine'`), or a chat of
 * its own (`newThread`). A one-off (`once`) runs at its time and switches off. A schedule is read in the routine's
 * zone (`timeZone`), else the computer's. A run due while its model is at its usage limit waits for the reset or is
 * skipped (`onLimit`); one missed while the computer was off runs when it is back if asked to (`onMissed`).
 * On an AppuBot Cloud computer the schedule also drives the computer's sleep: `nextRunAt()` goes out in every heartbeat
 * so the backend starts it a few minutes before a run (`CloudPresence`), a run whose minute passed while the computer
 * was asleep or starting is caught up on start (croner only schedules forward), and while the backend says the
 * computer is paused (`SystemService.cloudState`: payment on hold) runs are skipped and listed in one notice when it is back.
 */
import { Cron } from 'croner';
import { RoutineSchema, newId, type Message, type MethodParams, type Routine, type RoutineRun, type Thread } from '@appubot/protocol';
import { skippedRoutinesText } from '@appubot/chat-core';
import type { CoreCtx } from '../context';
import type { StoredRoutineRun } from '../store';
import { RunReplies } from './runReplies';
import { errMsg, notFound, RpcError } from '../util';
import { t } from '../i18n';

/** how many runs are kept, newest first out */
export const ROUTINE_RUNS_KEPT = 2000;
/** a run whose reply can't be found is still starting this long, then counts as failed */
const RUN_START_MS = 10 * 60_000;

/** LABIB: how long `runsSoon` reads chats before it lets other work go first */
const READ_SLICE_MS = 8;

/** How a run went, from its reply (undefined: no reply found). */
export function runStatus(reply: { status: Message['status']; error?: unknown } | undefined, at: number, now = Date.now()): RoutineRun['status'] {
  if (!reply) return now - at < RUN_START_MS ? 'running' : 'failed';
  if (reply.status === 'streaming') return 'running';
  if (reply.status === 'cancelled') return 'cancelled';
  if (reply.status === 'error' || reply.error) return 'failed';
  return 'succeeded';
}

/** a run waiting for a usage limit whose reset isn't known tries again after this long */
const LIMIT_RETRY_MS = 15 * 60_000;

/** A run whose time passed this recently before the service started is run at once (a cold wake can miss its minute). */
export const CATCH_UP_MS = 10 * 60_000;

/** A zone the clock knows, or a refusal. */
export function validateZone(zone: string): void {
  try { new Intl.DateTimeFormat('en-US', { timeZone: zone }); } catch { throw new RpcError('invalid_params', t('main.routines.badZone', { zone })); }
}

/** The cron for one minute on one day (month and day), as a one-off's time reads in `zone`: older apps read it as yearly. */
export function cronAt(at: number, zone?: string): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })
    .formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  return `${Number(parts.minute)} ${Number(parts.hour) % 24} ${Number(parts.day)} ${Number(parts.month)} *`;
}

export function validateCron(expr: string, zone?: string): Date | null {
  try {
    const c = new Cron(expr.trim(), { paused: true, ...(zone ? { timezone: zone } : {}) });
    const next = c.nextRun();
    c.stop();
    return next;
  } catch (e) {
    throw new RpcError('invalid_params', `Invalid schedule "${expr}": ${errMsg(e)}`);
  }
}

/** When a routine's run was last due before `now`: a one-off's time once it passed, else its schedule's last minute. */
export function lastDueOf(r: Pick<Routine, 'schedule' | 'once' | 'timeZone'>, now: number): number | null {
  if (r.once != null) return r.once <= now ? r.once : null;
  return previousRunOf(r.schedule, new Date(now), r.timeZone)?.getTime() ?? null;
}

/** When `expr` last fired before `now` (null when it never did, or the pattern is bad). Pure, for the catch-up. */
export function previousRunOf(expr: string, now = new Date(), zone?: string): Date | null {
  try {
    const c = new Cron(expr.trim(), { paused: true, ...(zone ? { timezone: zone } : {}) });
    const prev = c.previousRuns(1, now)[0] ?? null;
    c.stop();
    return prev;
  } catch {
    return null;
  }
}

export class RoutinesService {
  private jobs = new Map<string, Cron>();
  private started = false;
  /** routines that didn't run while the computer was paused (cloud: payment on hold), by bot */
  private skipped = new Map<string, { id: string; name: string; at: number }[]>();
  private nextRunListeners = new Set<(at: number | undefined) => void>();
  /** runs waiting for a model's usage limit to reset, by routine */
  private waits = new Map<string, ReturnType<typeof setTimeout>>();
  private offCloud: (() => void) | null = null;

  /** LABIB: how the runs' replies ended, without loading their chats */
  private replies: RunReplies;
  private stopped = false;

  constructor(private ctx: CoreCtx) { this.replies = new RunReplies(ctx.store.threads, ctx.store.runReplies); }

  list(): Routine[] { return this.ctx.store.routines.get(); }
  private require(id: string): Routine {
    const r = this.list().find((x) => x.id === id);
    if (!r) throw notFound('Routine', id);
    return r;
  }

  /**
   * Schedules every routine. A run missed while the computer was off runs now when its routine asks for that
   * (`onMissed: 'once'`, a one-off's default), once however many were missed. `catchUp` (the default on an AppuBot
   * Cloud computer, which starts and stops with its work): one whose time passed within CATCH_UP_MS and hasn't run since
   * runs now too, since a computer asleep or starting at its minute missed croner's tick. Otherwise a laptop opened in
   * the morning doesn't replay last night's runs.
   */
  start(o: { catchUp?: boolean; now?: number } = {}): void {
    this.started = true;
    this.stopped = false;
    const catchUp = o.catchUp ?? !!this.ctx.deps.cloud;
    const now = o.now ?? Date.now();
    // LABIB: with synced copies, what was missed waits until it is known which of them runs (`takeOver`)
    const shared = !!this.ctx.s.runner;
    for (const r of this.list()) {
      this.schedule(r);
      if (!r.enabled || shared) continue;
      const prev = lastDueOf(r, now);
      if (prev === null || (r.lastRunAt ?? 0) >= prev) continue;
      // asked for: once, however long ago (a routine made after that time has nothing to catch up)
      const ask = (r.onMissed ?? (r.once != null ? 'once' : 'skip')) === 'once' && r.createdAt <= prev;
      if (!ask && (!catchUp || now - prev > CATCH_UP_MS)) continue;
      this.ctx.log.info(`routine ${r.name}: its ${new Date(prev).toISOString()} run was missed while this computer was down; running it now`);
      void this.run(r.id, { due: true }).catch((e) => this.ctx.log.error(`routine ${r.id} catch-up failed`, errMsg(e)));
    }
    this.announceNextRun();
    // the computer is back (the cloud): the skipped runs are listed, and the schedule goes on
    if (this.ctx.deps.cloud && !this.offCloud) {
      this.offCloud = this.ctx.s.system.onCloudState((info, prev) => { if (info.state === 'ok' && prev && prev.state !== 'ok') this.reportSkipped(); });
    }
  }

  /**
   * LABIB: this copy runs the routines from now (sync/runner.ts): one that came due after `fromAt` (before it, the copy
   * that ran them until now started them) and hasn't run since runs now, as its own rule for a missed run says. Null:
   * this is the only copy, and catches up as a start does.
   */
  takeOver(fromAt: number | null, now = Date.now()): void {
    const late: { r: Routine; prev: number }[] = [];
    for (const r of this.list()) {
      if (!r.enabled) continue;
      const prev = lastDueOf(r, now);
      if (prev === null || (r.lastRunAt ?? 0) >= prev || r.createdAt > prev || (fromAt !== null && prev <= fromAt)) continue;
      const ask = (r.onMissed ?? (r.once != null ? 'once' : 'skip')) === 'once';
      if (ask || ((fromAt !== null || !!this.ctx.deps.cloud) && now - prev <= CATCH_UP_MS)) late.push({ r, prev });
    }
    for (const { r, prev } of late.sort((a, b) => a.prev - b.prev)) {
      this.ctx.log.info(`routine ${r.name}: its ${new Date(prev).toISOString()} run hadn't started; running it now`);
      this.due(r.id, prev);
    }
  }

  /**
   * LABIB: these went to another copy of Labib for the first time at the moment given (sync/cloudLink.ts), so it can't
   * have run what came due before that, whatever it has told the lease was covered. A run nobody made (this computer
   * couldn't ask who runs) is made here now, as its own rule for a missed run says.
   */
  unheard(sent: ReadonlyMap<string, number>, now = Date.now()): void {
    if (this.ctx.s.cloudAccount?.cloudOnly()) return;
    const runs = this.ctx.store.routineRuns.get();
    for (const r of this.list()) {
      const at = sent.get(r.id);
      if (at === undefined || !r.enabled) continue;
      const prev = lastDueOf(r, now);
      // nothing due before it was last changed is owed, nor what ran or is noted as skipped
      if (prev === null || prev >= at || r.updatedAt > prev || (r.lastRunAt ?? 0) >= prev || runs.some((x) => x.routineId === r.id && x.at >= prev)) continue;
      if ((r.onMissed ?? (r.once != null ? 'once' : 'skip')) !== 'once' && now - prev > CATCH_UP_MS) continue;
      this.ctx.log.info(`routine ${r.name}: its ${new Date(prev).toISOString()} run was made nowhere; running it now`);
      void this.run(r.id, { due: true }).catch((e) => this.ctx.log.error(`routine ${r.id} catch-up failed`, errMsg(e)));
    }
  }

  private save(r: Routine, emit = true): Routine {
    this.ctx.store.routines.update((l) => (l.some((x) => x.id === r.id) ? l.map((x) => (x.id === r.id ? r : x)) : [...l, r]));
    if (emit) this.ctx.bus.emit('routine.updated', r);
    return r;
  }

  private schedule(r: Routine): Routine {
    this.jobs.get(r.id)?.stop();
    this.jobs.delete(r.id);
    let nextRunAt: number | undefined;
    if (r.enabled && this.started && (r.once == null || r.once > Date.now())) {
      try {
        const opts = { protect: true, catch: (e: unknown) => this.ctx.log.error(`routine ${r.name} failed`, errMsg(e)), ...(r.timeZone && r.once == null ? { timezone: r.timeZone } : {}) };
        const job = new Cron(r.once != null ? new Date(r.once) : r.schedule, opts, () => this.due(r.id));
        this.jobs.set(r.id, job);
        nextRunAt = job.nextRun()?.getTime();
      } catch (e) {
        this.ctx.log.warn(`routine ${r.name} has an invalid schedule`, errMsg(e));
      }
    }
    if (r.nextRunAt !== nextRunAt) {
      r = { ...r, nextRunAt };
      this.save(r, false);
    }
    return r;
  }

  /**
   * A routine's time came (croner): it runs, unless its model is at its usage limit (then it waits or is skipped).
   * "Only in the cloud" holds on this computer (`settings.cloudOnly`): this run is let go, and the routine stays as it
   * is. LABIB: with synced copies, only the one that holds the lease runs it (sync/runner.ts), asked for each run.
   */
  due(id: string, at?: number): void {
    // LABIB: Labib works elsewhere (sync/home.ts): the run is that one's
    if (this.ctx.s.home?.quiet) return;
    if (this.ctx.s.cloudAccount?.cloudOnly()) { this.ctx.log.info(`routine ${id} not run: only in the cloud`); return; }
    const run = () => { void this.run(id, { due: true }).catch((e) => this.ctx.log.error(`routine ${id} run failed`, errMsg(e))); };
    const runner = this.ctx.s.runner;
    if (!runner) { run(); return; }
    const r = this.list().find((x) => x.id === id);
    if (!r) return;
    // croner may fire a moment early: the minute it means
    const due = at ?? lastDueOf(r, Date.now() + 1_000) ?? Date.now();
    void runner.mayRun(due).then((ok) => {
      const still = this.list().find((x) => x.id === id);
      if (!still?.enabled || (still.lastRunAt ?? 0) >= due) return;
      if (ok) run();
      else this.ctx.log.info(`routine ${still.name} not started here: another copy of Labib runs it, or it can't be told yet`);
    });
  }

  /** A routine's fields made whole: a one-off's schedule is its minute as a cron, and a null `once` is gone. */
  private shape(r: Routine): Routine {
    if (r.timeZone) validateZone(r.timeZone);
    if (r.once == null) { const { once: _, ...rest } = r; return rest; }
    return { ...r, schedule: cronAt(r.once, r.timeZone) };
  }

  create(p: MethodParams<'routines.create'>): Routine {
    this.ctx.s.bots.require(p.botId);
    if (!p.prompt.trim()) throw new RpcError('invalid_params', t('main.routines.promptRequired'));
    const now = Date.now();
    if (p.once != null && p.once <= now) throw new RpcError('invalid_params', t('main.routines.oncePassed'));
    let r = this.shape(RoutineSchema.parse({ ...p, schedule: p.schedule.trim(), id: newId('rtn'), createdAt: now, updatedAt: now }));
    if (r.once == null) validateCron(r.schedule, r.timeZone);
    this.save(r, false);
    r = this.schedule(r);
    this.ctx.bus.emit('routine.updated', r);
    this.announceNextRun();
    return r;
  }

  update(id: string, patch: MethodParams<'routines.update'>['patch']): Routine {
    const prev = this.require(id);
    if (patch.botId) this.ctx.s.bots.require(patch.botId);
    if (patch.once != null && patch.once <= Date.now()) throw new RpcError('invalid_params', t('main.routines.oncePassed'));
    // an app that doesn't know one-offs picked a repeating schedule: the one-off is gone
    const repeat = prev.once != null && patch.once === undefined && patch.schedule !== undefined && patch.schedule.trim() !== prev.schedule;
    let r = this.shape(RoutineSchema.parse({ ...prev, ...patch, ...(repeat ? { once: null } : {}), id, createdAt: prev.createdAt, updatedAt: Date.now() }));
    if (r.once == null) validateCron(r.schedule, r.timeZone);
    this.clearWait(id);
    this.save(r, false);
    r = this.schedule(r);
    this.ctx.bus.emit('routine.updated', r);
    this.announceNextRun();
    return r;
  }

  /**
   * LABIB: a routine another copy of Labib changed (sync/announce.ts): scheduled again as it now stands, or stopped when
   * it is gone. Which copy runs the routines is the runner lease's question (docs/SYNC-PLAN.md, Phase 3).
   */
  resync(id: string): void {
    const r = this.list().find((x) => x.id === id);
    if (r) this.schedule(r);
    else { this.jobs.get(id)?.stop(); this.jobs.delete(id); this.clearWait(id); }
    this.announceNextRun();
  }

  delete(id: string): { ok: true } {
    this.require(id);
    this.jobs.get(id)?.stop();
    this.jobs.delete(id);
    this.clearWait(id);
    this.ctx.store.routines.update((l) => l.filter((x) => x.id !== id));
    this.ctx.bus.emit('routine.deleted', { id });
    this.announceNextRun();
    return { ok: true };
  }

  private clearWait(id: string): void {
    const w = this.waits.get(id);
    if (w) clearTimeout(w);
    this.waits.delete(id);
  }

  /** `due`: its time came (Run now never waits for a limit, nor is skipped for one). LABIB: `bot`: an agent runs it (`run_routine`), not the person */
  async run(id: string, o: { due?: boolean; bot?: boolean } = {}): Promise<Thread> {
    const r = this.require(id);
    // LABIB: Labib works elsewhere: a run that came due is that one's, and isn't noted here as skipped; Run now is refused
    if (this.ctx.s.home?.quiet) {
      if (o.due) return this.ctx.s.threads.chatFor(r.botId);
      this.ctx.s.home.check();
    }
    if (!o.due) this.ctx.s.system.checkTakesNew(); // LABIB
    // the cloud computer is paused (payment on hold): the run is skipped and listed once it is back
    if (!this.ctx.s.system.cloudWorking()) {
      const list = this.skipped.get(r.botId) ?? [];
      if (!list.some((s) => s.id === r.id)) list.push({ id: r.id, name: r.name, at: Date.now() });
      this.skipped.set(r.botId, list);
      this.ctx.log.info(`routine ${r.name} skipped: the computer is ${this.ctx.s.system.cloudState()}`);
      this.keepRun({ routineId: r.id, botId: r.botId, at: Date.now(), skipped: true, ...(o.due ? {} : { manual: true }) });
      this.finish(r, {}, o.due);
      return this.ctx.s.threads.chatFor(r.botId);
    }
    // LABIB: agents stopped, or their day's limit used up (labib/packages/outward `Brake`): this run is let go
    if (o.due && this.ctx.s.brake.why()) {
      this.ctx.log.info(`routine ${r.name} skipped: ${this.ctx.s.brake.why() === 'paused' ? 'agents are stopped' : 'the day’s limit is used up'}`);
      this.keepRun({ routineId: r.id, botId: r.botId, at: Date.now(), skipped: true });
      this.finish(r, {}, o.due);
      return this.ctx.s.threads.chatFor(r.botId);
    }
    // its model is at its usage limit and no backup can answer: it waits for the reset (a quarter of an hour when
    // the reset isn't known), or that run is skipped
    if (o.due) {
      const limited = this.ctx.s.chat.limitedUntil(this.ctx.s.threads.chatFor(r.botId).id);
      if (limited) {
        if (r.onLimit === 'skip') {
          this.ctx.log.info(`routine ${r.name} skipped: its model is at its usage limit`);
          this.keepRun({ routineId: r.id, botId: r.botId, at: Date.now(), skipped: true });
          this.finish(r, {}, o.due);
          return this.ctx.s.threads.chatFor(r.botId);
        }
        const now = Date.now();
        const at = Math.max(now + 60_000, (limited.until ?? now + LIMIT_RETRY_MS) + 60_000);
        this.clearWait(r.id);
        this.waits.set(r.id, setTimeout(() => { this.waits.delete(r.id); this.due(r.id); }, at - now));
        this.ctx.log.info(`routine ${r.name} waits for its model's usage limit to reset (${new Date(at).toISOString()})`);
        return this.ctx.s.threads.chatFor(r.botId);
      }
    }
    // routines report in the bot's chat (queued behind any turn already running there), or each run in a new one
    const thread = r.newThread
      ? this.ctx.s.threads.create({ botId: r.botId, title: r.name, source: 'routine', routineId: r.id })
      : this.ctx.s.threads.chatFor(r.botId);
    // "Just keep it in the chat": no notification when it's done (errors still notify)
    // (named on the message, so the chat shows it as one line under its name and folds its runs with nothing to say)
    const sent = this.ctx.s.chat.send({ threadId: thread.id, text: r.prompt, attachments: [], images: [] }, 'routine', { quiet: r.deliverTo === 'thread', routine: { id: r.id, name: r.name }, asked: !o.due && !o.bot /* LABIB */ });
    this.keepRun({ routineId: r.id, botId: r.botId, at: Date.now(), threadId: thread.id, messageId: sent.agentMessageId, ...(o.due ? {} : { manual: true }) });
    (this.ctx.s.analytics as { noteRoutineReply?: (id: string) => void } | undefined)?.noteRoutineReply?.(sent.agentMessageId);
    this.finish(r, { lastRunAt: Date.now(), lastThreadId: thread.id }, o.due);
    return this.ctx.s.threads.require(thread.id);
  }

  /** after a run (or a skipped one): its next time, and a one-off switches off once its own run is done (not after Run now) */
  private finish(r: Routine, ran: Partial<Routine>, due?: boolean): void {
    const done = r.once != null && (!!due || r.once <= Date.now());
    let next: Routine = { ...this.require(r.id), ...ran, updatedAt: Date.now() };
    if (done && next.enabled) {
      next = this.schedule({ ...next, enabled: false });
    }
    this.save({ ...next, nextRunAt: done ? undefined : this.jobs.get(r.id)?.nextRun()?.getTime() });
    this.announceNextRun();
  }

  private keepRun(run: StoredRoutineRun): void {
    this.ctx.store.routineRuns.update((l) => [...l, run].slice(-ROUTINE_RUNS_KEPT));
  }

  /** The runs that started in [from, to), oldest first, each with how it went (read from its reply). */
  runs(from: number, to: number): RoutineRun[] {
    const kept = this.keptIn(from, to);
    const replies = new Map([...this.replyIds(kept)].map(([threadId, ids]) => [threadId, this.replies.of(threadId, ids)]));
    const now = Date.now();
    return kept.map((x) => ({
      routineId: x.routineId, botId: x.botId, at: x.at, ...(x.threadId ? { threadId: x.threadId } : {}), ...(x.manual ? { manual: true } : {}),
      // LABIB: one that waits for a free place on the cloud computer hasn't failed: it is still to come
      status: x.skipped ? 'skipped' : x.messageId && this.ctx.s.chat.waitsForPlace(x.messageId) ? 'running' : runStatus((x.threadId && x.messageId && replies.get(x.threadId)?.[x.messageId]) || undefined, x.at, now),
    }));
  }

  /**
   * LABIB: `runs` for a window (`routines.runs`): the chats it has to look into are read a few milliseconds at a time,
   * so a month of them, the first time, doesn't hold up everything else this computer does.
   */
  async runsSoon(from: number, to: number): Promise<RoutineRun[]> {
    let slice = performance.now();
    for (const [threadId, ids] of this.replyIds(this.keptIn(from, to))) {
      // another window asking at the same time may have read it meanwhile
      if (this.replies.ready(threadId, ids)) continue;
      this.replies.of(threadId, ids);
      if (performance.now() - slice < READ_SLICE_MS) continue;
      await new Promise((r) => setImmediate(r));
      if (this.stopped) return [];
      slice = performance.now();
    }
    this.replies.prune(new Set(this.ctx.store.routineRuns.get().flatMap((x) => (x.threadId ? [x.threadId] : []))));
    return this.runs(from, to);
  }

  private keptIn(from: number, to: number): StoredRoutineRun[] {
    return this.ctx.store.routineRuns.get().filter((x) => x.at >= from && x.at < to);
  }

  /** LABIB: the chats of these runs, each with the replies of every run kept in it (so one reading serves any span) */
  private replyIds(runs: readonly StoredRoutineRun[]): Map<string, string[]> {
    const out = new Map<string, string[]>();
    for (const x of runs) if (x.threadId && x.messageId) out.set(x.threadId, []);
    for (const x of this.ctx.store.routineRuns.get()) if (x.threadId && x.messageId) out.get(x.threadId)?.push(x.messageId);
    return out;
  }

  /* ------------------------------------------------------- AppuBot Cloud */

  /** When the earliest enabled routine runs next (the heartbeat's `nextWakeAt`); undefined with none scheduled. */
  nextRunAt(): number | undefined {
    let min: number | undefined;
    for (const job of this.jobs.values()) {
      const at = job.nextRun()?.getTime();
      if (at !== undefined && (min === undefined || at < min)) min = at;
    }
    return min;
  }

  /** Called whenever the next run time may have changed (a routine made, changed, removed, run or caught up). */
  onNextRunChange(fn: (at: number | undefined) => void): () => void {
    this.nextRunListeners.add(fn);
    return () => this.nextRunListeners.delete(fn);
  }

  private announceNextRun(): void {
    if (!this.nextRunListeners.size) return;
    const at = this.nextRunAt();
    for (const l of this.nextRunListeners) {
      try { l(at); } catch (e) { this.ctx.log.warn('next-run listener failed', errMsg(e)); }
    }
  }

  /** The routines skipped while paused, by bot (what `reportSkipped` lists). */
  skippedRuns(): { botId: string; name: string; at: number }[] {
    return [...this.skipped].flatMap(([botId, l]) => l.map((s) => ({ botId, name: s.name, at: s.at })));
  }

  /**
   * The computer is working again (the payment went through): each bot with skipped runs gets one system message in its chat listing them, and the user one
   * notification; the list is cleared. Nothing when nothing was skipped.
   */
  reportSkipped(): void {
    if (!this.skipped.size) return;
    const all: string[] = [];
    for (const [botId, list] of this.skipped) {
      const names = list.map((s) => s.name);
      all.push(...names);
      try {
        const thread = this.ctx.s.threads.chatFor(botId);
        this.ctx.s.chat.appendPart(thread.id, { type: 'system', text: skippedRoutinesText(names), level: 'warning' });
      } catch (e) { this.ctx.log.warn(`listing ${botId}'s skipped routines failed`, errMsg(e)); }
    }
    this.skipped.clear();
    this.ctx.s.notifications.notify({ title: t('notify.routines.skippedTitle'), body: skippedRoutinesText(all), level: 'warning' });
  }

  stop(): void {
    for (const j of this.jobs.values()) j.stop();
    this.jobs.clear();
    for (const w of this.waits.values()) clearTimeout(w);
    this.waits.clear();
    this.started = false;
    this.stopped = true;
    this.offCloud?.();
    this.offCloud = null;
  }
}

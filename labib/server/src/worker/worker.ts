import type { JobRow } from '../db/tables';
import { enqueue } from '../context';
import type { Services } from '../services';
import { isRefusal } from '../errors';
import { MINUTE, errMessage } from '../util';

/**
 * The provisioning worker: a queue in Postgres (`jobs`), claimed with `FOR UPDATE SKIP LOCKED`, so any number of server
 * processes can run it. It
 *  - creates a computer when a plan is paid (`computer.create`, then bootstraps it through its control API),
 *  - pauses an idle one (`computer.pause`, queued by the minute sweep) and wakes one on demand or when a routine is due
 *    (`computer.wake`),
 *  - stops one whose payment is on hold or whose plan ended (`computer.stop`), opens it for a copy when its owner asks (`computer.open`,
 *    `computer.close`), reminds them before it goes (`computer.remind`) and deletes it 60 days later (`computer.delete`),
 *  - resizes after an upgrade, repairs, takes nightly copies, tells computers about removed devices and members,
 *  - renews subscriptions (`billing.renewals`) and watches CranL's credit (`provider.credit`),
 *  - moves computers between servers (`computer.move`, services/moves.ts) and deletes the copies left behind (`computer.move-clean`),
 *  - purges a team workspace its owner deleted, six months on, unless it was bought again (`team.purge`).
 * Periodic work is queued under a key per time slot, so however many processes tick, a slot runs once.
 */
/**
 * `giveUp` runs once a job has failed its last try, or at once when the provider refused it for good (`refused`: hostd's
 * `409 too_big`, which another try won't change).
 */
interface Policy { maxAttempts: number; backoffMs: (attempt: number) => number; giveUp?: (j: JobRow, s: Services, refused: boolean) => Promise<void> }

const expo = (base: number, cap: number) => (n: number) => Math.min(cap, base * 2 ** Math.max(0, n - 1));
const POLICIES: Record<string, Policy> = {
  'computer.create': { maxAttempts: 8, backoffMs: expo(20_000, 5 * MINUTE), giveUp: (j, s, refused) => s.computers.giveUpCreate(String(j.payload.computerId), j.lastError ?? '', refused) },
  'computer.wake': { maxAttempts: 5, backoffMs: expo(10_000, 2 * MINUTE), giveUp: (j, s) => s.computers.giveUpWake(String(j.payload.computerId)) },
  'computer.open': { maxAttempts: 4, backoffMs: expo(10_000, MINUTE), giveUp: (j, s) => s.computers.giveUpOpen(String(j.payload.computerId)) },
  'computer.resize': {
    maxAttempts: 5, backoffMs: expo(15_000, 5 * MINUTE),
    // the payload as stored now: a plan change made while this one was retrying added its payment to it
    giveUp: async (j, s, refused) => {
      const p = ((await s.ctx.repo.jobs.get(j.id))?.payload ?? j.payload) as { computerId: string; shape: { cpu: number; memory: number; disk: number }; orders?: string[] };
      await s.computers.giveUpResize(String(p.computerId), p.shape, refused, p.orders ?? []);
    },
  },
  'computer.revoke': { maxAttempts: 500, backoffMs: () => 10 * MINUTE },
  // where a move is lives in its own row, and it ends by itself: only a process that died or a database that was away counts as a try
  'computer.move': { maxAttempts: 10_000, backoffMs: () => 30_000 },
  'computer.move-clean': { maxAttempts: 7 * 24, backoffMs: () => 60 * MINUTE, giveUp: (j, s) => s.moves.giveUpClean(String(j.payload.moveId)) },
};
const DEFAULT_POLICY: Policy = { maxAttempts: 5, backoffMs: expo(15_000, 5 * MINUTE) };

export class Worker {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private waking = false;
  private wakeAgain = false;
  constructor(private s: Services) {}

  /** `waited`: this run only looked and found it too soon, so it isn't one of the job's tries */
  private async handle(j: JobRow): Promise<'done' | { retryAt: number; waited?: boolean }> {
    const p = j.payload as Record<string, unknown>;
    const cs = this.s.computers;
    // a computer that is down for its move: whatever else is due on it waits until that is over, one way or the other
    if (p.computerId && (await this.s.ctx.repo.computers.get(String(p.computerId)))?.moving) return { retryAt: this.s.ctx.clock() + MINUTE / 2, waited: true };
    switch (j.kind) {
      case 'computer.create': await cs.runCreate(String(p.computerId)); break;
      case 'computer.wake': await cs.runWake(String(p.computerId), String(p.reason ?? 'client'), p.fromStopped === true); break;
      case 'computer.pause': await cs.runPause(String(p.computerId)); break;
      case 'computer.stop': {
        const at = await cs.runStop(String(p.computerId), p.to === 'on-hold' ? 'on-hold' : 'export-only', j.createdAt);
        if (at !== null) return { retryAt: at, waited: true };
        break;
      }
      case 'computer.delete': {
        const until = await cs.runDelete(String(p.computerId));
        if (until !== null) return { retryAt: until };
        break;
      }
      case 'computer.open': await cs.runOpen(String(p.computerId)); break;
      case 'computer.close': await cs.runClose(String(p.computerId)); break;
      case 'computer.remind': await cs.runRemind(String(p.computerId)); break;
      case 'computer.resize': await cs.runResize(String(p.computerId), p.shape as { cpu: number; memory: number; disk: number }); break;
      case 'computer.repair': await cs.runRepair(String(p.computerId), String(p.repairId)); break;
      case 'computer.backup': await cs.runBackup(String(p.computerId)); break;
      case 'computer.revoke': {
        const r = await cs.runRevoke({ computerId: String(p.computerId), deviceId: p.deviceId as string | undefined, memberId: p.memberId as string | undefined, role: p.role as 'owner' | 'full' | undefined, suspend: p.suspend === true, person: p.person === true });
        if (r === 'later') return { retryAt: this.s.ctx.clock() + 10 * MINUTE };
        break;
      }
      case 'computer.move': {
        const at = await this.s.moves.run(String(p.moveId));
        if (at !== null) return { retryAt: at, waited: true };
        break;
      }
      case 'computer.move-clean': {
        const at = await this.s.moves.clean(String(p.moveId));
        if (at !== null) return { retryAt: at, waited: true };
        break;
      }
      case 'team.purge': await this.s.workspaces.runPurge(String(p.teamId)); break;
      case 'computers.sweep': await cs.sweep(); break;
      case 'billing.renewals': await this.s.billing.runRenewals(); break;
      case 'provider.credit': await this.checkCredit(); break;
      default: this.s.ctx.log(`worker: unknown job kind ${j.kind}`);
    }
    return 'done';
  }

  /**
   * The compute provider's prepaid credit: shout well before it runs out (PLAN.md, 5.5). The log line, and a
   * `credit_low` notice on the operators' own computers (`ALERT_ACCOUNTS`, at most once a day), which their apps show.
   */
  async checkCredit(): Promise<void> {
    const c = await this.s.ctx.compute.credit?.();
    if (!c) return;
    if ((c.hoursLeft !== null && c.hoursLeft < 72) || (c.balanceUsd !== null && c.balanceUsd < 10)) {
      this.s.ctx.log(`ALERT: ${this.s.ctx.compute.name} credit is low (balance ${c.balanceUsd ?? '?'} USD, about ${c.hoursLeft ?? '?'} hours left at the current rate). Top it up.`);
      await this.s.computers.operatorNotice('credit_low').catch((e) => this.s.ctx.log(`credit notice failed: ${errMessage(e)}`));
    }
  }

  private async runOne(j: JobRow): Promise<void> {
    const { ctx } = this.s;
    const policy = POLICIES[j.kind] ?? DEFAULT_POLICY;
    try {
      const r = await this.handle(j);
      if (r === 'done') await ctx.repo.jobs.update(j.id, { status: 'done', lockedUntil: null, lastError: null });
      else await ctx.repo.jobs.update(j.id, { status: 'queued', runAt: r.retryAt, lockedUntil: null, ...(r.waited ? { attempts: j.attempts - 1 } : {}) });
    } catch (e) {
      const msg = errMessage(e).slice(0, 500);
      const refused = isRefusal(e);
      ctx.log(refused ? `worker: ${j.kind} (${j.id}) refused for good, not retried: ${msg}` : `worker: ${j.kind} (${j.id}) attempt ${j.attempts} failed: ${msg}`);
      if (refused || j.attempts >= policy.maxAttempts) {
        await ctx.repo.jobs.update(j.id, { status: 'failed', lastError: msg, lockedUntil: null });
        await policy.giveUp?.({ ...j, lastError: msg }, this.s, refused).catch((x) => ctx.log(`worker: giving up on ${j.kind} failed: ${errMessage(x)}`));
      } else {
        await ctx.repo.jobs.update(j.id, { status: 'queued', runAt: ctx.clock() + policy.backoffMs(j.attempts), lastError: msg, lockedUntil: null });
      }
    }
  }

  /** run every job that is due, one after another; returns how many ran */
  async runDue(max = 100): Promise<number> {
    const { ctx } = this.s;
    let n = 0;
    while (n < max) {
      const j = await ctx.repo.claimJob(ctx.clock(), 10 * MINUTE);
      if (!j) break;
      n += 1;
      await this.runOne(j);
    }
    return n;
  }

  /**
   * Dedicated fast lane for `computer.wake` jobs: runs immediately when nudged and never waits behind a slow backup,
   * create or repair job running in `runDue`.
   */
  async runWakes(max = 20): Promise<number> {
    const { ctx } = this.s;
    let n = 0;
    while (n < max) {
      const j = await ctx.repo.claimJob(ctx.clock(), 10 * MINUTE, 'computer.wake');
      if (!j) break;
      n += 1;
      await this.runOne(j);
    }
    return n;
  }

  private drainWakes(): void {
    if (this.waking) { this.wakeAgain = true; return; }
    this.waking = true;
    void (async () => {
      try {
        do {
          this.wakeAgain = false;
          await this.runWakes();
        } while (this.wakeAgain && this.timer);
      } catch (e) {
        this.s.ctx.log(`worker wake drain failed: ${errMessage(e)}`);
      } finally {
        this.waking = false;
      }
    })();
  }

  /** Run newly queued work right away while the worker loop is started (wakes use their own non-blocking fast lane). */
  nudge(kind?: string): void {
    if (!this.timer) return;
    if (kind === 'computer.wake') { this.drainWakes(); return; }
    if (this.running) return;
    this.running = true;
    void this.runDue().catch((e) => this.s.ctx.log(`worker nudge failed: ${errMessage(e)}`)).finally(() => { this.running = false; });
  }

  /** queue the periodic work for this time slot (a key per slot: once, whoever ticks) */
  async schedule(): Promise<void> {
    const now = this.s.ctx.clock();
    await enqueue(this.s.ctx, 'computers.sweep', {}, { key: `sweep:${Math.floor(now / MINUTE)}`, replaceDone: false });
    await enqueue(this.s.ctx, 'billing.renewals', {}, { key: `renewals:${Math.floor(now / (10 * MINUTE))}`, replaceDone: false });
    await enqueue(this.s.ctx, 'provider.credit', {}, { key: `credit:${Math.floor(now / (60 * MINUTE))}`, replaceDone: false });
  }

  /** every `tickMs`: queue the slot's periodic jobs and run what is due */
  start(tickMs = 5_000): void {
    if (this.timer) return;
    const tick = async (): Promise<void> => {
      if (this.running) return;
      this.running = true;
      try { await this.s.runner.sweep(); await this.schedule(); await this.runDue(); } catch (e) { this.s.ctx.log(`worker tick failed: ${errMessage(e)}`); } finally { this.running = false; }
    };
    this.timer = setInterval(() => void tick(), tickMs);
    this.timer.unref?.();
    void tick();
  }
  stop(): void { if (this.timer) clearInterval(this.timer); this.timer = null; }
}

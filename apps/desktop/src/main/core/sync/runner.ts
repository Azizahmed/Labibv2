/**
 * LABIB: whether this copy of the person's one Labib runs its routines and goals (docs/SYNC-PLAN.md, Phase 3). The
 * backend decides (labib/server services/runner.ts); this asks it: every 20 s, and again right before each run starts
 * (`mayRun`), so two copies never start the same one however their clocks or connections are.
 *
 * What a person does themselves is never held back: a message they send, a routine's Run now, and a goal they start all
 * run on the copy they are using, and so does a workflow run they start or an approval they answer; a workflow's schedule
 * is gated as routines are, and a run that waits goes on where the lease is by then (services/workflows.ts). The chat
 * channels (Telegram…) are answered where the lease is (services/channels.ts `mayListen`), told of every change by
 * `onChange`; the calendar My tasks are copied to is written there too.
 *
 * A person's own computer takes the lease as Labib starts, after fetching what the cloud computer did meanwhile, gives
 * it back as Labib quits, and takes it again whenever it finds the cloud computer has it (a sleep, a network gone).
 * With the backend out of reach nothing scheduled starts here: another copy may hold the lease. What came due meanwhile
 * runs once it answers.
 *
 * While the home moves (sync/home.ts) a computer holds its runs (`hold`): nothing starts, and the lease keeps covering
 * only what was due before, so the copy that becomes the home runs what came due after it, or this one does (`release`).
 */
import { RUNNER_TTL_MS, type CloudHome, type CloudRunner, type CloudRunnerRequest } from '@appubot/protocol';
import { errMsg, type Logger } from '../util';

export const RUNNER_TICK_MS = 20_000;
/** the cloud computer's changes couldn't be fetched for this long: the lease is taken without them */
const PULL_GIVE_UP_MS = 5 * 60_000;

export interface RunnerOptions {
  /** the person's own computer (takes the lease), or the cloud computer (has it whenever no computer does) */
  kind: 'computer' | 'cloud';
  /** asks the backend; null: there is nothing to share it with (not signed in, no paired cloud computer) */
  ask: (req: CloudRunnerRequest) => Promise<CloudRunner | null>;
  /** a computer: fetch what the cloud computer changed, before taking over; whether it worked */
  pull?: () => Promise<boolean>;
  /** what there is to run, for the cloud computer to be woken for once this one is gone */
  work: () => { nextDueAt: number | null; working: boolean };
  /** a computer: the person chose that the cloud computer always runs ("Only in the cloud"), so it takes no lease */
  yields?: () => boolean;
  log: Logger;
  now?: () => number;
  tickMs?: number;
}

/** `fromAt`: runs due up to then were another copy's; null: this copy was never one of several, it catches up as ever */
export type RunnerGained = (fromAt: number | null) => void;

export class Runner {
  /** the last answer: `alone` runs everything as before sync, `null` not known yet */
  private state: 'alone' | CloudRunner | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private asking: Promise<unknown> = Promise.resolve();
  private gained = new Set<RunnerGained>();
  /** runs whose time came and that wait for an answer: the lease isn't said to cover them */
  private pending = new Set<number>();
  /** the last moment this copy is known to have held the lease */
  private confirmedAt = 0;
  /** an ask failed: what came due after this didn't start, and is caught up with once one is answered */
  private missedFrom: number | null = null;
  private pullSince = 0;
  private changed = new Set<() => void>();
  private said = '';
  private stopped = false;
  private failing = false;
  /** a move under way: what came due after this moment is the home's to run */
  private heldAt: number | null = null;
  private heardHome: CloudHome | undefined;
  private now: () => number;

  constructor(private o: RunnerOptions) { this.now = o.now ?? Date.now; }

  /** told when this copy becomes the one that runs, or held on through a time the backend couldn't be asked */
  onGained(fn: RunnerGained): () => void { this.gained.add(fn); return () => this.gained.delete(fn); }

  /** told when whether this copy runs things changed, or how sure it is (`mine`, `alone`, `unsure`) */
  onChange(fn: () => void): () => void { this.changed.add(fn); return () => this.changed.delete(fn); }

  private tellChange(): void {
    const now = `${this.mine}|${this.alone}|${this.unsure}|${JSON.stringify(this.holder)}|${JSON.stringify(this.heardHome)}`;
    if (now === this.said) return;
    this.said = now;
    for (const l of this.changed) { try { l(); } catch (e) { this.o.log.warn('runner: following the lease failed', errMsg(e)); } }
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => { void this.tick(); }, this.o.tickMs ?? RUNNER_TICK_MS);
    this.timer.unref?.();
    void this.tick();
  }

  /** as Labib quits: a computer gives the lease to the cloud computer */
  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.stopped = true;
    const s = this.state;
    if (this.o.kind !== 'computer' || !s || s === 'alone' || !s.mine) return;
    this.state = { ...s, mine: false };
    try { await this.o.ask({ do: 'release', epoch: s.epoch, coveredTo: this.covered(), ...this.o.work() }); } catch { /* it lapses by itself in a minute */ }
  }

  /** whether this copy ran things when last asked (the heartbeat's "routine due"): no word yet counts as no */
  get mine(): boolean { return this.state === 'alone' || !!this.state?.mine; }
  /** there is no other copy to share with */
  get alone(): boolean { return this.state === 'alone'; }
  /**
   * The lease couldn't be renewed for so long that another copy may have it by now: what two copies must not both do
   * (hold a chat's socket) stops here until the backend answers.
   */
  get unsure(): boolean { return this.failing && !this.alone && this.now() - this.confirmedAt >= RUNNER_TTL_MS - 15_000; }
  /** who runs things, as last heard; null while it isn't known, or this copy is alone */
  get holder(): { where: 'computer' | 'cloud'; name?: string } | null {
    const s = this.state;
    return s && s !== 'alone' ? { where: s.holder, ...(s.name ? { name: s.name } : {}) } : null;
  }
  /** which turn of the lease it is, whoever holds it */
  get epoch(): number { return this.state && this.state !== 'alone' ? this.state.epoch : 0; }
  /** where the last answers put the account's home; undefined: it never moved, as far as they said */
  get home(): CloudHome | undefined { return this.heardHome; }
  /** what there is to run here (`RunnerOptions.work`) */
  doing(): { nextDueAt: number | null; working: boolean } { return this.o.work(); }

  /** nothing more starts here, and the lease covers no more than what was due by now (or `at`: a hold kept over a restart) */
  hold(at?: number): Promise<number> {
    return this.queue(async () => (this.heldAt = at ?? this.covered()));
  }

  /** the move didn't happen (or is over): what came due meanwhile is caught up with, where this copy runs */
  release(): void {
    const at = this.heldAt;
    this.heldAt = null;
    if (at !== null && this.mine) this.tell(at);
  }

  /** the lease as another answer of the backend's gave it (`POST /v1/home`) */
  told(r: CloudRunner): Promise<void> {
    return this.queue(async () => { this.take(r, this.now()); });
  }

  /**
   * Whether a run due at `due` may start here now, asked of the backend. `false` leaves it to the copy that holds the
   * lease; when the backend can't be asked, it is caught up with (`onGained`) once this copy is known to hold it still.
   */
  mayRun(due: number): Promise<boolean> {
    // not claimed: left for whoever runs after the move
    if (this.heldAt !== null) return Promise.resolve(false);
    this.pending.add(due);
    return this.queue(async () => {
      // claimed before it starts: should this copy die right after, no other one runs it again
      this.pending.delete(due);
      if (!(await this.renew(due))) return false;
      const s = this.state;
      return s === 'alone' || (!!s?.mine && due > s.fromAt);
    }).finally(() => this.pending.delete(due));
  }

  /**
   * Whether a goal's next step may run here: this copy holds the lease, or the person started the goal here
   * (`begunIn`) and the lease hasn't moved since. `later`: the backend can't be asked now.
   */
  mayStep(begunIn?: number): Promise<'yes' | 'no' | 'later'> {
    return this.queue(async () => (this.heldAt !== null || !(await this.renew()) ? 'later' : this.mine || (begunIn !== undefined && begunIn === this.epoch) ? 'yes' : 'no'));
  }

  /** one look (the timer's): renew, or take the lease where it is this computer's to take */
  tick(): Promise<void> {
    return this.queue(async () => {
      const first = this.state === null;
      if (!(await this.renew()) || this.stopped) return;
      const s = this.state;
      if (this.o.kind !== 'computer' || !s || s === 'alone' || this.heldAt !== null) return;
      if (this.o.yields?.()) {
        if (!s.mine) return;
        // the cloud computer's from now, as when Labib quits
        try { this.take(await this.o.ask({ do: 'release', epoch: s.epoch, coveredTo: this.covered(), ...this.o.work() }), this.now()); } catch (e) { this.o.log.warn('runner: giving the lease to the cloud computer failed; trying again', errMsg(e)); }
        return;
      }
      if (s.mine) return;
      // another of the person's computers took it after this one: that one runs
      if (s.holder === 'computer' && !first && !this.pullSince) return;
      await this.takeOver(s);
    });
  }

  /** one ask at a time: an answer is always to the newest question */
  private queue<T>(fn: () => Promise<T>): Promise<T> {
    const r = this.asking.then(fn);
    this.asking = r.catch(() => undefined);
    return r;
  }

  /**
   * Scheduled runs due up to then were started here: not one waiting for an answer, nor what came due while none could be
   * had, and nothing at all before the first answer. (A move says this as the home's `coveredTo`, so claiming more than
   * was started would leave a run to nobody.)
   */
  private covered(): number { return Math.min(this.heldAt ?? this.missedFrom ?? (this.state === null ? 0 : this.now()), ...[...this.pending].map((d) => d - 1)); }

  /** ask where the lease is, renewing it if it is here; false when the backend can't be asked */
  private async renew(due?: number): Promise<boolean> {
    const s = this.state;
    const at = this.now();
    let r: CloudRunner | null;
    try {
      r = await this.o.ask({ do: 'renew', ...(s && s !== 'alone' ? { epoch: s.epoch } : {}), coveredTo: this.missedFrom ?? Math.max(this.covered(), due ?? 0), ...this.o.work() });
    } catch (e) {
      if (!this.failing) this.o.log.warn('runner: the account service can\'t be asked who runs the routines; they wait', errMsg(e));
      this.failing = true;
      this.missedFrom = Math.min(this.missedFrom ?? this.confirmedAt, (due ?? Infinity) - 1);
      this.tellChange();
      return false;
    }
    if (this.failing) this.o.log.info('runner: the account service answers again');
    this.failing = false;
    this.take(r, at);
    return true;
  }

  private take(r: CloudRunner | null, at: number): void {
    const was = this.state;
    const missedFrom = this.missedFrom;
    this.missedFrom = null;
    this.state = r?.shared ? r : 'alone';
    this.heardHome = r?.home ?? this.heardHome;
    if (this.mine) this.confirmedAt = at;
    this.tellChange();
    if (this.state === 'alone') {
      if (was !== 'alone') this.tell(null);
      return;
    }
    const held = was !== null && was !== 'alone' && was.mine;
    if (this.state.mine && (!held || was.epoch !== this.state.epoch)) {
      this.o.log.info('runner: routines and goals run here now');
      this.tell(this.state.fromAt);
    } else if (this.state.mine && missedFrom !== null) {
      this.tell(Math.max(missedFrom, this.state.fromAt));
    } else if (!this.state.mine && (held || was === null || was === 'alone')) {
      this.o.log.info(`runner: routines and goals run on ${this.state.holder === 'cloud' ? 'the cloud computer' : 'another computer'}`);
    }
  }

  private tell(fromAt: number | null): void {
    for (const l of this.gained) { try { l(fromAt); } catch (e) { this.o.log.warn('runner: starting what waited failed', errMsg(e)); } }
  }

  /** a computer: the cloud computer's changes first, then the lease (it runs on there until this has both) */
  private async takeOver(s: CloudRunner): Promise<void> {
    const t = this.now();
    if (s.cloudWorked && this.o.pull) {
      this.pullSince ||= t;
      if (!(await this.o.pull().catch(() => false))) {
        if (this.now() - this.pullSince < PULL_GIVE_UP_MS) return;
        this.o.log.warn('runner: the cloud computer\'s changes couldn\'t be fetched; taking over without them');
      }
    }
    this.pullSince = 0;
    if (this.stopped) return;
    try { this.take(await this.o.ask({ do: 'take', coveredTo: this.covered(), ...this.o.work() }), this.now()); } catch (e) { this.o.log.warn('runner: taking over failed; trying again', errMsg(e)); }
  }
}

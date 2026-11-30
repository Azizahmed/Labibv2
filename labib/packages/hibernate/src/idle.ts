/**
 * When Labib is "not working": every look (every 30 s, and whenever something happens) asks what is going on
 * (`busy`, a list of reasons: a turn, a goal, the window, a phone...). Anything at all, or a `touch` (a message, an
 * approval, a device's call), starts the quiet over. Quiet for `afterMs` straight, `onIdle` runs once; it runs again
 * only after something has happened and the quiet has been as long once more. Pure: the clock and the timers are
 * passed in, so it is tested without waiting.
 */

export interface IdleOptions {
  now?: () => number;
  /** what is going on now; empty: nothing */
  busy: () => string[];
  /** how long a quiet makes Labib rest; null: resting is off */
  afterMs: () => number | null;
  /** the quiet was long enough: go to rest (a rejection, or `false`, means it didn't; the quiet starts over) */
  onIdle: (o: { quietMs: number }) => Promise<boolean | void> | boolean | void;
  /** how often to look (default 30 s, at most a quarter of `afterMs`) */
  everyMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
  log?: (msg: string) => void;
}

export class IdleDetector {
  private readonly now: () => number;
  private lastActive: number;
  private lastReasons: string[] = [];
  private timer: unknown = null;
  private firing = false;
  private stopped = true;

  constructor(private o: IdleOptions) {
    this.now = o.now ?? Date.now;
    this.lastActive = this.now();
  }

  /** something happened: the quiet starts over */
  touch(_why?: string): void { this.lastActive = this.now(); }

  /** how long it has been quiet */
  quietMs(): number { return Math.max(0, this.now() - this.lastActive); }

  /** what was going on at the last look */
  reasons(): string[] { return [...this.lastReasons]; }

  /**
   * One look: busy starts the quiet over; quiet long enough calls `onIdle`. Returns what it saw (`rest` when it went
   * to rest).
   */
  async check(): Promise<{ reasons: string[]; quietMs: number; rest: boolean }> {
    let reasons: string[];
    try { reasons = this.o.busy(); } catch (e) { reasons = [`checking failed: ${e instanceof Error ? e.message : String(e)}`]; }
    this.lastReasons = reasons;
    if (reasons.length) this.touch();
    const quietMs = this.quietMs();
    const after = this.o.afterMs();
    if (after === null || reasons.length || quietMs < after || this.firing) return { reasons, quietMs, rest: false };
    this.firing = true;
    let rested = false;
    try {
      rested = (await this.o.onIdle({ quietMs })) !== false;
    } catch (e) {
      this.o.log?.(`resting failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      this.firing = false;
    }
    // it didn't go (something came up, the sleeper isn't there): wait for another whole quiet
    if (!rested) this.touch();
    return { reasons, quietMs, rest: rested };
  }

  /** how long until the next look */
  private interval(): number {
    const after = this.o.afterMs();
    const every = this.o.everyMs ?? 30_000;
    return after === null ? every : Math.max(250, Math.min(every, Math.floor(after / 4)));
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.touch();
    this.schedule();
  }

  private schedule(): void {
    if (this.stopped) return;
    const set = this.o.setTimer ?? ((fn: () => void, ms: number) => { const t = setTimeout(fn, ms); t.unref?.(); return t; });
    this.timer = set(() => { void this.check().finally(() => this.schedule()); }, this.interval());
  }

  stop(): void {
    this.stopped = true;
    if (this.timer !== null) (this.o.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>)))(this.timer);
    this.timer = null;
  }
}

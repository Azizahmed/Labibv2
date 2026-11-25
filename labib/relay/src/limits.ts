/**
 * The relay's small limiters, in memory (one process: put CranL's edge limit in front for more).
 */

/** A fixed-window counter per key (an address): `hit` says whether this one is within `limit` per `windowMs`. */
export class WindowCounter {
  private hits = new Map<string, { n: number; start: number }>();
  private lastSweep = 0;
  constructor(private limit: number, private windowMs: number, private now: () => number = Date.now) {}

  hit(key: string): { ok: true } | { ok: false; retryAfter: number } {
    const t = this.now();
    if (t - this.lastSweep > this.windowMs) {
      this.lastSweep = t;
      for (const [k, v] of this.hits) if (t - v.start >= this.windowMs) this.hits.delete(k);
    }
    const cur = this.hits.get(key);
    if (!cur || t - cur.start >= this.windowMs) { this.hits.set(key, { n: 1, start: t }); return { ok: true }; }
    cur.n += 1;
    if (cur.n > this.limit) return { ok: false, retryAfter: Math.max(1, Math.ceil((cur.start + this.windowMs - t) / 1000)) };
    return { ok: true };
  }

  /** forget everything (tests) */
  clear(): void { this.hits.clear(); }
}

/** A token bucket for one socket: `rate` messages a second, `burst` at once. */
export class Bucket {
  private tokens: number;
  private at: number;
  constructor(private rate: number, private burst: number, private now: () => number = Date.now) {
    this.tokens = burst;
    this.at = now();
  }

  take(): boolean {
    const t = this.now();
    this.tokens = Math.min(this.burst, this.tokens + ((t - this.at) / 1000) * this.rate);
    this.at = t;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

/** How many of something each key holds (sockets per address). */
export class Tally {
  private n = new Map<string, number>();
  get(key: string): number { return this.n.get(key) ?? 0; }
  add(key: string): void { this.n.set(key, this.get(key) + 1); }
  remove(key: string): void {
    const v = this.get(key) - 1;
    if (v <= 0) this.n.delete(key);
    else this.n.set(key, v);
  }
  get size(): number { return this.n.size; }
}

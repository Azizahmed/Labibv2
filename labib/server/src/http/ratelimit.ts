/** A fixed-window counter per key: the API's limit per client address and per account (docs/PLAN.md, 5.7). In memory: per process. */
export class RateLimiter {
  private hits = new Map<string, { n: number; windowStart: number }>();
  private lastSweep = 0;
  constructor(private limit: number, private windowMs: number, private now: () => number = Date.now) {}

  hit(key: string): { ok: true } | { ok: false; retryAfter: number } {
    const t = this.now();
    if (t - this.lastSweep > this.windowMs) {
      this.lastSweep = t;
      for (const [k, v] of this.hits) if (t - v.windowStart >= this.windowMs) this.hits.delete(k);
    }
    const cur = this.hits.get(key);
    if (!cur || t - cur.windowStart >= this.windowMs) { this.hits.set(key, { n: 1, windowStart: t }); return { ok: true }; }
    cur.n += 1;
    if (cur.n > this.limit) return { ok: false, retryAfter: Math.max(1, Math.ceil((cur.windowStart + this.windowMs - t) / 1000)) };
    return { ok: true };
  }
  /** What was counted for a key no longer counts (its holder has just shown who they are). */
  forget(key: string): void { this.hits.delete(key); }
}

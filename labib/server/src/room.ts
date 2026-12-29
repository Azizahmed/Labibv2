/**
 * Room for the large things this process holds in memory at once, in bytes. What finds none waits in line, first come
 * first served, and gives up after `waitMs`.
 */
export class Room {
  private used = 0;
  private line: { need: number; enter: () => void }[] = [];

  constructor(private size: number, private waitMs: number) {}

  /** its room, given back by calling what is returned; null: none came in time, or `signal` says who asked is gone */
  take(size: number, signal?: AbortSignal): Promise<(() => void) | null> {
    const need = Math.min(size, this.size);
    if (signal?.aborted) return Promise.resolve(null);
    if (!this.line.length && this.used + need <= this.size) return Promise.resolve(this.hold(need));
    return new Promise((resolve) => {
      const settle = (): void => { clearTimeout(timer); signal?.removeEventListener('abort', leave); };
      const waiting = { need, enter: () => { settle(); resolve(this.hold(need)); } };
      // the first in line may have kept a smaller one behind it waiting
      const leave = (): void => { settle(); this.line.splice(this.line.indexOf(waiting), 1); this.next(); resolve(null); };
      const timer = setTimeout(leave, this.waitMs);
      signal?.addEventListener('abort', leave, { once: true });
      this.line.push(waiting);
    });
  }

  private hold(need: number): () => void {
    this.used += need;
    let held = true;
    return () => { if (!held) return; held = false; this.used -= need; this.next(); };
  }

  private next(): void {
    while (this.line[0] && this.used + this.line[0].need <= this.size) this.line.shift()!.enter();
  }
}

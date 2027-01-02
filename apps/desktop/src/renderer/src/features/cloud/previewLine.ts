/**
 * LABIB: the line a remote computer's pictures wait in. A page can hold hundreds of them, each a whole file, and the
 * computer refuses a device's 25th request at once (`MAX_REQUESTS_PER_PHONE`, core services/connectPhone.ts). So a
 * picture comes over only while something near the screen shows it, a few at a time, and what is on the screen goes
 * before what is about to be. One that scrolls away before its turn leaves the line; one already on its way gives up its
 * place only to a picture on the screen. Pure: remoteFiles.ts says what to fetch, and nearScreen.ts where each one is.
 */

/** Pictures on their way at once: far under the computer's limit, so the chat and downloads always have room. */
export const PREVIEWS_AT_ONCE = 4;
/** Pictures asked for within this long came together (a page opening): first to last. Later ones go before them. */
const TOGETHER_MS = 100;
/** After one fails because the connection went, the rest wait this long: by then the window knows, and asks for none. */
const REST_MS = 1000;

/** Where a picture is: away, about to be on the screen, on it, or opened by the person (which never waits). */
export type Near = 0 | 1 | 2 | 3;

export interface Claim {
  near(n: Near): void;
  end(): void;
}

export interface PreviewLineDeps {
  /** the picture isn't here and may be asked for now */
  needed(key: string): boolean;
  /** one on its way that may be stopped (it is heard from, and not mostly here) */
  stoppable(key: string): boolean;
  now?(): number;
}

interface Held { near: Near; run: (signal: AbortSignal) => Promise<unknown> }

export class PreviewLine {
  private readonly held = new Map<string, Set<Held>>();
  /** each waiting picture's group: the newest group goes first, and in it the first asked for */
  private readonly waiting = new Map<string, number>();
  private readonly going = new Map<string, AbortController>();
  private group = 0;
  private groupAt = -Infinity;
  private due = false;
  private resting = false;

  constructor(private readonly deps: PreviewLineDeps, private readonly atOnce = PREVIEWS_AT_ONCE) {}

  /** A place on the page that shows the picture; `run` fetches it, and rejects only when the connection went. */
  claim(key: string, run: Held['run']): Claim {
    const mine: Held = { near: 0, run };
    const all = this.held.get(key) ?? new Set<Held>();
    this.held.set(key, all.add(mine));
    return {
      near: (n) => { mine.near = n; this.again(key); },
      end: () => {
        all.delete(mine);
        if (!all.size && this.held.get(key) === all) this.held.delete(key);
        this.again(key);
      },
    };
  }

  /** How near the screen the picture is, by the nearest place that shows it. */
  near(key: string): Near {
    let n: Near = 0;
    for (const h of this.held.get(key) ?? []) if (h.near > n) n = h.near;
    return n;
  }

  /** Looks at a picture again: in the line if it is wanted and not here, out of it if it went away. */
  again(key: string): void {
    if (!this.near(key)) this.waiting.delete(key);
    else if (!this.waiting.has(key) && !this.going.has(key) && this.deps.needed(key)) {
      const now = (this.deps.now ?? Date.now)();
      if (now - this.groupAt > TOGETHER_MS) { this.group += 1; this.groupAt = now; }
      this.waiting.set(key, this.group);
    }
    this.look();
  }

  /** Hands out places soon: after everything asked for in this step is in the line. */
  look(): void {
    if (this.due || !this.waiting.size) return;
    this.due = true;
    queueMicrotask(() => { this.due = false; this.handOut(); });
  }

  private handOut(): void {
    for (;;) {
      const key = this.first();
      if (key === null) return;
      // here by now, being looked for on this computer, or the connection is down: it takes nobody's place
      if (!this.deps.needed(key)) { this.waiting.delete(key); continue; }
      const near = this.near(key);
      if (near < 3 && this.resting) return;
      if (near < 3 && this.going.size >= this.atOnce) {
        const away = near === 2 ? [...this.going.keys()].find((k) => !this.near(k) && this.deps.stoppable(k)) : undefined;
        if (away === undefined) return;
        const ctl = this.going.get(away)!;
        this.going.delete(away);
        ctl.abort();
      }
      this.start(key);
    }
  }

  private first(): string | null {
    let best: string | null = null;
    let bestNear = 0;
    let bestGroup = 0;
    for (const [key, group] of this.waiting) {
      const near = this.near(key);
      if (best !== null && (near < bestNear || (near === bestNear && group <= bestGroup))) continue;
      [best, bestNear, bestGroup] = [key, near, group];
    }
    return best;
  }

  private start(key: string): void {
    this.waiting.delete(key);
    const [one] = this.held.get(key) ?? [];
    if (!one) return;
    const ctl = new AbortController();
    this.going.set(key, ctl);
    const done = (): void => {
      if (this.going.get(key) !== ctl) return;
      this.going.delete(key);
      this.look();
    };
    one.run(ctl.signal).then(done, () => {
      if (!ctl.signal.aborted && !this.resting) {
        this.resting = true;
        setTimeout(() => { this.resting = false; this.look(); }, REST_MS);
      }
      done();
    });
  }
}

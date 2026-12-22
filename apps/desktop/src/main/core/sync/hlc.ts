/**
 * LABIB: the hybrid logical clock that orders every change to a synced Labib (docs/SYNC-PLAN.md §2). A stamp is the
 * wall-clock milliseconds, a counter for changes in the same millisecond (or while this machine's clock is behind one
 * it has heard from) and the copy that made it, written so that comparing two stamps as strings orders them:
 * `<ms, base 36, 9 wide>-<counter, base 36, 4 wide>-<node>`. The latest change is the greatest stamp.
 */

const MS_WIDTH = 9;
const COUNTER_WIDTH = 4;
const COUNTER_MAX = 36 ** COUNTER_WIDTH - 1;

export interface HlcParts { ms: number; counter: number; node: string }

export function encodeHlc(p: HlcParts): string {
  return `${p.ms.toString(36).padStart(MS_WIDTH, '0')}-${p.counter.toString(36).padStart(COUNTER_WIDTH, '0')}-${p.node}`;
}

export function decodeHlc(h: string): HlcParts | null {
  const m = /^([0-9a-z]{9})-([0-9a-z]{4})-([0-9a-z]+)$/.exec(h);
  if (!m) return null;
  return { ms: parseInt(m[1]!, 36), counter: parseInt(m[2]!, 36), node: m[3]! };
}

/** The copy a stamp came from. */
export const hlcNode = (h: string): string => h.slice(MS_WIDTH + COUNTER_WIDTH + 2);

/** A node id: 10 characters of base 36, random. */
export function newNodeId(random: () => number = Math.random): string {
  let s = '';
  for (let i = 0; i < 10; i++) s += Math.floor(random() * 36).toString(36);
  return s;
}

export class Hlc {
  private ms = 0;
  private counter = 0;
  constructor(readonly node: string, private now: () => number = Date.now) {
    if (!/^[0-9a-z]+$/.test(node)) throw new Error(`bad node id ${node}`);
  }

  /** A stamp for a change made here, greater than every stamp this clock has made or seen. */
  tick(): string {
    const wall = this.now();
    if (wall > this.ms) { this.ms = wall; this.counter = 0; }
    else this.bump();
    return encodeHlc({ ms: this.ms, counter: this.counter, node: this.node });
  }

  /** Takes in a stamp from another copy (or one read back from the log), so the next `tick` is after it. */
  see(h: string): void {
    const p = decodeHlc(h);
    if (!p) return;
    if (p.ms > this.ms) { this.ms = p.ms; this.counter = p.counter; }
    else if (p.ms === this.ms && p.counter > this.counter) this.counter = p.counter;
  }

  private bump(): void {
    // a full counter moves on to the next millisecond rather than wrapping (it would sort before older stamps)
    if (this.counter >= COUNTER_MAX) { this.ms += 1; this.counter = 0; }
    else this.counter += 1;
  }
}

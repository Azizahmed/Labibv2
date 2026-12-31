/** The brake (src/brake.ts): stopped by the person, or by the day's limit; the count is the day's and outlives a restart. */
import { describe, expect, it } from 'vitest';
import { Brake, dayOf, type BrakeDay } from '../src/brake';

const at = (day: number, hour = 12) => new Date(2027, 0, day, hour).getTime();
function brake(o: { paused?: boolean; limit?: number; kept?: unknown; now?: number } = {}) {
  const s = { paused: o.paused ?? false, limit: o.limit ?? 0, now: o.now ?? at(1), kept: o.kept as BrakeDay | undefined, reached: [] as number[] };
  const make = () => new Brake({ paused: () => s.paused, limit: () => s.limit, load: () => s.kept, save: (d) => { s.kept = d; }, reached: (n) => s.reached.push(n), now: () => s.now });
  return { s, make, b: make() };
}

describe('the brake', () => {
  it('holds nothing unless the person asked for it, and still counts', () => {
    const { b } = brake();
    for (let i = 0; i < 500; i += 1) b.started();
    expect([b.why(), b.today()]).toEqual([null, 500]);
  });

  it('stops everything while paused, whatever is left of the day', () => {
    const { b, s } = brake({ paused: true, limit: 10 });
    expect(b.why()).toBe('paused');
    s.paused = false;
    expect(b.why()).toBeNull();
  });

  it('stops at the limit, says so once, and starts again the next day', () => {
    const { b, s } = brake({ limit: 3 });
    for (let i = 0; i < 3; i += 1) { expect(b.why()).toBeNull(); b.started(); }
    expect([b.why(), s.reached]).toEqual(['limit', [3]]);
    s.now = at(2, 0);
    expect([b.why(), b.today()]).toEqual([null, 0]);
  });

  it('goes on at once when the limit is raised, and says so again at the new one', () => {
    const { b, s } = brake({ limit: 1 });
    b.started();
    s.limit = 2;
    expect(b.why()).toBeNull();
    b.started();
    expect([b.why(), s.reached]).toEqual(['limit', [1, 2]]);
  });

  it('keeps the count over a restart, and starts from nothing on a file it can’t read', () => {
    const { b, s, make } = brake({ limit: 2 });
    b.started();
    b.started();
    expect(make().why()).toBe('limit');
    for (const bad of [null, 'x', { day: 5 }, { day: dayOf(at(1)), runs: -4 }, { day: dayOf(at(1)), runs: 'many' }]) {
      s.kept = bad as never;
      expect(make().today()).toBe(0);
    }
  });
});

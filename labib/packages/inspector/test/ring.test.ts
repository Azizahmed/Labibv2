import { describe, expect, it } from 'vitest';
import { Ring } from '../src/ring';

describe('the ring buffer', () => {
  it('keeps at most its capacity, forgetting the oldest, and counts what it forgot', () => {
    const r = new Ring<number>(3);
    for (let i = 1; i <= 5; i++) r.push(i);
    expect(r.toArray()).toEqual([3, 4, 5]);
    expect(r.length).toBe(3);
    expect(r.dropped).toBe(2);
    expect(r.last()).toBe(5);
    expect(r.at(0)).toBe(3);
    expect(r.at(3)).toBeUndefined();
  });

  it('keeps within its byte budget too, but always the newest item', () => {
    const r = new Ring<string>(100, 10);
    r.push('a', 4);
    r.push('b', 4);
    r.push('c', 4);
    expect(r.toArray()).toEqual(['b', 'c']);
    expect(r.bytes).toBe(8);
    r.push('huge', 50);
    expect(r.toArray()).toEqual(['huge']);
  });

  it('reads what came after a point from the end, oldest first', () => {
    const r = new Ring<{ seq: number }>(4);
    for (let seq = 1; seq <= 6; seq++) r.push({ seq });
    expect(r.after((e) => e.seq <= 4).map((e) => e.seq)).toEqual([5, 6]);
    expect(r.after((e) => e.seq <= 0).map((e) => e.seq)).toEqual([3, 4, 5, 6]);
    expect(r.after((e) => e.seq <= 6)).toEqual([]);
  });

  it('replaces its newest item in place (a growing entry), recounting its size', () => {
    const r = new Ring<string>(5, 20);
    r.push('x', 5);
    r.push('y', 5);
    r.replaceLast('yy', 18);
    expect(r.toArray()).toEqual(['yy']);
    expect(r.bytes).toBe(18);
    r.clear();
    expect(r.length).toBe(0);
    expect(r.last()).toBeUndefined();
    r.replaceLast('z', 1);
    expect(r.toArray()).toEqual(['z']);
  });
});

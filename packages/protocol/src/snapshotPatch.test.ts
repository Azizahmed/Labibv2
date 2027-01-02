import { describe, expect, test } from 'vitest';
import { applySnapshotPatch, diffSnapshot, marksOf, SnapshotPatchSchema } from './index';

const hash = (json: string) => json;
type Snap = Record<string, unknown>;
/** the patch as it arrives: through JSON */
const between = (a: Snap, b: Snap) => SnapshotPatchSchema.parse(JSON.parse(JSON.stringify(diffSnapshot('s1', marksOf(a, hash), marksOf(b, hash), b))));
const wire = (s: Snap): Snap => JSON.parse(JSON.stringify(s)) as Snap;

describe('the difference between two snapshots', () => {
  test('nothing changed: nothing but the name of the one it builds on', () => {
    const a = { bots: [{ id: 'a' }, { id: 'b' }], settings: { x: 1 }, devices: [], voice: undefined };
    expect(between(a, { ...a })).toEqual({ from: 's1' });
    expect(applySnapshotPatch(wire(a), { from: 's1' })).toEqual(wire(a));
  });

  test('a list names what the client has, and carries only what it has not', () => {
    const a = { threads: [1, 2, 3, 4, 5, 6].map((id) => ({ id, title: 'x'.repeat(200) })) };
    const b = { threads: [{ id: 4, title: 'renamed' }, ...a.threads.filter((t) => t.id !== 4)] };
    expect(between(a, b)).toEqual({ from: 's1', lists: { threads: [{ item: { id: 4, title: 'renamed' } }, [0, 3], [4, 2]] } });
  });

  test('a field that is new, gone, or no longer a list', () => {
    const a = { limits: [1], voice: { on: true }, groups: [1, 2] };
    const b = { limits: { none: true }, groups: [], characters: [7], voice: undefined };
    expect(applySnapshotPatch(wire(a), between(a, b))).toEqual(wire(b));
  });

  test('whatever changed, the client ends with the very snapshot, in its order (2,000 random pairs)', () => {
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    const some = (): Snap => {
      const out: Snap = {};
      for (const k of ['bots', 'threads', 'skills']) if (rnd(8)) out[k] = Array.from({ length: rnd(9) }, () => (rnd(5) ? { id: rnd(8), v: rnd(3) } : null));
      for (const k of ['settings', 'system']) if (rnd(6)) out[k] = rnd(4) ? { v: rnd(3) } : undefined;
      return out;
    };
    let a = some();
    for (let i = 0; i < 2000; i++) {
      const b = some();
      const base = Object.freeze(wire(a));
      expect(applySnapshotPatch(base, between(a, b))).toEqual(wire(b));
      a = b;
    }
  });

  test('a patch that does not fit what is here makes nothing', () => {
    expect(applySnapshotPatch({ bots: [1] }, { from: 's1', lists: { bots: [[0, 2]] } })).toBeNull();
    expect(applySnapshotPatch({}, { from: 's1', lists: { bots: [[0, 1]] } })).toBeNull();
  });
});

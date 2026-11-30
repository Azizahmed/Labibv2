/**
 * The sidebar's pinned row: the Office manager first, the rest in the order given, three to a row, a short row centred
 * by starting its first tile half a tile in for each tile it lacks (on a grid of six columns, each tile two wide).
 */
import { describe, expect, it } from 'vitest';
import { PINNED_GRID_COLUMNS, pinnedTiles } from '../src/pinnedTiles';

const isManager = (id: string) => id === 'manager';
const layout = (ids: string[]) => pinnedTiles(ids, isManager).map((t) => (t.start ? `${t.item}@${t.start}` : t.item));

describe('the pinned row with the Office manager', () => {
  it('1 pinned: the manager alone, centred', () => {
    expect(layout(['manager'])).toEqual(['manager@3']);
  });
  it('2 pinned: the manager first, the pair centred', () => {
    expect(layout(['appu', 'manager'])).toEqual(['manager@2', 'appu']);
  });
  it('3 pinned: the manager first, a full row (nothing moved in)', () => {
    expect(layout(['appu', 'ledger', 'manager'])).toEqual(['manager', 'appu', 'ledger']);
  });
  it('4 pinned: the manager first, a full row, then the fourth alone and centred', () => {
    expect(layout(['appu', 'ledger', 'manager', 'inbox'])).toEqual(['manager', 'appu', 'ledger', 'inbox@3']);
  });
});

describe('the pinned row without the Office manager (unpinned, or a computer without one)', () => {
  it('1 pinned: centred', () => {
    expect(layout(['appu'])).toEqual(['appu@3']);
  });
  it('2 pinned: in the order given, centred', () => {
    expect(layout(['appu', 'ledger'])).toEqual(['appu@2', 'ledger']);
  });
  it('3 pinned: in the order given, a full row', () => {
    expect(layout(['appu', 'ledger', 'inbox'])).toEqual(['appu', 'ledger', 'inbox']);
  });
  it('4 pinned: in the order given, the last row centred', () => {
    expect(layout(['appu', 'ledger', 'inbox', 'notes'])).toEqual(['appu', 'ledger', 'inbox', 'notes@3']);
  });
  it('5 pinned: the last row of two centred', () => {
    expect(layout(['a', 'b', 'c', 'd', 'e'])).toEqual(['a', 'b', 'c', 'd@2', 'e']);
  });
  it('none pinned: no tiles', () => {
    expect(pinnedTiles([], isManager)).toEqual([]);
  });
});

describe('the grid it is drawn on', () => {
  it('has two columns per tile, so a centred tile keeps a third of the row', () => {
    expect(PINNED_GRID_COLUMNS).toBe(6);
    // a lone tile on columns 3–4 leaves two columns either side; a pair on 2–3 and 4–5 leaves one
    for (const n of [1, 2]) {
      const start = pinnedTiles(Array.from({ length: n }, (_, i) => `b${i}`), () => false)[0]!.start!;
      expect(start - 1).toBe(PINNED_GRID_COLUMNS - (start - 1 + n * 2));
    }
  });
  it('works on any item, such as a pinned group after the bots', () => {
    const items = [{ bot: 'appu' }, { bot: 'manager' }, { group: 'film' }] as const;
    expect(pinnedTiles(items, (x) => 'bot' in x && x.bot === 'manager').map((t) => t.item)).toEqual([{ bot: 'manager' }, { bot: 'appu' }, { group: 'film' }]);
  });
});

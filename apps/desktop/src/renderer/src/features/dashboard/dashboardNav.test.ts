/**
 * LABIB: the Dashboard's list (feedback 2026-12-29 #5): what it shows and in which order, and the tabs of the ones opened
 * from it, which leave with a deleted dashboard.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Dashboard, DashboardCard } from '@appubot/protocol';
import { boardsOf, boardsShown, cardsOf, closeAllBoardTabs, closeBoardTab, openBoard, showBoardTab, useDashboardNav, withoutBoards } from './dashboardNav';

const note = (id: string, updatedAt: number, boardId?: string): DashboardCard => ({ id, ...(boardId ? { boardId } : {}), title: id, w: 1, h: 1, updatedAt, kind: 'note', data: { text: '' } });
const board: Dashboard = {
  boards: [{ id: 'a', name: 'Sales' }, { id: 'b', name: 'Team week', createdAt: 50 }, { id: 'c', name: 'Ideas', createdAt: 400 }],
  cards: [note('n1', 100), note('n2', 300, 'a'), note('n3', 200, 'b')],
};

describe('the list of dashboards', () => {
  it('counts a change to a card as a change to its dashboard, newest first', () => {
    expect(boardsShown(board, '', 'newest').map((x) => [x.board.id, x.changedAt])).toEqual([['c', 400], ['a', 300], ['b', 200]]);
    expect(boardsShown(board, '', 'oldest').map((x) => x.board.id)).toEqual(['b', 'a', 'c']);
    expect(boardsShown(board, '', 'name').map((x) => x.board.id)).toEqual(['c', 'a', 'b']);
  });
  it('finds a dashboard by any words of its name', () => {
    expect(boardsShown(board, 'WEEK te', 'newest').map((x) => x.board.id)).toEqual(['b']);
    expect(boardsShown(board, 'nothing', 'newest')).toEqual([]);
  });
  it('puts a card that names no dashboard on the first one', () => {
    expect(cardsOf(board, 'a').map((c) => c.id)).toEqual(['n1', 'n2']);
  });
  it('is empty once the last one is deleted, and one dashboard on a computer from before', () => {
    expect(boardsOf({ boards: [], cards: [] })).toEqual([]);
    expect(boardsOf({ cards: [note('n', 1)] }).map((b) => b.id)).toEqual(['default']);
  });
});

describe('the open dashboards', () => {
  beforeEach(closeAllBoardTabs);
  it('start on the list; each opens once, in its own tab', () => {
    expect(useDashboardNav.getState()).toEqual({ tabs: [], active: null });
    openBoard('a'); openBoard('b'); openBoard('a');
    expect(useDashboardNav.getState()).toEqual({ tabs: ['a', 'b'], active: 'a' });
    showBoardTab(null);
    expect(useDashboardNav.getState()).toEqual({ tabs: ['a', 'b'], active: null });
  });
  it('show the next one when the one shown closes, else the one before, else the list', () => {
    openBoard('a'); openBoard('b'); openBoard('c'); showBoardTab('b');
    closeBoardTab('b');
    expect(useDashboardNav.getState().active).toBe('c');
    closeBoardTab('c');
    expect(useDashboardNav.getState().active).toBe('a');
    closeBoardTab('a');
    expect(useDashboardNav.getState()).toEqual({ tabs: [], active: null });
  });
  it('leave when their dashboard is deleted, and nothing changes otherwise', () => {
    const s = { tabs: ['a', 'b'], active: 'a' };
    expect(withoutBoards(s, (id) => id === 'x')).toBe(s);
    expect(withoutBoards(s, (id) => id === 'b')).toEqual({ tabs: ['a'], active: 'a' });
  });
});

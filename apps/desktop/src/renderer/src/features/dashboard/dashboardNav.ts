// LABIB: the dashboards open in the Dashboard (feedback 2026-12-29 #5), as Pages has its pages (pages/pagesNav.ts): the
// list first, then each one opened from it in a tab of its own. Not kept across restarts: it opens on the list alone.
import { create } from 'zustand';
import type { Dashboard, DashboardBoard, DashboardCard } from '@appubot/protocol';

export interface DashboardNav {
  /** the open dashboards' ids, in the order their tabs show */
  tabs: string[];
  /** the one shown, or null for the list */
  active: string | null;
  /** the one just built from the list's chat: its chat is still going, so it opens with it */
  talking?: string;
}

export const useDashboardNav = create<DashboardNav>()(() => ({ tabs: [], active: null }));

export function openBoard(id: string, talking = false): void {
  useDashboardNav.setState((s) => ({ talking: talking ? id : undefined, tabs: s.tabs.includes(id) ? s.tabs : [...s.tabs, id], active: id }));
}

export function showBoardTab(id: string | null): void {
  useDashboardNav.setState((s) => (id === null || s.tabs.includes(id) ? { active: id } : s));
}

/** `s` without the dashboards `gone` says are; closing the one shown shows the one after it, else before it, else the list */
export function withoutBoards(s: DashboardNav, gone: (id: string) => boolean): DashboardNav {
  if (!s.tabs.some(gone)) return s;
  const tabs = s.tabs.filter((id) => !gone(id));
  if (!s.active || !gone(s.active)) return { tabs, active: s.active };
  const at = s.tabs.indexOf(s.active);
  const next = s.tabs.slice(at + 1).find((id) => !gone(id)) ?? s.tabs.slice(0, at).reverse().find((id) => !gone(id));
  return { tabs, active: next ?? null };
}

export function closeBoardTab(id: string): void {
  useDashboardNav.setState((s) => withoutBoards(s, (x) => x === id));
}

export function closeAllBoardTabs(): void {
  useDashboardNav.setState({ tabs: [], active: null });
}

/** the dashboards there are; a computer from before names none while it has only its first */
export const boardsOf = (d: Dashboard | undefined): DashboardBoard[] => (!d ? [] : d.boards ?? (d.cards.length ? [{ id: 'default', name: 'Dashboard' }] : []));

/** a dashboard's cards, in order; a card that names none is on the first one */
export const cardsOf = (d: Dashboard | undefined, id: string): DashboardCard[] => {
  const first = boardsOf(d)[0]?.id;
  return (d?.cards ?? []).filter((c) => (c.boardId ?? first) === id);
};

export interface ListedBoard { board: DashboardBoard; cards: DashboardCard[]; /** when it, or a card on it, last changed; 0 when nothing says */ changedAt: number }

/** the list: the ones matching the search, in the order picked */
export function boardsShown(d: Dashboard | undefined, query: string, order: 'newest' | 'oldest' | 'name', lang?: string): ListedBoard[] {
  const words = query.trim().toLocaleLowerCase(lang).split(/\s+/).filter(Boolean);
  const out = boardsOf(d).map((board): ListedBoard => {
    const cards = cardsOf(d, board.id);
    return { board, cards, changedAt: Math.max(board.createdAt ?? 0, ...cards.map((c) => c.updatedAt)) };
  }).filter((x) => { const name = x.board.name.toLocaleLowerCase(lang); return words.every((w) => name.includes(w)); });
  if (order === 'name') return out.sort((a, b) => a.board.name.localeCompare(b.board.name, lang));
  return out.sort((a, b) => (order === 'newest' ? b.changedAt - a.changedAt : a.changedAt - b.changedAt));
}

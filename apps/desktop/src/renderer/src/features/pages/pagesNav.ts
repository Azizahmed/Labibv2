// LABIB: the pages open in Pages (feedback 2026-12-20 #5, 2026-12-21 #1): each page opened from the list or from the
// card its chat shows opens in a tab of its own at the top, beside the list's tab, like a browser's. Not kept across
// restarts: Labib opens on the list alone.
import { create } from 'zustand';
import type { FileAttachment } from '@appubot/protocol';
import { fileTitle } from '@appubot/chat-core';
import { ui } from '../../lib/store';

export interface PagesNav {
  /** the open pages, in the order their tabs show */
  tabs: FileAttachment[];
  /** the tab shown: a page's id, or null for the list */
  active: string | null;
}

export const usePagesNav = create<PagesNav>()(() => ({ tabs: [], active: null }));

/** the page shown, or null on the list */
export const activePage = (s: PagesNav): FileAttachment | null => (s.active ? s.tabs.find((f) => f.id === s.active) ?? null : null);

/** the same page: one id, or a page rebuilt under the same title in the same chat (the list keeps only the newest) */
const samePage = (a: FileAttachment, b: FileAttachment): boolean =>
  a.id === b.id || (!!a.threadId && a.threadId === b.threadId && fileTitle(a).trim().toLowerCase() === fileTitle(b).trim().toLowerCase());

/** `tabs` with `file` open: its own tab again if it has one (a rebuilt page takes its old tab's place), else a new one at the end */
export function withTab(s: PagesNav, file: FileAttachment): PagesNav {
  const at = s.tabs.findIndex((f) => samePage(f, file));
  const tabs = at < 0 ? [...s.tabs, file] : s.tabs.map((f, i) => (i === at ? file : f));
  return { tabs, active: file.id };
}

/** `tabs` without the page `id`; closing the tab shown shows the one after it, else the one before, else the list */
export function withoutTab(s: PagesNav, id: string): PagesNav {
  const at = s.tabs.findIndex((f) => f.id === id);
  if (at < 0) return s;
  const tabs = s.tabs.filter((f) => f.id !== id);
  if (s.active !== id) return { tabs, active: s.active };
  return { tabs, active: (tabs[at] ?? tabs[at - 1])?.id ?? null };
}

/** Pages, with this page open in its tab; `threadId`: the chat it was built in, when the page itself doesn't say */
export function openInPages(file: FileAttachment, threadId?: string): void {
  usePagesNav.setState((s) => withTab(s, threadId && !file.threadId ? { ...file, threadId } : file));
  ui.openPage('pages');
}

/** LABIB: one more each time a page arrives or is put in Pages or taken out, so the list is read again */
export const usePagesRev = create<{ rev: number }>()(() => ({ rev: 0 }));

/** LABIB: a page arrived (`file.created`) or moved (`file.updated`): one taken out of Pages leaves its tab too (feedback 2026-12-28 #5) */
export function pagesChanged(file: FileAttachment): void {
  usePagesRev.setState((s) => ({ rev: s.rev + 1 }));
  if (file.inPages === false) closePageTab(file.id);
}

/** show a tab: a page's id, or null for the list */
export function showPagesTab(id: string | null): void {
  usePagesNav.setState((s) => (id === null || s.tabs.some((f) => f.id === id) ? { active: id } : s));
}

/** close a page's tab */
export function closePageTab(id: string): void {
  usePagesNav.setState((s) => withoutTab(s, id));
}

/** every tab closed: another computer's pages aren't this one's */
export function closeAllPageTabs(): void {
  usePagesNav.setState({ tabs: [], active: null });
}

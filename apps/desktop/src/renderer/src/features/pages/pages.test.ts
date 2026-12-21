/**
 * Pages (owner feedback, 2026-12-19 #4): every page the agents built, once each, in the order picked, matching the
 * search; never another kind of file.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FileAttachment } from '@appubot/protocol';
import { pagesShown } from './PagesView';
import { withTab, withoutTab } from './pagesNav';

const page = (id: string, caption: string, createdAt?: number): FileAttachment => ({
  id, name: `${id}.html`, mimeType: 'text/html', size: 10, url: `/files/${id}`, caption, threadId: 'thr_1', ...(createdAt ? { createdAt } : {}),
});

describe('the pages shown', () => {
  const a = page('file_a', 'Bitcoin, December 2026', 300);
  const b = page('file_b', 'Al Hilal results', 100);
  const c = page('file_c', 'Weekly spending', 200);
  const picture: FileAttachment = { id: 'file_p', name: 'p.png', mimeType: 'image/png', size: 1, url: '/files/file_p' };

  it('are the pages alone, each once (a page that just arrived and is in the list too shows once)', () => {
    expect(pagesShown([[a], [a, b, c, picture]], '', 'newest').map((f) => f.id)).toEqual(['file_a', 'file_c', 'file_b']);
  });

  it('keeps threadId and createdAt from files.list even when a stripped file.created copy arrives first', () => {
    const stripped: FileAttachment = { id: 'file_a', name: 'file_a.html', mimeType: 'text/html', size: 10, url: '/files/file_a', caption: 'Bitcoin, December 2026' };
    const merged = pagesShown([[stripped], [a, b]], '', 'newest');
    expect(merged.map((f) => f.id)).toEqual(['file_a', 'file_b']);
    expect(merged[0]).toMatchObject({ id: 'file_a', threadId: 'thr_1', createdAt: 300 });
  });

  it('come newest first, oldest first or by name', () => {
    expect(pagesShown([[a, b, c]], '', 'oldest').map((f) => f.id)).toEqual(['file_b', 'file_c', 'file_a']);
    expect(pagesShown([[a, b, c]], '', 'name', 'en').map((f) => f.id)).toEqual(['file_b', 'file_a', 'file_c']);
  });

  it('match every word searched, in any case', () => {
    expect(pagesShown([[a, b, c]], 'bitcoin DECEMBER', 'newest').map((f) => f.id)).toEqual(['file_a']);
    expect(pagesShown([[a, b, c]], 'nothing like it', 'newest')).toEqual([]);
  });

  it('keep the order a computer from before sent when it says nothing of when (newest first), reversed for Oldest', () => {
    const x = page('file_x', 'X');
    const y = page('file_y', 'Y');
    expect(pagesShown([[x, y]], '', 'newest').map((f) => f.id)).toEqual(['file_x', 'file_y']);
    expect(pagesShown([[x, y]], '', 'oldest').map((f) => f.id)).toEqual(['file_y', 'file_x']);
  });

  it('collapses rebuilt revisions with the same threadId and title to the newest while keeping different threads separate', () => {
    const v1 = page('file_v1', 'Sales report', 100);
    const v2 = page('file_v2', 'sales report ', 250);
    const otherThread: FileAttachment = { ...page('file_other', 'Sales report', 150), threadId: 'thr_2' };
    expect(pagesShown([[v1], [v2, otherThread]], '', 'newest').map((f) => f.id)).toEqual(['file_v2', 'file_other']);
  });

  it('wires Pages chat dock to existing workflowChat styles without overriding LTR right placement', () => {
    const chat = readFileSync(join(__dirname, 'PageChat.tsx'), 'utf8');
    const view = readFileSync(join(__dirname, 'PagesView.tsx'), 'utf8');
    const css = readFileSync(join(__dirname, 'pages.css'), 'utf8');
    expect(chat).toContain('wf-chat-log-in');
    expect(chat).toContain('wf-chat-form pages-chat-form');
    expect(chat).not.toContain('wf-chat-entries');
    expect(chat).not.toContain('wf-chat-box');
    expect(view).toContain('data-chat-open=');
    expect(css).not.toMatch(/\.pages-chat-dock[^}]*right\s*:\s*auto/);
  });
});

// LABIB: each open page in a tab of its own (feedback 2026-12-21 #1)
describe('the open pages’ tabs', () => {
  const a = page('file_a', 'Bitcoin, December 2026', 300);
  const b = page('file_b', 'Al Hilal results', 100);
  const c = page('file_c', 'Weekly spending', 200);
  const empty = { tabs: [], active: null };

  it('open a page in a new tab at the end and show it; opening it again shows its tab', () => {
    const s = withTab(withTab(empty, a), b);
    expect(s.tabs.map((f) => f.id)).toEqual(['file_a', 'file_b']);
    expect(s.active).toBe('file_b');
    expect(withTab(s, a)).toMatchObject({ active: 'file_a' });
    expect(withTab(s, a).tabs).toHaveLength(2);
  });

  it('put a page rebuilt under the same title in the same chat in its old tab', () => {
    const rebuilt = page('file_a2', 'Bitcoin, December 2026', 400);
    const s = withTab(withTab(withTab(empty, a), b), rebuilt);
    expect(s.tabs.map((f) => f.id)).toEqual(['file_a2', 'file_b']);
    expect(s.active).toBe('file_a2');
  });

  it('closing the tab shown shows the next one, else the one before, else the list', () => {
    const s = withTab(withTab(withTab(empty, a), b), c);
    const midShown = { ...s, active: 'file_b' };
    expect(withoutTab(midShown, 'file_b')).toMatchObject({ active: 'file_c' });
    expect(withoutTab(s, 'file_c')).toMatchObject({ active: 'file_b' });
    expect(withoutTab(withTab(empty, a), 'file_a')).toEqual({ tabs: [], active: null });
  });

  it('closing another tab keeps the one shown', () => {
    const s = withTab(withTab(empty, a), b);
    expect(withoutTab(s, 'file_a')).toMatchObject({ active: 'file_b' });
    expect(withoutTab({ ...s, active: null }, 'file_a').active).toBeNull();
  });
});

/**
 * Pages (owner feedback, 2026-12-19 #4, 2026-12-28 #5): the pages the computer lists, once each, in the order picked,
 * matching the search; never another kind of file. And the card a page leaves in its chat.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { FileAttachment, Message } from '@appubot/protocol';
import { PageLink } from '../chat/PagePart';
import { applyEvent } from '../../lib/events';
import { getState, setState } from '../../lib/store';
import { t } from '../../lib/i18n';
import { pagesShown } from './PagesView';
import { openInPages, usePagesNav, usePagesRev, withTab, withoutTab } from './pagesNav';

const page = (id: string, caption: string, createdAt?: number): FileAttachment => ({
  id, name: `${id}.html`, mimeType: 'text/html', size: 10, url: `/files/${id}`, caption, threadId: 'thr_1', ...(createdAt ? { createdAt } : {}),
});

describe('the pages shown', () => {
  const a = page('file_a', 'Bitcoin, December 2026', 300);
  const b = page('file_b', 'Al Hilal results', 100);
  const c = page('file_c', 'Weekly spending', 200);
  const picture: FileAttachment = { id: 'file_p', name: 'p.png', mimeType: 'image/png', size: 1, url: '/files/file_p' };

  it('are the pages alone, newest first', () => {
    expect(pagesShown([a, b, c, picture], '', 'newest').map((f) => f.id)).toEqual(['file_a', 'file_c', 'file_b']);
  });

  it('come newest first, oldest first or by name', () => {
    expect(pagesShown([a, b, c], '', 'oldest').map((f) => f.id)).toEqual(['file_b', 'file_c', 'file_a']);
    expect(pagesShown([a, b, c], '', 'name', 'en').map((f) => f.id)).toEqual(['file_b', 'file_a', 'file_c']);
  });

  it('match every word searched, in any case', () => {
    expect(pagesShown([a, b, c], 'bitcoin DECEMBER', 'newest').map((f) => f.id)).toEqual(['file_a']);
    expect(pagesShown([a, b, c], 'nothing like it', 'newest')).toEqual([]);
  });

  it('keep the order a computer from before sent when it says nothing of when (newest first), reversed for Oldest', () => {
    const x = page('file_x', 'X');
    const y = page('file_y', 'Y');
    expect(pagesShown([x, y], '', 'newest').map((f) => f.id)).toEqual(['file_x', 'file_y']);
    expect(pagesShown([x, y], '', 'oldest').map((f) => f.id)).toEqual(['file_y', 'file_x']);
  });

  it('collapses rebuilt revisions with the same threadId and title to the newest while keeping different threads separate', () => {
    const v1 = page('file_v1', 'Sales report', 100);
    const v2 = page('file_v2', 'sales report ', 250);
    const otherThread: FileAttachment = { ...page('file_other', 'Sales report', 150), threadId: 'thr_2' };
    expect(pagesShown([v1, v2, otherThread], '', 'newest').map((f) => f.id)).toEqual(['file_v2', 'file_other']);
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

// LABIB: a visual answer isn't in Pages, and its card doesn't say it is (feedback 2026-12-28 #5)
describe('a page’s card in its chat', () => {
  const card = (inPages?: boolean) => renderToStaticMarkup(createElement(PageLink, {
    part: { type: 'page', title: 'Rent by month', file: { ...page('file_card', 'Rent by month', 100), ...(inPages === undefined ? {} : { inPages }) } }, threadId: 'thr_1',
  }));

  it('opens a page of Pages there, also from a computer that says nothing of it', () => {
    for (const html of [card(true), card()]) {
      expect(html).toContain(t('labib.chat.page.inPages'));
      expect(html).not.toContain(t('labib.chat.page.add'));
    }
  });

  it('opens a visual answer by itself and offers to add it', () => {
    const html = card(false);
    expect(html).not.toContain(t('labib.chat.page.inPages'));
    expect(html).toContain(t('labib.chat.page.add'));
  });

  it('follows the page as it is added or taken out, and one taken out leaves its tab', () => {
    const f: FileAttachment = { ...page('file_ev', 'Fuel', 100), inPages: false };
    const m: Message = { id: 'msg_ev', threadId: 'thr_1', role: 'agent', status: 'complete', via: 'desktop', createdAt: 1, updatedAt: 1, parts: [{ type: 'text', text: 'Here.' }, { type: 'page', title: 'Fuel', file: f }] };
    setState({ convo: { thr_1: { ids: [m.id], byId: { [m.id]: m }, hasMore: false, loaded: true } } } as never);
    const shown = () => { const p = getState().convo.thr_1!.byId.msg_ev!.parts[1]!; return p.type === 'page' ? p.file.inPages : undefined; };
    const rev = usePagesRev.getState().rev;
    applyEvent('file.updated', { ...f, inPages: true });
    expect(shown()).toBe(true);
    expect(usePagesRev.getState().rev).toBe(rev + 1);
    openInPages({ ...f, inPages: true });
    expect(usePagesNav.getState().active).toBe('file_ev');
    applyEvent('file.updated', { ...f, inPages: false });
    expect(shown()).toBe(false);
    expect(usePagesNav.getState().tabs).toEqual([]);
  });

  it('once deleted, close their tab and say so in the chat; one that arrives after its message is there again', () => {
    const f = { ...page('file_gone', 'Gone', 5), threadId: 'thr_g', inPages: true };
    const m = { id: 'msg_g', threadId: 'thr_g', role: 'agent', createdAt: 1, parts: [{ type: 'page', title: 'Gone', file: f }] } as unknown as Message;
    setState({ files: [f], convo: { thr_g: { ids: [m.id], byId: { [m.id]: m }, hasMore: false, loaded: true } } } as never);
    const card = () => { const p = getState().convo.thr_g!.byId.msg_g!.parts[0]!; return p.type === 'page' ? p : undefined; };
    openInPages(f);
    applyEvent('file.updated', { ...f, inPages: false, deleted: true });
    expect(getState().files).toEqual([]);
    expect(usePagesNav.getState().tabs).toEqual([]);
    const html = renderToStaticMarkup(createElement(PageLink, { part: card()! }));
    expect(html).toContain(t('labib.chat.page.deleted'));
    expect(html).not.toContain('<button');
    applyEvent('file.updated', f);
    expect(renderToStaticMarkup(createElement(PageLink, { part: card()! }))).toContain('<button');
  });
});

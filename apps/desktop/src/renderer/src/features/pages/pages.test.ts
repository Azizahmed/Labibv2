/**
 * Pages (owner feedback, 2026-12-19 #4): every page the agents built, once each, in the order picked, matching the
 * search; never another kind of file.
 */
import { describe, expect, it } from 'vitest';
import type { FileAttachment } from '@appubot/protocol';
import { pagesShown } from './PagesView';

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
});

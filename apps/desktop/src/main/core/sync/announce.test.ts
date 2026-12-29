/** LABIB: a page deleted on the other computer stops its link from this one (feedback 2026-12-29 #3); one put in Pages there doesn't */
import { describe, expect, it, vi } from 'vitest';
import type { CoreCtx } from '../context';
import { announceSynced } from './announce';

describe('a page changed on the other computer', () => {
  it('stops its link only when it was deleted', () => {
    const dropped = vi.fn();
    const pageChanged = vi.fn();
    const ctx = { bus: { emit: vi.fn() }, store: {}, s: { share: { dropped }, files: { getRecord: (id: string) => (id === 'file_here' ? { id } : undefined), pageChanged } } } as unknown as CoreCtx;
    announceSynced(ctx, [{ c: 'files', k: 'file_here' }, { c: 'files', k: 'file_gone' }] as never);
    expect(pageChanged.mock.calls).toEqual([['file_here']]);
    expect(dropped.mock.calls).toEqual([[{ pageIds: ['file_gone'] }]]);
  });
});

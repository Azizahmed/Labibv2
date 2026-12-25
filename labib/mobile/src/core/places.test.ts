/** A message that waits for a free place on the cloud computer, on the phone: why it waits, a larger plan, and taken back. */
import { describe, expect, it } from 'vitest';
import type { Message } from '@appubot/protocol';
import { MOST_AGENTS_AT_ONCE } from '@labib/brand';
import { unreadStop } from '@appubot/protocol';
import { isBusy, rowsOf } from './chatView';
import { placeNote, plansPage } from './places';

const user: Message = { id: 'u1', threadId: 't', role: 'user', parts: [{ type: 'text', text: 'hi' }], status: 'complete', via: 'mobile', createdAt: 1, updatedAt: 1 };

describe('a message that waits for a free place', () => {
  it('says why, and offers larger plans unless this is the largest', () => {
    expect(placeNote({ atOnce: 2, ahead: 0 }, 'en')).toMatchObject({ title: 'Waiting for a free place', upgrade: 'See larger plans' });
    expect(placeNote({ atOnce: 2, ahead: 0 }, 'ar').upgrade).toBe('عرض الباقات الأكبر');
    expect(placeNote({ atOnce: MOST_AGENTS_AT_ONCE, ahead: 0 }, 'en').upgrade).toBeUndefined();
    expect(plansPage('ar')).toMatch(/\/account\/$/);
    expect(plansPage('en')).toMatch(/\/en\/account\/$/);
  });

  it('is not a running turn, and reads as not read once it was taken back', () => {
    expect(isBusy([user])).toBe(false);
    expect(rowsOf([user])[0]).not.toHaveProperty('notRead');
    const back: Message = { id: 'a1', threadId: 't', role: 'agent', parts: [], status: 'cancelled', stopReason: unreadStop('u1'), via: 'mobile', createdAt: 2, updatedAt: 2 };
    expect(rowsOf([user, back])).toEqual([expect.objectContaining({ id: 'u1', notRead: true })]);
  });
});

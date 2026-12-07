/**
 * The chat's look of wave 3 (owner's reference wave3-01): the line over an agent's reply says what the turn took,
 * "worked 3.2 sec · 1 tool action", in English and Arabic, and an agent's picture and name go over the first reply of
 * its run.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import { installTranslations } from '../src/i18n';
import { replyGroupHeads, replyMetaWords, spanWords } from '../src/chatLook';

beforeAll(() => {
  installTranslations();
  addTranslations(TRANSLATIONS);
});

const done = { elapsed: '3.2s', outcome: 'completed', reason: null } as const;

describe('the line over a reply', () => {
  it('says how long the turn took and how many tool actions it ran, in English', () => {
    setLocale('en');
    expect(replyMetaWords(done, 3_200, 1)).toBe('worked 3.2 sec · 1 tool action');
    expect(replyMetaWords(done, 63_000, 4)).toBe('worked 1 min 3 sec · 4 tool actions');
    // a plain reply: only the time
    expect(replyMetaWords(done, 23_000, 0)).toBe('worked 23 sec');
    expect(spanWords(400)).toBe('under a second');
  });

  it('says a stopped turn stopped, without the reason the failure card under it gives', () => {
    setLocale('en');
    expect(replyMetaWords({ elapsed: '9.0s', outcome: 'interrupted', reason: 'usage limit reached' }, 9_000, 2)).toBe('Interrupted after 9.0s · 2 tool actions');
  });

  it('says it in Arabic with the six plural forms', async () => {
    setLocale('ar');
    await vi.waitFor(() => expect(t('labib.chatLook.worked', { time: 'x' })).toBe('عمل x'));
    expect(replyMetaWords(done, 3_200, 1)).toBe('عمل 3.2 ث · إجراء واحد');
    expect(replyMetaWords(done, 3_200, 2)).toBe('عمل 3.2 ث · إجراءان');
    expect(replyMetaWords(done, 3_200, 5)).toBe('عمل 3.2 ث · 5 إجراءات');
    expect(replyMetaWords(done, 3_200, 11)).toBe('عمل 3.2 ث · 11 إجراءً');
    expect(replyMetaWords(done, 63_000, 0)).toBe('عمل 1 د 3 ث');
    setLocale('en');
  });
});

describe('which replies carry the agent\'s picture and name', () => {
  it('names the agent over its first reply, and again only when another agent answers', () => {
    const me = { role: 'user' } as const;
    const appu = { role: 'agent' } as const;
    const ledger = { role: 'agent', botId: 'bot_ledger' } as const;
    // the reference: one agent answering four messages is named once
    expect(replyGroupHeads([me, appu, me, appu, me, appu])).toEqual([false, true, false, false, false, false]);
    // a task handed to Ledger answers in its name, and the chat's own agent is named again after it
    expect(replyGroupHeads([me, appu, ledger, me, appu])).toEqual([false, true, true, false, true]);
    expect(replyGroupHeads([null, appu])).toEqual([false, true]);
  });
});

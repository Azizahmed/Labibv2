/**
 * The chat's look of wave 3 (owner's reference wave3-01): the line over an agent's reply says what the turn ran,
 * "1 tool action" and never how long it took, in English and Arabic, and an agent's picture and name go over the first
 * reply of its run.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import { installTranslations } from '../src/i18n';
import { CHAT_LOOK_AR, CHAT_LOOK_EN, replyGroupHeads, replyMetaWords } from '../src/chatLook';

beforeAll(() => {
  installTranslations();
  addTranslations(TRANSLATIONS);
});

describe('the line over a reply', () => {
  it('says how many tool actions the turn ran, and no time, in English', () => {
    setLocale('en');
    expect(replyMetaWords('completed', 1)).toBe('1 tool action');
    expect(replyMetaWords('completed', 4)).toBe('4 tool actions');
    // a plain reply: nothing to say over it but the agent's name
    expect(replyMetaWords('completed', 0)).toBe('');
  });

  it('says a stopped turn stopped, without the reason the failure card under it gives', () => {
    setLocale('en');
    expect(replyMetaWords('interrupted', 2)).toBe('Interrupted · 2 tool actions');
    expect(replyMetaWords('stopped', 0)).toBe('Stopped');
  });

  it('says it in Arabic with the six plural forms', async () => {
    setLocale('ar');
    await vi.waitFor(() => expect(t('labib.chatLook.showSteps')).toBe('عرض الخطوات'));
    expect(replyMetaWords('completed', 1)).toBe('إجراء واحد');
    expect(replyMetaWords('completed', 2)).toBe('إجراءان');
    expect(replyMetaWords('completed', 5)).toBe('5 إجراءات');
    expect(replyMetaWords('completed', 11)).toBe('11 إجراء');
    expect(replyMetaWords('stopped', 0)).toBe('توقّف');
    setLocale('en');
  });

  it('keeps no word for a time at work', () => {
    for (const table of [CHAT_LOOK_EN, CHAT_LOOK_AR]) {
      expect(Object.keys(table).filter((k) => /\.(worked|sec|min|hr|day|underSecond)$/.test(k))).toEqual([]);
    }
  });
});

describe('which replies carry the agent\'s picture and name', () => {
  it('names the agent over its first reply after each message of yours, and when another agent answers', () => {
    const me = { role: 'user' } as const;
    const appu = { role: 'agent' } as const;
    const ledger = { role: 'agent', botId: 'bot_ledger' } as const;
    expect(replyGroupHeads([me, appu, me, appu, appu])).toEqual([false, true, false, true, false]);
    // a task handed to Ledger answers in its name, and the chat's own agent is named again after it
    expect(replyGroupHeads([me, appu, ledger, me, appu])).toEqual([false, true, true, false, true]);
    expect(replyGroupHeads([null, appu])).toEqual([false, true]);
  });
});

// LABIB: a bot's question the computer no longer has (Labib restarted since it was asked, Jadawel 1171 #85). This
// window may still show it waiting (a cloud computer restarted under it, a copy from before): what the person types
// then goes to the bot as a message, never “Could not send your answer. Question not found: q_…”.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Message, Thread } from '@appubot/protocol';

const rpcMock = vi.hoisted(() => vi.fn());
vi.mock('./gateway', async (orig) => ({ ...(await orig<typeof import('./gateway')>()), rpc: rpcMock }));

import { GatewayError, type GatewayLike } from './gateway';
import { answerQuestion, sendMessage } from './actions';
import { MAC_KEY, resetOutbox, setMacOutboxLink, setOutboxLink } from './outbox';
import { getState, mergeConversation, setState } from './store';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { installTranslations } from '@labib/ui/i18n';

const thread: Thread = {
  id: 't1', botId: 'b1', title: 'Chat', providerId: 'claude-code', cwd: '/x', status: 'idle', modes: [], models: [], efforts: [], fastAvailable: false, fast: false,
  commands: [], source: 'desktop', lastMessagePreview: '', createdAt: 1, updatedAt: 1,
};
const bot = { id: 'b1', name: 'Labib', pinned: false } as unknown as import('@appubot/protocol').Bot;
/** the reply that asked, as this window last saw it: still being written, its question unanswered */
const asking: Message = {
  id: 'a1', threadId: 't1', role: 'agent', status: 'streaming', via: 'desktop', createdAt: 5, updatedAt: 5,
  parts: [{ type: 'question', questionId: 'q_gone', question: 'What would you like me to focus on first?', options: ['The office', 'My agents'] }],
};
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

let sent: { method: string; params: { text?: string; threadId?: string } }[];

beforeAll(() => { installTranslations(); addTranslations(TRANSLATIONS); });
afterAll(() => setLocale('en'));

beforeEach(() => {
  setLocale('en');
  rpcMock.mockReset();
  rpcMock.mockImplementation(async (method: string, params: { questionId?: string }) => {
    if (method === 'chat.answer') throw new GatewayError('not_found', `Question not found: ${params.questionId}`);
    throw new Error(`unexpected ${method}`);
  });
  resetOutbox();
  sent = [];
  const client = { state: 'connected', call: vi.fn(async (method: string, p: { threadId: string; clientId: string; text: string }) => {
    sent.push({ method, params: p });
    return { userMessage: { id: 'u1', threadId: p.threadId, role: 'user', parts: [{ type: 'text', text: p.text }], status: 'complete', via: 'desktop', clientId: p.clientId, createdAt: 10, updatedAt: 10 }, agentMessageId: 'a2' };
  }) } as unknown as GatewayLike;
  setOutboxLink(null);
  setMacOutboxLink({ onScreen: () => MAC_KEY, ready: () => client, wake: () => undefined });
  setState({ threads: [thread], bots: [bot], toasts: [], convo: {}, selectedBotId: 'b1', selectedThreadId: 't1', threadPick: {} });
  mergeConversation('t1', [asking], { newest: true, hasMore: false });
});

describe('typing into a chat whose question is gone', () => {
  it('sends the words to the bot as a message, with no error', async () => {
    expect(await sendMessage('b1', 't1', 'The office first, please')).toBe(true);
    await flush();
    await vi.waitFor(() => expect(sent).toEqual([expect.objectContaining({ method: 'chat.send', params: expect.objectContaining({ threadId: 't1', text: 'The office first, please' }) })]));
    expect(rpcMock).toHaveBeenCalledWith('chat.answer', expect.objectContaining({ questionId: 'q_gone' }));
    expect(getState().toasts).toEqual([]);
  });
});

describe('an answer picked on the card of a question that is gone', () => {
  it('says the question has closed and where to write, never its id', async () => {
    expect(await answerQuestion('q_gone', 'The office')).toBe(false);
    const toast = getState().toasts.at(-1);
    expect(toast).toMatchObject({ title: 'This question has closed', level: 'error' });
    expect(`${toast?.title} ${toast?.body}`).not.toMatch(/q_|not found/i);
    expect(sent).toEqual([]);
  });

  it('says it in Arabic in the Arabic interface', async () => {
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    expect(await answerQuestion('q_gone', 'The office')).toBe(false);
    expect(getState().toasts.at(-1)).toMatchObject({ title: 'أُغلق هذا السؤال', body: 'لم يعد هناك ما ينتظر هذه الإجابة. اكتبها في مربع المحادثة وستصل إلى الوكيل رسالةً.' });
  });
});

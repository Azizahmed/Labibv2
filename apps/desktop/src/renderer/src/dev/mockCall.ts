/**
 * LABIB, dev-only: a voice call in the mock window, for the call's canvas (features/voice/CallCanvas.tsx).
 *   ?call=1       the call opens in the Conversation tab of the agent on screen (Appu's) (`&approval=0`: no approval waiting, so the canvas is empty)
 *   ?call=cards   …and Appu builds cards while you talk: a table (loading, then filled in), a chart, then an expense
 *                 to approve or reject (its buttons go back to the bot as `chat.ui`, as a real card's do)
 */
import { newId, type Message, type Part } from '@appubot/protocol';
import { cardPart, checkProps } from '@labib/genui';
import { openConversation } from '../features/chat/conversationTab'; // LABIB: the call in its own tab (wave 4)
import { getState } from '../lib/store';
import type { MockGateway } from './MockGateway';
import { IDS } from './mockIds';

export const mockCallOption = (): string | null => (typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('call'));

const card = (id: string, kind: string, props: Record<string, unknown>, status: 'loading' | 'ready' = 'ready', message?: string): Part => {
  const c = status === 'ready' ? checkProps(kind, props) : { ok: true as const, props };
  if (!c.ok) throw new Error(`mock call card ${id}: ${c.error}`);
  return cardPart({ id, kind, status, props: c.props, rev: 1, ...(message ? { message } : {}) }) as unknown as Part;
};

const TABLE = {
  title: 'Team expenses this week', columns: [
    { key: 'who', label: 'Who' }, { key: 'what', label: 'What' }, { key: 'amount', label: 'Amount', format: 'currency', currency: 'SAR' },
  ],
  rows: [
    { who: 'Sara', what: 'Client lunch', amount: 420 },
    { who: 'Omar', what: 'Taxi to the airport', amount: 185 },
    { who: 'Lina', what: 'Team dinner', amount: 1240 },
  ],
  highlight: [2], caption: 'One is over the 1,000 SAR limit.',
};
const CHART = { title: 'By person', kind: 'bar', unit: 'SAR', labels: ['Sara', 'Omar', 'Lina'], series: [{ name: 'This week', values: [420, 185, 1240] }] };
const APPROVAL = {
  title: 'Approve Lina’s team dinner?', subtitle: '1,240 SAR · over the 1,000 SAR limit',
  items: [{ id: 'dinner', title: 'Team dinner · Najd Village', subtitle: 'Tue 25 Nov · 8 people', fields: [{ label: 'Amount', value: '1,240 SAR' }, { label: 'Limit', value: '1,000 SAR' }] }],
  actions: [{ id: 'approve', label: 'Approve', style: 'primary' }, { id: 'reject', label: 'Reject', style: 'danger' }],
};

export function startMockCall(g: MockGateway, how: string): void {
  // the agent on screen, in its Conversation tab (wave 4)
  const botId = getState().selectedBotId ?? IDS.appu;
  void openConversation(botId, { call: true }).then(() => {
    const threadId = getState().voiceMode?.threadId;
    if (threadId && how === 'cards') playCards(g, threadId);
  });
}

function playCards(g: MockGateway, threadId: string): void {
  const now = () => Date.now();
  const userId = newId('m');
  const agentId = newId('m');
  const agent = (): Message => ({ id: agentId, threadId, role: 'agent', parts: [], status: 'streaming', via: 'desktop', createdAt: now(), updatedAt: now() });
  g.later(() => g.addMessage({ id: userId, threadId, role: 'user', parts: [{ type: 'text', text: 'Show me this week’s team expenses.', said: true } as Part], status: 'complete', via: 'desktop', createdAt: now(), updatedAt: now() }), 600);
  g.later(() => g.addMessage(agent()), 900);
  g.later(() => g.setMessagePart(threadId, agentId, 0, card('cmp_call_table', 'table', { title: TABLE.title }, 'loading', 'Reading the expense sheet…')), 1000);
  g.later(() => g.setMessagePart(threadId, agentId, 0, card('cmp_call_table', 'table', TABLE)), 1900);
  g.later(() => g.setMessagePart(threadId, agentId, 1, card('cmp_call_chart', 'chart', CHART)), 2500);
  g.later(() => g.setMessagePart(threadId, agentId, 2, card('cmp_call_approve', 'cards', APPROVAL)), 3100);
}

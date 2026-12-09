/**
 * LABIB, dev-only: a voice call in the mock window, for the call's canvas (features/voice/CallCanvas.tsx).
 *   ?call=1       the call opens in the Conversation tab of the agent on screen (Appu's) (`&approval=0`: no approval waiting, so the canvas is empty)
 *   ?call=cards   …and Appu builds cards while you talk: a table (loading, then filled in), a chart, then an expense
 *                 to approve or reject (its buttons go back to the bot as `chat.ui`, as a real card's do)
 *   ?call=text    …and the voice can't speak Appu's reply (the minutes ran out; `&speech=out|down` for the other
 *                 reasons): the reply is written on the board with why, then a card under it
 */
import { newId, type Message, type Part } from '@appubot/protocol';
import { cardPart, checkProps } from '@labib/genui';
import { openConversation } from '../features/chat/conversationTab'; // LABIB: the call in its own tab (wave 4)
import { getState } from '../lib/store';
import { useVoiceState } from '../features/voice/useVoiceConversation';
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
    if (threadId && how === 'text') playUnspoken(g, threadId);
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

const REPLY_EN = [
  'This week the team spent **1,845 SAR** across three expenses.',
  '\n\n- Sara: client lunch, 420 SAR\n- Omar: taxi to the airport, 185 SAR\n- Lina: team dinner, 1,240 SAR',
  '\n\nLina’s dinner is over the 1,000 SAR limit, so it needs your approval. Shall I send it to you?',
];
const REPLY_AR = [
  'صرف الفريق هذا الأسبوع **1,845 ريالًا** في ثلاثة مصروفات.',
  '\n\n- سارة: غداء مع عميل، 420 ريالًا\n- عمر: سيارة أجرة إلى المطار، 185 ريالًا\n- لينا: عشاء الفريق، 1,240 ريالًا',
  '\n\nعشاء لينا يتجاوز حد 1,000 ريال، فهو يحتاج موافقتك. هل أرسله إليك؟',
];

/** The voice can't speak the reply: it streams onto the board as text, marked as the call's session marks it. */
function playUnspoken(g: MockGateway, threadId: string): void {
  const now = () => Date.now();
  const ar = document.documentElement.lang === 'ar';
  const reply = ar ? REPLY_AR : REPLY_EN;
  const agentId = newId('m');
  const speech = new URLSearchParams(location.search).get('speech');
  const why = speech === 'out' ? 'signed_out' : speech === 'down' ? 'unreachable' : 'allowance';
  g.later(() => g.addMessage({ id: newId('m'), threadId, role: 'user', parts: [{ type: 'text', text: ar ? 'كم صرف الفريق هذا الأسبوع؟' : 'How much did the team spend this week?', said: true } as Part], status: 'complete', via: 'desktop', createdAt: now(), updatedAt: now() }), 600);
  g.later(() => g.addMessage({ id: agentId, threadId, role: 'agent', parts: [], status: 'streaming', via: 'desktop', createdAt: now(), updatedAt: now() }), 900);
  g.later(() => useVoiceState.setState((s) => ({ unspoken: { ...s.unspoken, [agentId]: why } })), 950);
  reply.forEach((_, i) => g.later(() => g.setMessagePart(threadId, agentId, 0, { type: 'text', text: reply.slice(0, i + 1).join('') }), 1000 + i * 500));
  g.later(() => g.setMessagePart(threadId, agentId, 1, card('cmp_call_table', 'table', TABLE)), 2600);
}

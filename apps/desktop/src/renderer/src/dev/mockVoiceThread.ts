// LABIB: whole file. `?thread=voice`: the owner's reference for the chat's look (wave 3 #1, .labib-input/wave3-01.png):
// spoken messages in Arabic and English, each with its waveform over its transcript, the agent's plain replies, the
// first after one tool action ("worked 3.2 sec · 1 tool action ›"), and a date line between two sittings.
import type { Message, Part } from '@appubot/protocol';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const text = (t: string): Part => ({ type: 'text', text: t });

export function voiceThread(threadId: string, now = Date.now()): Message[] {
  const at = now - DAY;
  const msg = (id: string, role: Message['role'], t: number, parts: Part[], extra: Partial<Message> = {}): Message =>
    ({ id, threadId, role, parts, status: 'complete', via: 'desktop', createdAt: t, updatedAt: t, ...extra });
  const spoken = (id: string, t: number, words: string, ms: number): Message => msg(id, 'user', t, [
    { type: 'voice', file: { id: `f_${id}`, name: 'recording.ogg', mimeType: 'audio/ogg', size: 14_000, url: `/files/f_${id}` }, durationMs: ms, kind: 'recording', transcript: words },
    text(words),
  ]);
  return [
    spoken('m_v_1', at, 'وش عندي مهام؟', 4_000),
    msg('m_v_2', 'agent', at + 3_000, [
      { type: 'tool_call', toolCallId: 'tc_v_tasks', title: 'List today’s tasks', kind: 'read', status: 'completed', content: [], locations: [], startedAt: at + 3_400, endedAt: at + 5_600 },
      text('عندك مهمة وحدة: اجتماع مع خالد يوم الجمعة 4 ديسمبر الساعة 7 مساء، ومدته ساعة.'),
    ], { updatedAt: at + 6_200 }),
    spoken('m_v_3', at + 2 * MIN, 'السلام عليكم كيف حالك؟', 3_000),
    msg('m_v_4', 'agent', at + 2 * MIN + 4_000, [text('وعليكم السلام، الحمد لله بخير، وأنت شلونك؟ وش تحتاج اليوم؟')], { updatedAt: at + 2 * MIN + 6_000 }),
    spoken('m_v_5', at + 4 * MIN, 'طيب، حبيبي كيف حالك؟ can we speak', 6_000),
    msg('m_v_6', 'agent', at + 4 * MIN + 4_000, [text('I’m doing well, thank you. Yes, we can talk in English or Arabic, whichever you prefer. What would you like to talk about?')], { updatedAt: at + 4 * MIN + 7_000 }),
    spoken('m_v_7', now - 10 * MIN, 'Assalamu alaikum.', 3_000),
    msg('m_v_8', 'agent', now - 10 * MIN + 3_000, [text('وعليكم السلام ورحمة الله. هلا فيك، وش تحتاج اليوم؟')], { updatedAt: now - 10 * MIN + 5_000 }),
  ];
}

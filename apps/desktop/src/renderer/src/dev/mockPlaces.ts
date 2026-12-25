/**
 * LABIB: `?cloud=running&on=cloud&place=1`: a cloud computer on Starter whose two agents already work. A message to Scout
 * waits for a free place, with one other chat before it (`Thread.place`). `&place=full` is the largest plan, with no larger
 * one to look at. Cancel takes the message back.
 */
import { newId, unreadStop, type Message } from '@appubot/protocol';
import { MOST_AGENTS_AT_ONCE } from '@labib/ui/accountPages';
import type { MockGateway } from './MockGateway';
import { IDS } from './mockIds';

export function seedPlaces(g: MockGateway): void {
  const q = new URLSearchParams(location.search);
  const kind = q.get('place');
  const thread = g.db.threads.find((t) => t.id === IDS.main);
  if (!kind || !thread) return;
  const now = Date.now();
  const at = now - 40_000;
  const ar = document.documentElement.lang.startsWith('ar') || q.get('lang') === 'ar';
  const text = ar ? 'لخّص رسائل اليوم واكتب مسودة رد على المورّد.' : 'Summarise today’s mail and draft a reply to the supplier.';
  const msg: Message = { id: newId('msg'), threadId: thread.id, role: 'user', parts: [{ type: 'text', text }], status: 'complete', via: 'desktop', createdAt: at, updatedAt: at };
  const before = (role: Message['role'], words: string, min: number): Message => ({ id: newId('msg'), threadId: thread.id, role, parts: [{ type: 'text', text: words }], status: 'complete', via: 'desktop', createdAt: at - min * 60_000, updatedAt: at - min * 60_000 });
  g.messages[thread.id] = [
    before('user', ar ? 'هل وصل شيء من المورّد أمس؟' : 'Did anything come from the supplier yesterday?', 9),
    before('agent', ar ? 'نعم، رسالة واحدة: يسأل عن موعد التسليم، ويقترح يوم الأحد.' : 'Yes, one email. They ask about the delivery date and suggest Sunday.', 8),
    msg,
  ];
  Object.assign(thread, { status: 'idle', lastActiveAt: now, place: { since: at, atOnce: kind === 'full' ? MOST_AGENTS_AT_ONCE : 2, ahead: 1, messages: [msg.id] } });
}

/** `chat.cancel` of a message in the line: it stays in the chat as one the agent never read. */
export function mockTakeBack(g: MockGateway, threadId: string, messageId: string): boolean {
  const place = g.thread(threadId).place;
  if (!place?.messages.includes(messageId)) return false;
  const now = Date.now();
  g.addMessage({ id: newId('msg'), threadId, role: 'agent', parts: [], status: 'cancelled', stopReason: unreadStop(messageId), via: 'desktop', createdAt: now, updatedAt: now });
  const messages = place.messages.filter((id) => id !== messageId);
  g.patchThread(threadId, { place: messages.length ? { ...place, messages } : undefined });
  return true;
}

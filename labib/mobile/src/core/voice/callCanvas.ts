/**
 * The call's canvas on the phone (the desktop's features/voice/callCanvas.ts, the same rule): what the bot builds while
 * you talk to it (its cards: tables, charts, option cards with Approve and Reject; its questions and forms; a page; a
 * connector app's line), shown under its face as they are made. Pure: ui/voice/CallCanvas.tsx draws them.
 */
import type { Message } from '@appubot/protocol';
import { blocksOf, type Block } from '../chatView';

export type CanvasBlock = Extract<Block, { kind: 'card' | 'form' | 'question' | 'page' | 'app' }>;
export type CanvasItem = { key: string; messageId: string; block: CanvasBlock; live: boolean } | UnspokenItem;
/**
 * A reply the voice couldn't speak (signed out, the minutes ran out, the voice can't be reached): its whole text,
 * written on the board with why in one line, so the call goes on by reading.
 */
export type UnspokenItem = { key: string; messageId: string; /** the reply's words so far (Markdown) */ reply: string; why: string; live: boolean };
export const isUnspoken = (item: CanvasItem): item is UnspokenItem => 'reply' in item;

/** The words of a reply so far: its text parts, not thoughts, tool calls or plans (call.ts reads the same). */
const replyWords = (m: Message): string => m.parts.flatMap((p) => (p.type === 'text' && p.text.trim() ? [p.text] : [])).join('\n\n');

const SHOWN = new Set<Block['kind']>(['card', 'form', 'question', 'page', 'app']);

/**
 * Where the call begins in a chat: the newest finished message when it started (0 for a new chat). A time from the
 * messages themselves (the computer's clock), not the phone's.
 */
export function callCutoff(messages: readonly Message[]): number {
  let at = 0;
  for (const m of messages) if (m.status !== 'streaming' && m.createdAt > at) at = m.createdAt;
  return at;
}

/**
 * The bot's cards made since the call began, oldest first, so the newest is last. A reply in `unspoken` (its message
 * id, and why the voice didn't speak it) is written out before its cards.
 */
export function canvasItems(messages: readonly Message[], cutoff: number, unspoken: Readonly<Record<string, string>> = {}): CanvasItem[] {
  const out: CanvasItem[] = [];
  for (const m of messages) {
    if (m.role !== 'agent') continue;
    const live = m.status === 'streaming';
    if (!live && m.createdAt <= cutoff) continue;
    const why = unspoken[m.id];
    const reply = why ? replyWords(m) : '';
    if (why && reply.trim()) out.push({ key: `${m.id}:reply`, messageId: m.id, reply, why, live });
    const declined = new Set(m.parts.flatMap((p) => (p.type === 'question' && p.declined ? [p.questionId] : [])));
    for (const b of blocksOf(m.parts)) {
      if (!SHOWN.has(b.kind)) continue;
      const block = b as CanvasBlock;
      // a question no longer open and never answered (declined, or its turn ended) has nothing to show
      if (block.kind === 'question' && !block.question.answered && (!live || declined.has(block.question.id))) continue;
      if (block.kind === 'form' && block.part.answer === undefined && (block.part.declined || !live)) continue;
      out.push({ key: `${m.id}:${block.key}`, messageId: m.id, block, live });
    }
  }
  return out;
}

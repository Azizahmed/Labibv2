/**
 * The call's canvas on the phone (the desktop's features/voice/callCanvas.ts, the same rule): what the bot builds while
 * you talk to it (its cards: tables, charts, option cards with Approve and Reject; its questions and forms; a page; a
 * connector app's line), shown under its face as they are made. Pure: ui/voice/CallCanvas.tsx draws them.
 */
import type { Message } from '@appubot/protocol';
import { blocksOf, type Block } from '../chatView';

export type CanvasBlock = Extract<Block, { kind: 'card' | 'form' | 'question' | 'page' | 'app' }>;
export type CanvasItem = { key: string; messageId: string; block: CanvasBlock; live: boolean };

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

/** The bot's cards made since the call began, oldest first, so the newest is last. */
export function canvasItems(messages: readonly Message[], cutoff: number): CanvasItem[] {
  const out: CanvasItem[] = [];
  for (const m of messages) {
    if (m.role !== 'agent') continue;
    const live = m.status === 'streaming';
    if (!live && m.createdAt <= cutoff) continue;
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

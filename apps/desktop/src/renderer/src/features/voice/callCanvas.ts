// LABIB: the call's canvas: what the bot builds while you talk to it (its cards: tables, charts, option cards with
// Approve and Reject, A2UI layouts; a connector app's own view; a page; its questions and forms), shown under its orb
// as they are made. Pure: CallCanvas.tsx draws them with the chat's own components.
import type { Message, Part } from '@appubot/protocol';
import { replyText } from './replyText';

/** The parts the canvas shows: the ones the chat draws as a card. */
export type CanvasPart = Extract<Part, { type: 'component' | 'app' | 'page' | 'question' }>;

export type CanvasItem = {
  /** stable across updates: the part's own id, else its message and place */
  key: string;
  messageId: string;
  part: CanvasPart;
  /** the turn still runs (a question takes an answer only then) */
  live: boolean;
} | UnspokenItem;

/**
 * A reply the voice couldn't speak (signed out, the minutes ran out, the voice can't be reached): its whole text,
 * written on the board with why in one line, so the call goes on by reading.
 */
export type UnspokenItem = {
  key: string;
  messageId: string;
  /** the reply's words so far (Markdown), growing while it streams */
  reply: string;
  /** why it isn't spoken (`VoiceSpeechWhy`) */
  why: string;
  live: boolean;
};

export const isUnspoken = (item: CanvasItem): item is UnspokenItem => 'reply' in item;

const CARD_TYPES = new Set<Part['type']>(['component', 'app', 'page', 'question']);
const isCard = (p: Part): p is CanvasPart => CARD_TYPES.has(p.type);

/**
 * Where the call begins in a chat: the newest finished message when it started (its `createdAt`; 0 for a new chat).
 * What comes after it, and a turn that was still running, is the call's. A time from the messages themselves, not this
 * screen's clock, so a computer whose clock differs (another computer on screen) draws the same line.
 */
export function callCutoff(messages: readonly Message[]): number {
  let at = 0;
  for (const m of messages) if (m.status !== 'streaming' && m.createdAt > at) at = m.createdAt;
  return at;
}

const keyOf = (messageId: string, p: CanvasPart, i: number): string =>
  p.type === 'component' ? `c:${p.id}` : p.type === 'question' ? `q:${p.questionId}` : p.type === 'app' ? `a:${p.appId}:${messageId}:${i}` : `p:${messageId}:${i}`;

/**
 * The bot's cards made since the call began (`callCutoff`), oldest first, so the newest is last. A reply in `unspoken`
 * (its message id, and why the voice didn't speak it) is written out before its cards.
 */
export function canvasItems(messages: readonly Message[], cutoff: number, unspoken: Readonly<Record<string, string>> = {}): CanvasItem[] {
  const out: CanvasItem[] = [];
  for (const m of messages) {
    if (m.role !== 'agent') continue;
    const live = m.status === 'streaming';
    if (!live && m.createdAt <= cutoff) continue;
    const why = unspoken[m.id];
    const reply = why ? replyText(m) : '';
    if (why && reply.trim()) out.push({ key: `r:${m.id}`, messageId: m.id, reply, why, live });
    m.parts.forEach((p, i) => {
      if (!isCard(p)) return;
      // a question that is no longer open and was never answered (declined, or its turn ended) has nothing to show
      if (p.type === 'question' && p.answer === undefined && (p.declined || !live)) return;
      out.push({ key: keyOf(m.id, p, i), messageId: m.id, part: p, live });
    });
  }
  return out;
}

// LABIB: a reply's words, on their own so the call board (callCanvas.ts, pure) and voice mode read them the same way.
import type { Message } from '@appubot/protocol';

/** The words of a reply so far: its text parts, not thoughts, tool calls or plans. */
export function replyText(m: Message): string {
  return m.parts.flatMap((p) => (p.type === 'text' && p.text.trim() ? [p.text] : [])).join('\n\n');
}

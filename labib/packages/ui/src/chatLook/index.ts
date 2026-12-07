/**
 * The chat's look of wave 3 (owner's reference wave3-01/02): an agent's reply reads as plain text under a line with its
 * picture, its name and what the turn took ("worked 3.2 sec · 1 tool action ›"), and each chat's header carries the
 * agent's (or team's) picture, name and role line with a row of icon buttons. What's here has no React: the words, and
 * which replies start a group (a new line over them).
 */
import { formatDuration, t, tn, type TurnHeader } from '@appubot/chat-core';
import { turnHeaderWords } from '../appWords';

export { CHAT_LOOK_AR, CHAT_LOOK_EN } from './strings';

const UNIT: Record<string, string> = { d: 'labib.chatLook.day', h: 'labib.chatLook.hr', m: 'labib.chatLook.min', s: 'labib.chatLook.sec' };

/**
 * A settled span as the reply's line says it: chat-core's `formatDuration` ("4.2s", "1m 3s") with its units as words,
 * "3.2 sec", "1 min 3 sec", «3.2 ث»; under a second, "under a second".
 */
export function spanWords(ms: number): string {
  const text = formatDuration(ms);
  if (/^\d+ms$/.test(text)) return t('labib.chatLook.underSecond');
  return text.replace(/(\d+(?:\.\d+)?)([dhms])\b/g, (_, n: string, u: string) => `${n} ${t(UNIT[u]!)}`);
}

/**
 * The muted line over a settled reply: how long the turn took ("worked 3.2 sec"; a turn stopped or cut off says so,
 * `turnHeaderWords`, without its reason: the failure card under the reply says it), then how many tool actions it ran when it ran any ("· 1 tool action").
 */
export function replyMetaWords(h: TurnHeader, ms: number | null, tools: number): string {
  const head = h.outcome === 'completed'
    ? (ms !== null && Number.isFinite(ms) && ms >= 0 ? t('labib.chatLook.worked', { time: spanWords(ms) }) : '')
    : turnHeaderWords({ ...h, reason: null }); // why it stopped is the failure card's to say, under the reply
  const count = tools > 0 ? tn('labib.chatLook.tools', tools) : '';
  return [head, count].filter(Boolean).join(' · ');
}

/** Who wrote a row, for grouping replies: the person, or an agent by its id (none: the chat's own agent). */
export type RowAuthor = { role: 'user' } | { role: 'agent'; botId?: string } | null;

/**
 * Which rows start a run of one agent's replies, so its picture and name go over them: the chat's first reply, and
 * any reply from another agent than the reply before it (a task handed to another agent answers in its name). The
 * person's messages between two replies of the same agent don't start a new run: a chat with one agent names it once,
 * as the owner's reference does, and a reply that ran tools still carries its own line ("worked … · 1 tool action").
 */
export function replyGroupHeads(rows: readonly RowAuthor[]): boolean[] {
  let last: string | null = null;
  return rows.map((row) => {
    if (row?.role !== 'agent') return false;
    const who = row.botId ?? '';
    const head = last !== who;
    last = who;
    return head;
  });
}

/**
 * The chat's look of wave 3 (owner's reference wave3-01/02): an agent's reply reads as plain text under a line with its
 * picture, its name and what the turn ran ("1 tool action ›"), and each chat's header carries the
 * agent's (or team's) picture, name and role line with a row of icon buttons. What's here has no React: the words, and
 * which replies start a group (a new line over them).
 */
import { tn, type TurnOutcome } from '@appubot/chat-core';
import { turnHeaderWords } from '../appWords';

export { CHAT_LOOK_AR, CHAT_LOOK_EN } from './strings';
export * from './room';

/**
 * The muted line over a settled reply: how many tool actions the turn ran, when it ran any ("1 tool action"); a turn
 * stopped or cut off says so first, without why (the failure card under the reply says that). Never how long it took
 * (the owner, 2027-01-02: no seconds in the chat).
 */
export function replyMetaWords(outcome: TurnOutcome, tools: number): string {
  const head = outcome === 'completed' ? '' : turnHeaderWords({ outcome, elapsed: null, reason: null });
  const count = tools > 0 ? tn('labib.chatLook.tools', tools) : '';
  return [head, count].filter(Boolean).join(' · ');
}

/** Who wrote a row, for grouping replies: the person, or an agent by its id (none: the chat's own agent). */
export type RowAuthor = { role: 'user' } | { role: 'agent'; botId?: string } | null;

/**
 * Which rows start a run of one agent's replies, so its picture and name go over them: the first reply after each of the
 * person's messages (owner, 2026-12-28: every answer says whose it is), and any reply from another agent than the reply
 * before it (a task handed to another agent answers in its name).
 */
export function replyGroupHeads(rows: readonly RowAuthor[]): boolean[] {
  let last: string | null = null;
  return rows.map((row) => {
    if (row?.role === 'user') last = null;
    if (row?.role !== 'agent') return false;
    const who = row.botId ?? '';
    const head = last !== who;
    last = who;
    return head;
  });
}

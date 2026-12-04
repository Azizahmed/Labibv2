/**
 * Where a new notice goes in the window's deck (Toaster). A quick notice (no buttons, not an error, nothing running or
 * counting down) from the same source as one on screen takes that card's place, keeping its id so the card changes
 * where it is rather than a second one piling up; it comes to the front, so the change is seen. Errors and notices
 * with buttons always stand on their own.
 */

export interface NoticeLike {
  id: string;
  title: string;
  level: 'info' | 'success' | 'warning' | 'error';
  ts: number;
  source?: string;
  threadId?: string;
  groupId?: string;
  agentId?: string;
  sticky?: boolean;
  busy?: boolean;
  actions?: readonly unknown[];
  countdown?: unknown;
}

/** how many notices the deck holds at most (the oldest leave first) */
export const NOTICES_MAX = 5;

/** A notice that may take another's place, or give its own up. */
export function isQuick(n: NoticeLike): boolean {
  return n.level !== 'error' && !n.actions?.length && !n.sticky && !n.busy && !n.countdown;
}

/** Where a notice comes from: what it says so, else its chat, room or agent, else the very words it says. */
export function sourceOf(n: Pick<NoticeLike, 'source' | 'threadId' | 'groupId' | 'agentId' | 'title'>): string {
  if (n.source) return n.source;
  if (n.threadId) return `thread:${n.threadId}`;
  if (n.groupId) return `group:${n.groupId}`;
  if (n.agentId) return `agent:${n.agentId}`;
  return `title:${n.title}`;
}

/** The deck with `next` in it, and the id it has there (the card it took over, when it took one over). */
export function placeNotice<T extends NoticeLike>(list: readonly T[], next: T, max = NOTICES_MAX): { list: T[]; id: string } {
  // the same notice again (an id given by its maker): it is renewed and comes to the front
  if (list.some((x) => x.id === next.id)) return { list: [...list.filter((x) => x.id !== next.id), next].slice(-max), id: next.id };
  if (isQuick(next)) {
    const src = sourceOf(next);
    const same = list.find((x) => isQuick(x) && sourceOf(x) === src);
    if (same) {
      const taken = { ...next, id: same.id };
      return { list: [...list.filter((x) => x.id !== same.id), taken].slice(-max), id: same.id };
    }
  }
  return { list: [...list, next].slice(-max), id: next.id };
}

/** What a screen reader hears of a notice: its title and its line. */
export function announcement(n: { title: string; body?: string }): string {
  return n.body ? `${n.title}. ${n.body}` : n.title;
}

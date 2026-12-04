/**
 * A bot's outward actions (sending, posting, paying, deleting in the person's accounts) counting down on the computer
 * with Undo (labib/packages/outward). The phone shows each one as the desktop does: who is about to do what, the
 * seconds left and Undo; then, for a moment, what became of it. Each phone counts down on its own clock from when it
 * heard of it (`leftMs`), so a phone's clock being off doesn't matter.
 */
import type { EventPayload } from '@appubot/protocol';
import { actionLabel } from '@labib/outward';
import type { MessageKey, Params } from './i18n';

type Hold = EventPayload<'outward.pending'>;
type Settled = EventPayload<'outward.settled'>;

export interface OutwardItem extends Hold {
  /** when it goes, on this phone's clock */
  endsAt: number;
  outcome?: Settled['outcome'] | 'tooLate';
  /** Undo sent, its answer not back yet */
  undoing?: boolean;
}

/** How long what became of it stays on screen before the card goes. */
export const OUTWARD_RESULT_MS = 4000;

export function heard(h: Hold, now: number): OutwardItem {
  return { ...h, endsAt: now + h.leftMs };
}

export function settle(list: readonly OutwardItem[], s: Settled): OutwardItem[] {
  return list.map((x) => (x.id === s.id ? { ...x, outcome: s.outcome, undoing: false } : x));
}

/** Seconds left, rounded up so it never shows 0 while it still waits, and how full the bar is. */
export function left(item: Pick<OutwardItem, 'endsAt' | 'delayMs'>, now: number): { seconds: number; share: number } {
  const ms = Math.max(0, item.endsAt - now);
  return { seconds: Math.ceil(ms / 1000), share: item.delayMs > 0 ? Math.min(1, ms / item.delayMs) : 0 };
}

export interface OutwardView {
  title: { key: MessageKey; params: Params };
  /** what it runs, in the person's language (`Gmail · send email`, `Gmail · إرسال بريد إلكتروني`) */
  what: string;
  counting: boolean;
}

/**
 * What it runs, as the person reads it: in Arabic from its parts (labib/packages/outward `actionLabel`, the words the
 * computer's notices use too); in English, and from a computer too old to send the parts, the computer's own words.
 */
export function holdWhat(item: Pick<Hold, 'labels' | 'actions'>, lang: 'ar' | 'en'): string {
  return lang === 'ar' && item.actions?.length ? item.actions.map((a) => actionLabel(a, 'ar')).join('، ') : item.labels.join(', ');
}

/** The card's words: "<bot> is about to send" while it counts, then Sent / Undone / Stopped / didn't go through. */
export function outwardView(item: OutwardItem, botName: string | undefined, lang: 'ar' | 'en' = 'en'): OutwardView {
  const what = holdWhat(item, lang);
  switch (item.outcome) {
    case undefined: return { title: { key: `outward.pending.${item.kind}` as MessageKey, params: { bot: botName || '' } }, what, counting: true };
    case 'done': return { title: { key: `outward.done.${item.kind}` as MessageKey, params: {} }, what, counting: false };
    case 'failed': return { title: { key: 'outward.failed', params: {} }, what, counting: false };
    case 'undone': return { title: { key: 'outward.undone', params: {} }, what: '', counting: false };
    case 'stopped': return { title: { key: 'outward.stopped', params: {} }, what, counting: false };
    case 'tooLate': return { title: { key: 'outward.tooLate', params: {} }, what, counting: false };
  }
}

/** The line under "Undone": what didn't happen. */
export const undoneLine = (item: Pick<OutwardItem, 'kind'>): MessageKey => `outward.undone.${item.kind}` as MessageKey;

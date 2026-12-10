/**
 * A bot's outward action on the window's notices (labib/packages/outward): while the core counts down, a card with
 * the bot's face, what it is about to do, the seconds left and Undo; when it settles, the same card says what became
 * of it (sent, undone, stopped, failed). The window hands in its notice store and its gateway (`OutwardNoticesHost`).
 */
import { getLocale, t } from '@appubot/chat-core';
import { OutwardHoldSchema, type EventPayload } from '@appubot/protocol';
import { actionLabel } from '@labib/outward';

type Hold = EventPayload<'outward.pending'>;
type Settled = EventPayload<'outward.settled'>;

export interface OutwardNotice {
  title: string;
  body?: string;
  level: 'info' | 'success' | 'warning' | 'error';
  threadId?: string;
  sticky?: boolean;
  busy?: boolean;
  /** when it goes (this device's clock) and the whole wait: the bar and the seconds left */
  countdown?: { endsAt: number; totalMs: number };
  actions?: { label: string; onClick: () => void; primary?: boolean }[];
  onClose?: () => void;
}

export interface OutwardNoticesHost {
  push(id: string, n: OutwardNotice): void;
  /** changes the card where it is; false when it is gone */
  update(id: string, n: OutwardNotice): boolean;
  /** the person's Undo through the gateway: whether it was still counting down */
  undo(holdId: string): Promise<boolean>;
  botName(botId: string): string | undefined;
  now?: () => number;
}

export const outwardNoticeId = (holdId: string): string => `outward:${holdId}`;

/**
 * What it runs, as the person reads it: in Arabic from its parts (`Gmail · إرسال بريد إلكتروني`, labib/packages/outward
 * `actionLabel`); in English, and from a computer too old to send the parts, the core's own words (`Gmail · send email`).
 */
export function holdLabels(h: Pick<Hold, 'labels' | 'actions'>, lang: string = getLocale()): string[] {
  return lang === 'ar' && h.actions?.length ? h.actions.map((a) => actionLabel(a, 'ar')) : h.labels;
}

/** Arabic lists take its own comma. */
const listComma = (): string => (getLocale() === 'ar' ? '، ' : ', ');

/** Seconds left, rounded up, so it never shows 0 while it still waits. */
export function secondsLeft(endsAt: number, now: number): number {
  return Math.max(0, Math.ceil((endsAt - now) / 1000));
}

/** The countdown's card. Neither ✕ nor a swipe takes it away (the Toaster keeps a counting card): Undo must stay. */
export function pendingNotice(h: Hold, botName: string | undefined, now: number, onUndo: () => void): OutwardNotice {
  return {
    title: t(`labib.outward.pending.${h.kind}`, { bot: botName || t('labib.outward.aBot') }),
    body: holdLabels(h).join(listComma()),
    level: 'info',
    threadId: h.threadId,
    sticky: true,
    busy: false,
    countdown: { endsAt: now + h.leftMs, totalMs: h.delayMs },
    actions: [{ label: t('labib.outward.undo'), primary: true, onClick: onUndo }],
  };
}

/** What became of it, in the same card. An error stays until closed; the rest go on their usual timer. */
export function settledNotice(s: Settled, labels: readonly string[] | undefined): OutwardNotice {
  const what = labels?.length ? labels.join(listComma()) : undefined;
  const base = { threadId: s.threadId, sticky: false, busy: false, countdown: undefined, actions: undefined } as const;
  switch (s.outcome) {
    case 'done': return { ...base, title: t(`labib.outward.done.${s.kind}`), body: what, level: 'success' };
    case 'failed': return { ...base, title: t('labib.outward.failed'), body: what, level: 'error' };
    case 'undone': return { ...base, title: t('labib.outward.undone'), body: t(`labib.outward.undone.${s.kind}`), level: 'info' };
    case 'stopped': return { ...base, title: t('labib.outward.stopped'), body: what, level: 'info' };
  }
}

/**
 * A computer's answer to `outward.list`, read as the protocol writes it before anything is shown from it. The window
 * talks to computers of other versions (a cloud computer on an older or newer image), and a packaged core never checks
 * what it answers, so the answer is checked here: each hold that fits `OutwardHoldSchema` is kept, one that doesn't is
 * left out, and an answer with no list of holds (`{}`) has none. The network hold counts as on only when said so.
 */
export function heldNow(answer: unknown): { items: Hold[]; netHold: boolean } {
  const a = (answer && typeof answer === 'object' ? answer : {}) as { items?: unknown; netHold?: unknown };
  const items: Hold[] = [];
  for (const x of Array.isArray(a.items) ? a.items : []) {
    const hold = OutwardHoldSchema.safeParse(x);
    if (hold.success) items.push(hold.data);
  }
  return { items, netHold: a.netHold === true };
}

export interface OutwardNotices {
  pending(h: Hold): void;
  settled(s: Settled): void;
  /** the ones still counting down on the computer (`outward.list`, on connecting), shown again with what is left */
  resume(items: readonly Hold[]): void;
}

export function createOutwardNotices(host: OutwardNoticesHost): OutwardNotices {
  const now = host.now ?? Date.now;
  const labels = new Map<string, string[]>();
  const show = (h: Hold) => {
    labels.set(h.id, holdLabels(h));
    const id = outwardNoticeId(h.id);
    const undo = () => {
      // the spinner holds the card until the computer says how it ended (`outward.settled`)
      host.update(id, { ...pendingNotice(h, host.botName(h.botId), now(), undo), busy: true, countdown: undefined });
      void host.undo(h.id).then(
        (undone) => { if (!undone) host.update(id, { ...settledNotice({ ...h, outcome: 'done' }, holdLabels(h)), title: t('labib.outward.tooLate') }); },
        // the gateway didn't answer: Undo is offered again while there is time
        () => { if (now() < endsAt) { const at = now(); host.update(id, pendingNotice({ ...h, leftMs: endsAt - at }, host.botName(h.botId), at, undo)); } },
      );
    };
    const card = pendingNotice(h, host.botName(h.botId), now(), undo);
    const endsAt = card.countdown!.endsAt;
    if (!host.update(id, card)) host.push(id, card);
  };
  return {
    pending: show,
    settled(s) {
      const id = outwardNoticeId(s.id);
      const card = settledNotice(s, labels.get(s.id));
      labels.delete(s.id);
      if (!host.update(id, card)) host.push(id, card);
    },
    resume(items) {
      for (const h of items) show(h);
    },
  };
}

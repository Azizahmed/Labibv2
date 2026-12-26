import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import { installTranslations } from '../src/i18n';
import {
  announcement, closesOnOpen, Countdown, FullAccessNote, createOutwardNotices, heldNow, setNetHold, deckFocus, isNoticeShortcut, isQuick, outwardNoticeId, placeNotice, secondsLeft, sourceOf,
  undoChoices, undoLabel, type NoticeLike, type OutwardNotice,
} from '../src/notices';

beforeAll(() => {
  installTranslations();
  addTranslations(TRANSLATIONS);
});
afterEach(() => { setLocale('en'); });
/** Labib's Arabic joins the table once Arabic is picked (i18n.ts) */
async function arabic(): Promise<void> {
  setLocale('ar');
  await vi.waitFor(() => expect(t('labib.outward.undo')).toBe('تراجع'));
}

const n = (over: Partial<NoticeLike> & { id: string }): NoticeLike => ({ title: 'Saved', level: 'success', ts: 1, ...over });

describe('one notice updates in place', () => {
  it('lets a quick notice from the same source take the card on screen, keeping its id', () => {
    const list = [n({ id: 'a', threadId: 't1', title: 'Appu replied' }), n({ id: 'b', title: 'Copied' })];
    const r = placeNotice(list, n({ id: 'c', threadId: 't1', title: 'Appu replied again', ts: 2 }));
    expect(r.id).toBe('a');
    expect(r.list.map((x) => [x.id, x.title])).toEqual([['b', 'Copied'], ['a', 'Appu replied again']]);
  });

  it('keeps errors and notices with buttons on their own', () => {
    const list = [n({ id: 'a', threadId: 't1' })];
    expect(placeNotice(list, n({ id: 'e', threadId: 't1', level: 'error' })).list).toHaveLength(2);
    expect(placeNotice(list, n({ id: 'x', threadId: 't1', actions: [{}] })).list).toHaveLength(2);
    // nor does a quick one take over an error, or a countdown
    expect(placeNotice([n({ id: 'e', threadId: 't1', level: 'error' })], n({ id: 'q', threadId: 't1' })).list).toHaveLength(2);
    expect(placeNotice([n({ id: 'o', threadId: 't1', countdown: {} })], n({ id: 'q', threadId: 't1' })).list).toHaveLength(2);
  });

  it('reads the source from what the notice says, else its chat, room, agent or words', () => {
    expect(sourceOf({ source: 'voice', threadId: 't', title: 'x' })).toBe('voice');
    expect(sourceOf({ threadId: 't', title: 'x' })).toBe('thread:t');
    expect(sourceOf({ groupId: 'g', title: 'x' })).toBe('group:g');
    expect(sourceOf({ agentId: 'codex', title: 'x' })).toBe('agent:codex');
    expect(sourceOf({ title: 'Copied' })).toBe('title:Copied');
    // the same words twice: one card
    expect(placeNotice([n({ id: 'a', title: 'Copied' })], n({ id: 'b', title: 'Copied' })).list).toHaveLength(1);
    expect(isQuick(n({ id: 'a', busy: true }))).toBe(false);
  });

  it('renews a notice given again by its id at the front, and holds five at most', () => {
    const list = [n({ id: 'a', title: 'one' }), n({ id: 'b', title: 'two', level: 'error' })];
    expect(placeNotice(list, n({ id: 'a', title: 'one, again', level: 'warning' })).list.map((x) => x.id)).toEqual(['b', 'a']);
    let deck: NoticeLike[] = [];
    for (let i = 0; i < 7; i++) deck = placeNotice(deck, n({ id: `e${i}`, level: 'error' })).list;
    expect(deck.map((x) => x.id)).toEqual(['e2', 'e3', 'e4', 'e5', 'e6']);
  });
});

describe('a bot’s outward action on the notices', () => {
  const hold = { id: 'h1', threadId: 't1', botId: 'b1', kind: 'send' as const, tools: ['GMAIL_SEND_EMAIL'], labels: ['Gmail · send email'], createdAt: 0, delayMs: 8000, leftMs: 8000 };

  function host(undone = true) {
    const cards = new Map<string, OutwardNotice>();
    const h = {
      cards,
      push: vi.fn((id: string, c: OutwardNotice) => { cards.set(id, c); }),
      update: vi.fn((id: string, c: OutwardNotice) => { if (!cards.has(id)) return false; cards.set(id, c); return true; }),
      undo: vi.fn(async () => undone),
      botName: () => 'Rasikh',
      now: () => 1000,
    };
    return h;
  }

  it('counts down with Undo, then turns into what became of it in the same card', () => {
    const h = host();
    const o = createOutwardNotices(h);
    o.pending(hold);
    const card = h.cards.get(outwardNoticeId('h1'))!;
    expect(card).toMatchObject({ title: 'Rasikh is about to send', body: 'Gmail · send email', sticky: true, threadId: 't1', countdown: { endsAt: 9000, totalMs: 8000 } });
    expect(card.actions!.map((a) => a.label)).toEqual(['Undo']);
    o.settled({ id: 'h1', threadId: 't1', botId: 'b1', kind: 'send', outcome: 'done' });
    expect(h.push).toHaveBeenCalledOnce();
    expect(h.cards.get(outwardNoticeId('h1'))).toMatchObject({ title: 'Sent', body: 'Gmail · send email', level: 'success', sticky: false, countdown: undefined, actions: undefined });
  });

  it('sends Undo to the computer and says when it was too late', async () => {
    const h = host(false);
    const o = createOutwardNotices(h);
    o.pending(hold);
    h.cards.get(outwardNoticeId('h1'))!.actions![0]!.onClick();
    expect(h.undo).toHaveBeenCalledWith('h1');
    expect(h.cards.get(outwardNoticeId('h1'))).toMatchObject({ busy: true });
    await Promise.resolve();
    await Promise.resolve();
    expect(h.cards.get(outwardNoticeId('h1'))!.title).toBe('Too late to undo: it has already gone');
  });

  it('says what an Undo kept from happening, in Arabic too', async () => {
    await arabic();
    const h = host();
    const o = createOutwardNotices(h);
    o.pending({ ...hold, kind: 'pay' });
    expect(h.cards.get(outwardNoticeId('h1'))!.title).toBe('Rasikh على وشك الدفع');
    expect(h.cards.get(outwardNoticeId('h1'))!.actions![0]!.label).toBe('تراجع');
    o.settled({ id: 'h1', threadId: 't1', botId: 'b1', kind: 'pay', outcome: 'undone' });
    expect(h.cards.get(outwardNoticeId('h1'))).toMatchObject({ title: 'أُلغي', body: 'لم يُدفع شيء.' });
  });

  it('says what it runs in Arabic from its parts, and keeps the computer’s words from an older one', async () => {
    await arabic();
    const h = host();
    const o = createOutwardNotices(h);
    const parts = { ...hold, tools: ['GMAIL_SEND_EMAIL', 'telegram:send_message'], labels: ['Gmail · send email', 'Telegram · send message (Sales team)'], actions: [{ app: 'Gmail', verb: 'send', object: 'email' }, { app: 'Telegram', verb: 'send', object: 'message', to: 'Sales team' }] };
    o.pending(parts);
    const plain = (x?: string) => x?.replace(/\u2068|\u2069/g, '');
    expect(plain(h.cards.get(outwardNoticeId('h1'))!.body)).toBe('Gmail · إرسال بريد إلكتروني، Telegram · إرسال رسالة (Sales team)');
    o.settled({ id: 'h1', threadId: 't1', botId: 'b1', kind: 'send', outcome: 'done' });
    expect(plain(h.cards.get(outwardNoticeId('h1'))!.body)).toBe('Gmail · إرسال بريد إلكتروني، Telegram · إرسال رسالة (Sales team)');
    // a computer from before the parts: its English words
    o.pending({ ...hold, id: 'h2' });
    expect(h.cards.get(outwardNoticeId('h2'))!.body).toBe('Gmail · send email');
    setLocale('en');
    o.pending({ ...parts, id: 'h3' });
    expect(h.cards.get(outwardNoticeId('h3'))!.body).toBe('Gmail · send email, Telegram · send message (Sales team)');
  });

  it('keeps a failed one as an error, and shows again what was counting down on connecting', () => {
    const h = host();
    const o = createOutwardNotices(h);
    o.resume([{ ...hold, leftMs: 3000 }]);
    expect(h.cards.get(outwardNoticeId('h1'))!.countdown).toEqual({ endsAt: 4000, totalMs: 8000 });
    o.settled({ id: 'h1', threadId: 't1', botId: 'b1', kind: 'send', outcome: 'failed' });
    expect(h.cards.get(outwardNoticeId('h1'))).toMatchObject({ level: 'error', title: 'It didn’t go through' });
  });

  it('reads a computer’s list of what is counting down as the protocol writes it, whatever the computer answered', () => {
    const one = { ...hold, leftMs: 3000 };
    expect(heldNow({ items: [one], netHold: true })).toEqual({ items: [one], netHold: true });
    expect(heldNow({ items: [] })).toEqual({ items: [], netHold: false });
    // an answer with no list (a computer of another version, a fake that answers {} to everything): nothing is held
    for (const odd of [{}, null, undefined, 'ok', 7, { items: null }, { items: 'none' }, { items: {} }]) expect(heldNow(odd), JSON.stringify(odd)).toEqual({ items: [], netHold: false });
    // a hold that doesn't fit is left out; the ones that do are still shown
    expect(heldNow({ items: [{ id: 'x' }, null, one, { ...one, id: 'h9', kind: 'teleport' }], netHold: 'yes' })).toEqual({ items: [one], netHold: false });
    // and resuming from any of them never throws
    const h = host();
    const o = createOutwardNotices(h);
    expect(() => o.resume(heldNow({}).items)).not.toThrow();
    expect(h.cards.size).toBe(0);
    o.resume(heldNow({ items: [one, { nonsense: true }] }).items);
    expect([...h.cards.keys()]).toEqual([outwardNoticeId('h1')]);
  });

  it('rounds the seconds left up', () => {
    expect(secondsLeft(8000, 0)).toBe(8);
    expect(secondsLeft(8000, 7999)).toBe(1);
    expect(secondsLeft(8000, 9000)).toBe(0);
  });
});

describe('the countdown bar', () => {
  it('fills from the line’s start edge, so it reads right to left in Arabic, with the seconds left for screen readers', async () => {
    const html = renderToStaticMarkup(<Countdown endsAt={5000} totalMs={8000} now={() => 1000} />);
    expect(html).toContain('inset-inline-start:0');
    expect(html).toContain('width:50%');
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="4"');
    expect(html).toContain('Seconds left to undo: 4');
    await arabic();
    expect(renderToStaticMarkup(<Countdown endsAt={5000} totalMs={8000} now={() => 1000} />)).toContain('4 ث');
  });
});

describe('notices for the keyboard and screen readers', () => {
  it('takes Alt+T whatever the keyboard types for T', () => {
    expect(isNoticeShortcut({ altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, code: 'KeyT' })).toBe(true);
    expect(isNoticeShortcut({ altKey: true, ctrlKey: true, metaKey: false, shiftKey: false, code: 'KeyT' })).toBe(false);
    expect(isNoticeShortcut({ altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, code: 'KeyT' })).toBe(false);
  });

  it('reads a notice as its title and its line', () => {
    expect(announcement({ title: 'Sent', body: 'Gmail · send email' })).toBe('Sent. Gmail · send email');
    expect(announcement({ title: 'Copied' })).toBe('Copied');
  });
});

describe('the Undo setting', () => {
  it('offers the usual lengths and the one saved, in both languages', async () => {
    expect(undoChoices(8)).toEqual([3, 5, 8, 10, 15, 30]);
    expect(undoChoices(12)).toEqual([3, 5, 8, 10, 12, 15, 30]);
    expect(undoLabel(8)).toBe('8 seconds');
    expect(undoLabel(12)).toBe('12 s');
    await arabic();
    expect(undoLabel(8)).toBe('8 ثوان');
    expect(undoLabel(30)).toBe('30 ثانية');
  });
});

describe('the deck answers a click and focus without losing a countdown', () => {
  it('opens a counting-down notice’s chat and keeps its card, so Undo stays in sight', () => {
    expect(closesOnOpen({ countdown: { endsAt: 9000, totalMs: 8000 } })).toBe(false);
    // once it has settled (or any other notice), opening it closes it as before
    expect(closesOnOpen({})).toBe(true);
    expect(closesOnOpen({ countdown: undefined })).toBe(true);
  });

  it('lets go of the deck when the focused Undo goes with its card, so later notices time out again', () => {
    let held = deckFocus(false, { type: 'in', keyboard: true });
    expect(held).toBe(true);
    // Undo turned busy: React removed the focused button, and no focusout came
    held = deckFocus(held, { type: 'changed', inside: false });
    expect(held).toBe(false);
    // focus still on a card in the deck: it holds
    expect(deckFocus(true, { type: 'changed', inside: true })).toBe(true);
  });

  it('holds the deck for keyboard focus only, not a click’s', () => {
    expect(deckFocus(false, { type: 'in', keyboard: false })).toBe(false);
    expect(deckFocus(true, { type: 'out', inside: true })).toBe(true);
    expect(deckFocus(true, { type: 'out', inside: false })).toBe(false);
    expect(deckFocus(true, { type: 'escape' })).toBe(false);
    expect(deckFocus(true, { type: 'empty' })).toBe(false);
  });
});

describe('the Full access warning', () => {
  const draw = (o: Parameters<typeof FullAccessNote>[0]) => renderToStaticMarkup(<FullAccessNote {...o} />);

  it('names the engine and what keeps the countdown, with the window’s own name for an added agent', () => {
    setLocale('en');
    expect(draw({ providerId: 'grok', full: true })).toContain('No countdown for ⁨Grok⁩’s commands');
    expect(draw({ providerId: 'codex@work', full: true, engine: 'Codex (work)' })).toContain('⁨Codex (work)⁩’s commands');
    expect(draw({ providerId: 'my-agent', full: true })).toContain('No countdown for ⁨this engine⁩’s commands');
  });

  it('is one line in the permission menu, and nothing for a held engine or Approve for me', () => {
    setLocale('en');
    expect(draw({ providerId: 'cursor', full: true, short: true })).toBe('<span dir="auto" class="lb-full-access-short">No countdown: its commands and scripts can send, post, pay or delete at once.</span>');
    expect(draw({ providerId: 'claude-code', full: true })).toBe('');
    expect(draw({ providerId: 'opencode', full: true, short: true })).toBe('');
    expect(draw({ providerId: 'codex', full: false })).toBe('');
  });

  it('reads in Arabic', async () => {
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    expect(draw({ providerId: 'copilot', full: true })).toContain('أوامر ⁨GitHub Copilot⁩ لا تنتظر العدّ التنازلي');
    expect(draw({ providerId: 'copilot', full: true, short: true })).toContain('بلا مهلة للتراجع');
    expect(draw({ providerId: 'x', full: true })).toContain('⁨هذه المنصة⁩');
    setLocale('en');
  });

  it('is softer on a computer that holds its agents’ network sends: what is held, and what still runs at once', async () => {
    setLocale('en');
    setNetHold(true);
    try {
      const body = draw({ providerId: 'codex', full: true });
      expect(body).toContain('Some of ⁨Codex⁩’s commands skip the countdown');
      expect(body).toContain('Labib holds sending, posting, paying and deleting on the services it knows; other sites and scripts run straight away.');
      expect(body).not.toContain('No countdown for');
      expect(draw({ providerId: 'cursor', full: true, short: true })).toContain('Held on the services Labib knows');
      expect(draw({ providerId: 'claude-code', full: true })).toBe('');
      setLocale('ar');
      await new Promise((r) => setTimeout(r, 50));
      expect(draw({ providerId: 'codex', full: true })).toContain('يوجد وقت للتراجع عن الإرسال والنشر والدفع والحذف في الخدمات التي يعرفها لبيب');
    } finally {
      setNetHold(false);
      setLocale('en');
    }
    expect(draw({ providerId: 'codex', full: true })).toContain('No countdown for');
  });
});

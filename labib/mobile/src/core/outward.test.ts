import { describe, expect, test } from 'vitest';
import { applyEvent, emptyData } from './store';
import { translate } from './i18n';
import { heard, holdWhat, left, outwardView, settle, undoneLine } from './outward';

const hold = { id: 'h1', threadId: 't1', botId: 'b1', kind: 'send' as const, tools: ['GMAIL_SEND_EMAIL'], labels: ['Gmail · send email'], createdAt: 0, delayMs: 8000, leftMs: 6000 };

describe('a bot’s outward action on the phone', () => {
  test('counts down from when the phone heard of it, on its own clock', () => {
    const item = heard(hold, 1000);
    expect(item.endsAt).toBe(7000);
    expect(left(item, 1000)).toEqual({ seconds: 6, share: 0.75 });
    expect(left(item, 6999)).toEqual({ seconds: 1, share: 1 / 8000 });
    expect(left(item, 9000)).toEqual({ seconds: 0, share: 0 });
  });

  test('comes and settles with the computer’s events', () => {
    let d = applyEvent(emptyData(), 'outward.pending', hold);
    expect(d.outward.map((x) => x.id)).toEqual(['h1']);
    d = applyEvent(d, 'outward.settled', { id: 'h1', threadId: 't1', botId: 'b1', kind: 'send', outcome: 'undone', by: 'phone' });
    expect(d.outward[0]).toMatchObject({ id: 'h1', outcome: 'undone' });
    // the same hold heard again (a reconnect) takes its own place
    d = applyEvent(d, 'outward.pending', { ...hold, id: 'h2' });
    d = applyEvent(d, 'outward.pending', { ...hold, id: 'h2', leftMs: 1000 });
    expect(d.outward.map((x) => x.id)).toEqual(['h1', 'h2']);
    expect(settle(d.outward, { id: 'nope', threadId: 't', botId: 'b', kind: 'pay', outcome: 'done' })).toEqual(d.outward);
  });

  test('says who is about to do what, then what became of it, in English and Arabic', () => {
    const item = heard(hold, 0);
    const v = outwardView(item, 'Rasikh');
    expect(v.counting).toBe(true);
    expect(translate('en', v.title.key, v.title.params)).toBe('Rasikh is about to send');
    expect(translate('ar', v.title.key, v.title.params)).toBe('Rasikh على وشك الإرسال');
    expect(v.what).toBe('Gmail · send email');
    expect(translate('ar', 'outward.undo')).toBe('تراجع');
    expect(translate('ar', 'outward.left', { n: 6 })).toBe('6 ث');
    const sent = outwardView({ ...item, outcome: 'done' }, 'Rasikh');
    expect([sent.counting, translate('en', sent.title.key), translate('ar', sent.title.key)]).toEqual([false, 'Sent', 'أُرسل']);
    const undone = outwardView({ ...item, kind: 'pay', outcome: 'undone' }, 'Rasikh');
    expect([translate('en', undone.title.key), translate('ar', undoneLine({ kind: 'pay' }))]).toEqual(['Undone', 'لم يُدفع شيء.']);
    expect(translate('en', outwardView({ ...item, outcome: 'tooLate' }, 'R').title.key)).toBe('Too late to undo: it has already gone');
  });

  test('says what it runs in Arabic from its parts, and in the computer’s words from an older computer', () => {
    const parts = { ...hold, labels: ['Gmail · send email', 'Telegram · send message (Sales team)'], actions: [{ app: 'Gmail', verb: 'send', object: 'email' }, { app: 'Telegram', verb: 'send', object: 'message', to: 'Sales team' }] };
    const plain = (s: string) => s.replace(/\u2068|\u2069/g, '');
    expect(plain(holdWhat(parts, 'ar'))).toBe('Gmail · إرسال بريد إلكتروني، Telegram · إرسال رسالة (Sales team)');
    expect(holdWhat(parts, 'en')).toBe('Gmail · send email, Telegram · send message (Sales team)');
    expect(plain(outwardView(heard(parts, 0), 'Rasikh', 'ar').what)).toBe('Gmail · إرسال بريد إلكتروني، Telegram · إرسال رسالة (Sales team)');
    // a computer from before the parts: its English words, in Arabic too
    expect(holdWhat(hold, 'ar')).toBe('Gmail · send email');
  });
});

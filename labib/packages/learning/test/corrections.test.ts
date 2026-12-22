import { describe, expect, it } from 'vitest';
import { REPHRASE_MS, WEEKS, WEEK_MS, byWeek, countRequests, type CountedMessage } from '../src/corrections';
import { isCorrection } from '../src/signals';

let n = 0;
const at = () => 1_000 + n * 60_000;
const user = (text: string, extra: Partial<CountedMessage> = {}): CountedMessage => ({ id: `m${++n}`, role: 'user', text, byPerson: true, createdAt: at(), ...extra });
const bot = (text = 'Here it is.', extra: Partial<CountedMessage> = {}): CountedMessage => ({ id: `m${++n}`, role: 'agent', text, createdAt: at(), ...extra });
const flags = (m: CountedMessage[]) => countRequests(m).map((r) => r.corrected);

describe('a correction, read strictly', () => {
  it('is what says the reply was wrong, in English and Arabic', () => {
    for (const t of [
      'No, I meant the March report', 'nope, the other folder', "That's not what I asked for", 'You forgot the attachment', "that's wrong", 'You got it wrong again',
      'لا، قصدي ملف مارس', 'لا مو كذا', 'مب هذا اللي أبغاه', 'أقصد التقرير الثاني', 'الرقم غلط', 'ما فهمتني', 'قلت لك بالعربي',
    ]) expect(isCorrection(t), t).toBe(true);
  });

  it('is not a new request, a wish, a thank you or a bare no to a question', () => {
    for (const t of [
      "Don't send it yet, add Sara first", 'Use the shared drive instead', 'Actually, make it a table', 'Never mind', 'No problem, thanks', 'No, thanks', 'No one replied yet, remind them',
      'لا تكتب بالفصحى', 'ما أبغى جدول', 'نسيت كلمة المرور', 'لا مشكلة', 'لا بأس، شكرا', 'استخدم المجلد المشترك بدل هذا', "That's not bad at all",
    ]) expect(isCorrection(t), t).toBe(false);
    expect(isCorrection('No', { asked: true })).toBe(false);
    expect(isCorrection('لا', { asked: true })).toBe(false);
    expect(isCorrection('No, I meant the other one', { asked: true })).toBe(true);
  });
});

describe('the requests of a chat', () => {
  it('count each answered request once, however many ways it was corrected', () => {
    expect(flags([
      user('Write the March report'), bot('Done.', { disliked: true }),
      user('No, I meant the March report for finance'), bot(),
      user('Thanks'), bot('Any time.'),
    ])).toEqual([true, false, false]);
  });

  it('count a rewording soon after, not the same job asked for later or a retry after a failure', () => {
    const first = user('Send me the sales summary for today');
    const reply = bot();
    const again = (createdAt: number) => [first, reply, user('Send me the sales summary of today', { createdAt }), bot()];
    expect(flags(again(reply.createdAt + 60_000))).toEqual([true, false]);
    expect(flags(again(reply.createdAt + REPHRASE_MS + 1))).toEqual([false, false]);
    expect(flags([user('Send me the sales summary for today'), bot('', { failed: true }), user('Send me the sales summary for today'), bot()])).toEqual([false, false]);
  });

  it('leave out what no person asked, what got no answer, and the app\'s notes', () => {
    expect(flags([user('Morning summary', { byPerson: false }), bot(), user('No, wrong one'), bot()])).toEqual([false]);
    expect(flags([user('one'), user('two'), bot(), user('three')])).toEqual([false]);
    expect(flags([user('Hi'), bot(undefined, { note: true })])).toEqual([]);
  });

  it('take a "no" after the bot\'s question as an answer', () => {
    expect(flags([user('Draft it'), bot('Done. Shall I send it?'), user('No'), bot()])).toEqual([false, false]);
    expect(flags([user('اكتبها'), bot('تمام. أرسلها؟'), user('لا'), bot()])).toEqual([false, false]);
    expect(flags([user('Draft it'), bot('Done.'), user('No'), bot()])).toEqual([true, false]);
  });
});

describe('the weeks', () => {
  it('are runs of seven days ending now, oldest first, without what is older', () => {
    const now = 100 * WEEK_MS;
    const weeks = byWeek([
      { at: now, corrected: true }, { at: now - WEEK_MS + 1, corrected: false }, { at: now - WEEK_MS - 1, corrected: true },
      { at: now - WEEKS * WEEK_MS - 1, corrected: true },
    ], now);
    expect(weeks).toHaveLength(WEEKS);
    expect(weeks.at(-1)).toEqual({ start: now - WEEK_MS, requests: 2, corrected: 1 });
    expect(weeks.at(-2)).toMatchObject({ requests: 1, corrected: 1 });
    expect(weeks.reduce((s, w) => s + w.requests, 0)).toBe(3);
  });
});

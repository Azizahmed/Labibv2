import { describe, expect, it } from 'vitest';
import { isNegativeReaction, repeatOf, sameRequest, textSignals, turnSignals, type MessageView } from '../src/signals';

const kinds = (text: string) => textSignals(text);

describe('corrections and preferences in what the user writes', () => {
  it('read English corrections', () => {
    for (const t of [
      'No, I meant the March report',
      'nope, the other folder',
      "That's not what I asked for",
      "Don't use bullet points",
      'Do not send it to Sara',
      'Never add emojis to my emails',
      'Use the shared drive instead',
      'You forgot the attachment',
      'Actually, make it shorter',
    ]) expect(kinds(t), t).toContain('correction');
  });

  it('read Arabic corrections, as people type them (with or without hamza and diacritics)', () => {
    for (const t of [
      'لا، قصدي ملف مارس',
      'لا مو كذا',
      'مب هذا اللي أبغاه',
      'أقصد التقرير الثاني',
      'كنت أقصد الأسبوع القادم',
      'غلط، الرقم الثاني',
      'لا تكتب بالفصحى',
      'لا تستخدم الإيموجي',
      'ما أبغى جدول',
      'استخدم المجلد المشترك بدل هذا',
      'ما فهمتني',
    ]) expect(kinds(t), t).toContain('correction');
  });

  it('read stated preferences in English and Arabic', () => {
    for (const t of [
      'Always reply in Saudi Arabic',
      'From now on send me a summary first',
      'Next time put the totals at the top',
      "I'd prefer shorter answers",
      'I want you to cc my manager',
      'Remember that my week starts on Sunday',
      'My name is Aziz',
      'دايمًا رد علي باللهجة السعودية',
      'دائماً اكتب الأرقام بالعربي',
      'من الحين ابدأ بالخلاصة',
      'المرة الجاية حط المجموع فوق',
      'أفضّل أن تكون الردود قصيرة',
      'أبغاك ترسل نسخة لمديري',
      'تذكر أن أسبوعي يبدأ يوم الأحد',
      'اسمي عزيز',
    ]) expect(kinds(t), t).toContain('preference');
  });

  it('leave ordinary requests and thanks alone', () => {
    for (const t of [
      'Can you summarise this PDF?',
      'Thanks, that is perfect',
      'What is the weather in Riyadh?',
      'لا بأس، شكرًا',
      'لا مشكلة',
      'ممكن تلخص لي هذا الملف؟',
      'ما أفضل طريقة لترتيب الجدول؟',
      'شكرا جزيلا',
    ]) expect(kinds(t), t).toEqual([]);
  });
});

describe('reactions', () => {
  it('count a thumbs down and other unhappy faces, in any skin tone', () => {
    for (const e of ['👎', '👎🏽', '😡', '🤦‍♂️', '🙄', '❌']) expect(isNegativeReaction(e), e).toBe(true);
    for (const e of ['👍', '❤️', '😂', '🎉', '🙏']) expect(isNegativeReaction(e), e).toBe(false);
  });
});

describe('the latest exchange', () => {
  let n = 0;
  const user = (text: string, extra: Partial<MessageView> = {}): MessageView => ({ id: `m${++n}`, role: 'user', text, byPerson: true, createdAt: n, ...extra });
  const bot = (text: string, extra: Partial<MessageView> = {}): MessageView => ({ id: `m${++n}`, role: 'agent', text, createdAt: n, ...extra });

  it('carries a correction of the reply before', () => {
    const s = turnSignals([user('Write the email to Sara'), bot('Here it is: …'), user('No, I meant a formal one'), bot('Sorry: …')]);
    expect(s.map((x) => x.kind)).toEqual(['correction']);
    expect(s[0]!.evidence).toBe('No, I meant a formal one');
  });

  it('reads a "don\'t" with nothing before it as how they want things', () => {
    expect(turnSignals([user("Don't use emojis with me"), bot('Understood.')]).map((x) => x.kind)).toEqual(['preference']);
  });

  it('sees the user send their request again, reworded', () => {
    const s = turnSignals([user('make a chart of the monthly sales for 2025'), bot('Here…', { failed: true }), user('make a bar chart of monthly sales in 2025'), bot('Done.')]);
    expect(s.map((x) => x.kind)).toEqual(['rephrase', 'recovered']);
  });

  it('sees a turn that failed work after the user\'s hint', () => {
    const s = turnSignals([user('Open the invoice in Excel'), bot('I could not find it', { failed: true }), user('It is in Downloads/2025'), bot('Opened it.')]);
    expect(s.map((x) => x.kind)).toEqual(['recovered']);
  });

  it('sees the same instruction given in another chat', () => {
    const s = turnSignals([user('Send the weekly report to the finance team every Thursday'), bot('Will do.')], { others: ['please send the weekly report to the finance team every thursday', 'hello'] });
    expect(s.map((x) => x.kind)).toEqual(['repeated']);
  });

  it('ignores what a routine or another bot sent', () => {
    expect(turnSignals([user('No, I meant the other one', { byPerson: false }), bot('ok')])).toEqual([]);
  });

  it('needs a reply to read', () => {
    expect(turnSignals([user('No, I meant the other one')])).toEqual([]);
  });

  it('tells requests apart', () => {
    expect(sameRequest('summarise the March report', 'summarise the March report please')).toBe(true);
    expect(sameRequest('summarise the March report', 'book a flight to Jeddah')).toBe(false);
    expect(repeatOf('hi there', ['hi there'])).toBeUndefined();
  });
});

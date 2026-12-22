import { describe, expect, it } from 'vitest';
import type { Message } from '@appubot/protocol';
import { alreadyKnown, keepLessons, parseReflection, reflectionPrompt, trueQuote, windowText, LESSONS_MAX } from '../src/reflect';

const MEMORY = `# Memory - Ada

Durable facts and preferences learned while working with the user.

- [2026-11-01] Prefers replies in Saudi Arabic
- [2026-11-02] Their week starts on Sunday
- [2026-11-03] يرسل التقارير الأسبوعية إلى فريق المالية
`;

describe('the reflection\'s reply', () => {
  it('becomes memory lessons and skills, at most three', () => {
    const lessons = parseReflection([
      'MEMORY: Wants the totals at the top of every report',
      '- MEMORY: "Calls their manager Abu Fahad"',
      '**SKILL:** Monthly close | Closes the month in the ledger | Open the ledger; Export the trial balance; Email it to finance',
      'MEMORY: a fourth one',
    ].join('\n'));
    expect(lessons).toEqual([
      { kind: 'memory', text: 'Wants the totals at the top of every report' },
      { kind: 'memory', text: 'Calls their manager Abu Fahad' },
      { kind: 'skill', name: 'monthly-close', description: 'Closes the month in the ledger', steps: ['Open the ledger', 'Export the trial balance', 'Email it to finance'] },
    ]);
    expect(lessons.length).toBeLessThanOrEqual(LESSONS_MAX);
  });

  it('is nothing for NONE, chatter, a skill without steps or a lesson that runs on', () => {
    expect(parseReflection('NONE')).toEqual([]);
    expect(parseReflection('I looked at the chat and found nothing new.')).toEqual([]);
    expect(parseReflection('SKILL: x | does a thing | just one step')).toEqual([]);
    expect(parseReflection(`MEMORY: ${'very long '.repeat(40)}`)).toEqual([]);
  });
});

describe('a lesson the bot worked out', () => {
  it('comes with the user\'s words, in English and Arabic, quotes and bold marks aside', () => {
    expect(parseReflection('LESSON: Checks totals before sending | "you forgot the totals"\n**LESSON:** يراجع المجموع قبل الإرسال | «نسيت المجموع»\n- LESSON: No quote here')).toEqual([
      { kind: 'memory', text: 'Checks totals before sending', inferred: true, quote: 'you forgot the totals' },
      { kind: 'memory', text: 'يراجع المجموع قبل الإرسال', inferred: true, quote: 'نسيت المجموع' },
      { kind: 'memory', text: 'No quote here', inferred: true },
    ]);
  });

  it('keeps only a quote the user said, with nothing hidden in it', () => {
    const said = ['No, you forgot the totals again', 'لا، نسيتَ المجموع'];
    expect(trueQuote('You forgot the totals', said)).toBe('You forgot the totals');
    expect(trueQuote('نسيت المجموع', said)).toBe('نسيت المجموع');
    expect(trueQuote('please check totals', said)).toBeUndefined();
    expect(trueQuote('the code is [secret]', ['the code is [secret]'])).toBeUndefined();
    expect(trueQuote(undefined, said)).toBeUndefined();
  });

  it('is dropped whole with a secret in its quote', () => {
    expect(keepLessons([{ kind: 'memory', text: 'Signs in first', inferred: true, quote: 'my password is Hunter2!' }], { memory: '' })).toEqual([]);
  });
});

describe('dedupe against the memory', () => {
  it('drops what the memory says already, in other words or another case', () => {
    expect(alreadyKnown('Prefers replies in Saudi Arabic.', [MEMORY.split('\n')[4]!])).toBe(true);
    expect(alreadyKnown('prefers their replies in saudi arabic', ['- [2026-11-01] Prefers replies in Saudi Arabic'])).toBe(true);
    expect(alreadyKnown('Week starts on Sunday', ['- [2026-11-02] Their week starts on Sunday'])).toBe(true);
    expect(alreadyKnown('يرسل التقارير الاسبوعيه الى فريق الماليه', ['- [2026-11-03] يرسل التقارير الأسبوعية إلى فريق المالية'])).toBe(true);
    expect(alreadyKnown('Wants totals at the top of reports', ['- [2026-11-01] Prefers replies in Saudi Arabic'])).toBe(false);
  });

  it('keeps only new lessons, not twice, nor one the user undid, nor a skill the bot has', () => {
    const kept = keepLessons([
      { kind: 'memory', text: 'Prefers replies in Saudi Arabic' },
      { kind: 'memory', text: 'Wants totals at the top of reports' },
      { kind: 'memory', text: 'wants the totals at the top of reports' },
      { kind: 'memory', text: 'Likes a joke at the end' },
      { kind: 'skill', name: 'monthly-close', description: 'Closes the month', steps: ['a', 'b'] },
    ], { memory: MEMORY, earlier: ['Likes a joke at the end'], skills: ['monthly-close'] });
    expect(kept).toEqual([{ kind: 'memory', text: 'Wants totals at the top of reports' }]);
  });
});

describe('the prompt', () => {
  const msg = (role: 'user' | 'agent', text: string, at: number, extra: Partial<Message> = {}): Message => ({ id: `m${at}`, threadId: 't', role, parts: [{ type: 'text', text }], status: 'complete', via: 'desktop', createdAt: at, updatedAt: at, ...extra });

  it('reads only the stretch after the last reflection, with secrets hidden and reactions said', () => {
    const messages = [
      msg('user', 'old stuff', 1), msg('agent', 'old reply', 2),
      msg('user', 'my password is Hunter2!', 10), msg('agent', 'Here is the summary in English', 11, { reactions: [{ emoji: '👎', by: 'user', at: 12 }] }),
      msg('user', 'لا، رد علي باللهجة السعودية', 13), msg('agent', 'أبشر', 14),
    ];
    const text = windowText(messages, { botName: 'Ada', since: 5 });
    expect(text).not.toContain('old stuff');
    expect(text).not.toContain('Hunter2');
    expect(text).toContain('[the user reacted 👎]');
    expect(text).toContain('User: لا، رد علي باللهجة السعودية');
    expect(text).toContain('Ada: أبشر');
  });

  it('is short: the rules, the signals, the capped memory and the stretch', () => {
    const p = reflectionPrompt({ botName: 'Ada', job: 'Office helper', memory: MEMORY + '- x\n'.repeat(3000), signals: [{ kind: 'correction', at: 1, evidence: 'no' }, { kind: 'correction', at: 2, evidence: 'no' }], transcript: 'User: hi', undone: ['Likes jokes'], waiting: ['Checks totals'] });
    expect(p).toContain("Don't use any tools");
    expect(p.match(/the user corrected you/g)).toHaveLength(1);
    expect(p).toContain('never suggest them again');
    expect(p).toContain('- Likes jokes');
    expect(p).toMatch(/wait for the user's answer[^\n]*\n- Checks totals/);
    expect(p).toMatch(/^LESSON: .*general rule/m);
    expect(p.length).toBeLessThan(5_000);
  });
});

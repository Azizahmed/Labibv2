import { describe, expect, test } from 'vitest';
import type { FormField, Message, Part, QuestionForm } from '@appubot/protocol';
import {
  answerValues, answeredRows, cleanCode, dateValue, fieldIssue, formIssues, formMode, isExpired, monthGrid, openForms, parseDateValue, parseTimeValue, phoneFields,
  shiftMonth, startValues, stepTime, toggleChoice, type QuestionPart,
} from './forms';

const field = (id: string, type: FormField['type'], over: Partial<FormField> = {}): FormField => ({ id, label: id, type, required: false, options: [], ...over });
const form = (fields: FormField[], over: Partial<QuestionForm> = {}): QuestionForm => ({ kind: 'form', fields, ...over } as QuestionForm);
const q = (f: QuestionForm, over: Partial<QuestionPart> = {}): QuestionPart => ({ type: 'question', questionId: 'q1', question: 'Details?', options: [], form: f, ...over });

describe('what the phone may do with a card', () => {
  test('a plain form and the Allow cards are filled in here', () => {
    expect(formMode(form([field('name', 'text')]))).toEqual({ mode: 'fill' });
    expect(formMode(form([field('when', 'time')], { kind: 'routine' }))).toEqual({ mode: 'fill' });
    expect(formMode(form([], { kind: 'goal' }))).toEqual({ mode: 'fill' });
  });
  test('never a secret, a required file, an app, a Telegram token or a new Vault item', () => {
    expect(formMode(form([field('pw', 'secret')]))).toEqual({ mode: 'computer', why: 'secret' });
    expect(formMode(form([field('cv', 'file', { required: true })]))).toEqual({ mode: 'computer', why: 'file' });
    expect(formMode(form([], { kind: 'app' }))).toEqual({ mode: 'computer', why: 'app' });
    expect(formMode(form([field('token', 'secret')], { kind: 'telegram' }))).toEqual({ mode: 'computer', why: 'telegram' });
    expect(formMode(form([], { kind: 'vault', vault: { kind: 'login', saved: [] } }))).toEqual({ mode: 'computer', why: 'vault' });
  });
  test('a Vault card with saved items: pick one', () => {
    expect(formMode(form([], { kind: 'vault', vault: { kind: 'login', saved: [{ id: 'v1', name: 'GitHub', detail: '' }] } }))).toEqual({ mode: 'pick' });
  });
  test('an optional file is left out; a bot card’s name is in its head', () => {
    expect(phoneFields(form([field('a', 'text'), field('cv', 'file')])).map((f) => f.id)).toEqual(['a']);
    expect(phoneFields(form([field('name', 'text'), field('x', 'toggle')], { kind: 'bot' })).map((f) => f.id)).toEqual(['x']);
  });
});

describe('values', () => {
  const fields = [
    field('name', 'text', { required: true }), field('email', 'email'), field('n', 'number'), field('seat', 'choice', { options: ['Window', 'Aisle'] }),
    field('meals', 'multichoice', { options: ['Halal', 'Vegan'] }), field('ins', 'toggle'), field('d', 'date'), field('t', 'time'), field('r', 'rating', { max: 5 }),
    field('code', 'code', { max: 6 }), field('pw', 'secret'),
  ];
  test('a card starts with what the bot filled in, toggles off, no secret', () => {
    expect(startValues(form([field('a', 'text', { value: 'x' }), field('b', 'toggle', { value: 'true' }), field('m', 'multichoice', { options: ['A', 'B'], value: 'B' }), field('pw', 'secret', { value: 'no' })])))
      .toEqual({ a: 'x', b: true, m: ['B'] });
  });
  test('each problem in the app’s words', () => {
    const issues = formIssues(fields, { email: 'nope', n: 'x1', seat: 'Middle', d: '29/11', t: '9am', r: '9', code: '12' });
    expect(issues).toEqual({
      name: { key: 'form.problem.required' }, email: { key: 'form.problem.email' }, n: { key: 'form.problem.number' }, seat: { key: 'form.problem.choice' },
      d: { key: 'form.problem.date' }, t: { key: 'form.problem.time' }, r: { key: 'form.problem.rating', params: { max: 5 } }, code: { key: 'form.problem.code', params: { count: 6 } },
    });
    expect(fieldIssue(field('x', 'text'), '')).toBeUndefined();
  });
  test('what is sent: cleaned to the card, never a secret', () => {
    const f = form(fields);
    expect(answerValues(f, { name: '  Sara ', email: 'a@b.co', meals: ['Halal'], ins: true, pw: 'hunter2', extra: 'x', r: '4', d: '2026-11-30' }))
      .toEqual({ name: 'Sara', email: 'a@b.co', meals: ['Halal'], ins: true, r: '4', d: '2026-11-30' });
  });
  test('a multichoice option in and out; a code typed', () => {
    expect(toggleChoice(['Halal'], 'Vegan')).toEqual(['Halal', 'Vegan']);
    expect(toggleChoice(['Halal', 'Vegan'], 'Halal')).toEqual(['Vegan']);
    expect(toggleChoice(undefined, 'Halal')).toEqual(['Halal']);
    expect(cleanCode({ max: 6 }, '12 3-45678')).toBe('123456');
  });
});

describe('dates and times', () => {
  test('read and written as the form keeps them', () => {
    expect(parseDateValue('2026-11-29')).toEqual({ y: 2026, m: 11, d: 29 });
    expect(parseDateValue('2026-02-30')).toBeNull();
    expect(dateValue({ y: 2026, m: 3, d: 7 })).toBe('2026-03-07');
    expect(parseTimeValue('9:05')).toEqual({ h: 9, min: 5 });
    expect(parseTimeValue('24:00')).toBeNull();
  });
  test('a month’s weeks, starting on Sunday', () => {
    const nov = monthGrid(2026, 11);
    expect(nov[0]).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(nov.at(-1)).toEqual([29, 30, null, null, null, null, null]);
    expect(monthGrid(2026, 12)[0]).toEqual([null, null, 1, 2, 3, 4, 5]);
    expect(shiftMonth(2026, 12, 1)).toEqual({ y: 2027, m: 1 });
    expect(shiftMonth(2026, 1, -1)).toEqual({ y: 2025, m: 12 });
  });
  test('a time stepped round the clock', () => {
    expect(stepTime('23:30', 60)).toBe('00:30');
    expect(stepTime('00:00', -5)).toBe('23:55');
    expect(stepTime(undefined, 0)).toBe('09:00');
  });
});

describe('answered, expired and open', () => {
  const msg = (status: Message['status'], parts: Part[]): Message => ({ id: 'm1', threadId: 't1', role: 'agent', parts, status, via: 'desktop', createdAt: 1, updatedAt: 1 });
  test('a card the turn moved past without an answer has expired', () => {
    const part = q(form([field('a', 'text')]));
    expect(isExpired(part, { status: 'complete' })).toBe(true);
    expect(isExpired(part, { status: 'streaming' })).toBe(false);
    expect(isExpired({ ...part, answer: 'ok' }, { status: 'complete' })).toBe(false);
  });
  test('what was sent, as rows (a secret as dots)', () => {
    const part = q(form([field('a', 'text'), field('pw', 'secret')]), { answer: 'a', values: { a: 'Sara', pw: 'x' } });
    expect(answeredRows(part)[0]).toEqual({ label: 'a', value: 'Sara', secret: false });
    expect(answeredRows({ ...part, declined: true })).toEqual([]);
  });
  test('the forms waiting in a thread (the voice call shows them too)', () => {
    const open = q(form([field('a', 'text')]));
    const list = [msg('complete', [q(form([field('b', 'text')]), { questionId: 'old' })]), { ...msg('streaming', [{ type: 'text', text: 'one sec' }, open]), id: 'm2' }];
    expect(openForms(list)).toEqual([{ messageId: 'm2', part: open }]);
    expect(openForms([{ ...list[1]!, parts: [{ ...open, answer: 'done' }] }])).toEqual([]);
  });
});

import { describe, expect, test } from 'vitest';
import type { Message, Part } from '@appubot/protocol';
import { callCutoff, canvasItems, isUnspoken } from './callCanvas';

const msg = (id: string, at: number, status: Message['status'], parts: Part[], role: Message['role'] = 'agent'): Message =>
  ({ id, threadId: 't', role, parts, status, via: 'desktop', createdAt: at, updatedAt: at }) as Message;
const card = (id: string): Part => ({ type: 'component', id, kind: 'table', status: 'ready', props: {}, rev: 1, text: '' });
const q = (id: string, more: Partial<Extract<Part, { type: 'question' }>> = {}): Part => ({ type: 'question', questionId: id, question: id, options: [], ...more });

describe('the call’s canvas on the phone (the desktop’s rule)', () => {
  test('starts after the newest finished message', () => {
    expect(callCutoff([msg('a', 10, 'complete', []), msg('b', 40, 'streaming', [])])).toBe(10);
  });

  test('the cards made since the call began, oldest first', () => {
    const before = [msg('old', 10, 'complete', [card('cmp_old')])];
    const list = canvasItems([
      ...before,
      msg('u', 20, 'complete', [{ type: 'text', text: 'show me' }], 'user'),
      msg('r1', 21, 'complete', [{ type: 'text', text: 'here' }, card('cmp_a')]),
      msg('r2', 30, 'streaming', [card('cmp_b'), q('ask'), q('form', { form: { kind: 'form', fields: [] } as never })]),
    ], callCutoff(before));
    expect(list.map((x) => x.key)).toEqual(['r1:c-cmp_a', 'r2:c-cmp_b', 'r2:q-ask', 'r2:q-form']);
    expect(list.map((x) => x.live)).toEqual([false, true, true, true]);
  });

  test('an answered question stays; a declined or expired one goes', () => {
    const list = canvasItems([
      msg('a', 20, 'complete', [q('answered', { answer: 'Yes' }), q('expired'), q('f', { form: { kind: 'form', fields: [] } as never })]),
      msg('b', 21, 'streaming', [q('declined', { declined: true, form: { kind: 'form', fields: [] } as never }), q('no', { declined: true }), q('open')]),
    ], 0);
    expect(list.map((x) => x.key)).toEqual(['a:q-answered', 'b:q-open']);
  });

  // items 76 and 77: a reply the voice couldn't speak is written on the board
  test('writes out a reply the voice couldn’t speak, before its cards, and only that reply', () => {
    const list = canvasItems([
      msg('r1', 21, 'complete', [{ type: 'text', text: 'Spoken fine.' }, card('cmp_a')]),
      msg('r2', 30, 'streaming', [{ type: 'thought', text: 'hm' }, { type: 'text', text: '**Sales** rose.' }, card('cmp_b'), { type: 'text', text: 'More soon.' }]),
      msg('r3', 31, 'streaming', [{ type: 'text', text: '  ' }]),
    ], 0, { r2: 'allowance', r3: 'allowance' });
    expect(list.map((x) => x.key)).toEqual(['r1:c-cmp_a', 'r2:reply', 'r2:c-cmp_b']);
    const written = list[1]!;
    expect(isUnspoken(written) && written).toMatchObject({ messageId: 'r2', reply: '**Sales** rose.\n\nMore soon.', why: 'allowance', live: true });
  });
});

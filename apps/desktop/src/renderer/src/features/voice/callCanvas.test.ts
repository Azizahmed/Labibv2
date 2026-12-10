import { describe, expect, it } from 'vitest';
import type { Message, Part } from '@appubot/protocol';
import { callCutoff, canvasItems, isUnspoken } from './callCanvas';

const msg = (id: string, at: number, status: Message['status'], parts: Part[], role: Message['role'] = 'agent'): Message =>
  ({ id, threadId: 't', role, parts, status, via: 'desktop', createdAt: at, updatedAt: at });
const card = (id: string, kind = 'table'): Part => ({ type: 'component', id, kind, status: 'ready', props: {}, rev: 1, text: '' });
const q = (id: string, more: Partial<Extract<Part, { type: 'question' }>> = {}): Part => ({ type: 'question', questionId: id, question: id, options: [], ...more });

describe('the call’s canvas', () => {
  it('starts after the newest finished message; a running turn is not a line', () => {
    expect(callCutoff([])).toBe(0);
    expect(callCutoff([msg('a', 10, 'complete', []), msg('b', 30, 'complete', [], 'user'), msg('c', 40, 'streaming', [])])).toBe(30);
  });

  it('shows the cards made since the call began, oldest first', () => {
    const before = [msg('old', 10, 'complete', [card('cmp_old')])];
    const cutoff = callCutoff(before);
    const list = canvasItems([
      ...before,
      msg('u', 20, 'complete', [{ type: 'text', text: 'show me' }], 'user'),
      msg('r1', 21, 'complete', [{ type: 'text', text: 'here' }, card('cmp_a'), { type: 'thought', text: '…' }]),
      msg('r2', 30, 'streaming', [card('cmp_b', 'cards'), q('ask')]),
    ], cutoff);
    expect(list.map((x) => x.key)).toEqual(['c:cmp_a', 'c:cmp_b', 'q:ask']);
    expect(list.map((x) => x.live)).toEqual([false, true, true]);
  });

  it('keeps a turn that was still running when the call began', () => {
    const list = canvasItems([msg('run', 5, 'streaming', [card('cmp_run')]), msg('done', 9, 'complete', [])], 9);
    expect(list.map((x) => x.key)).toEqual(['c:cmp_run']);
  });

  it('an answered question stays; a declined or expired one goes', () => {
    const list = canvasItems([
      msg('a', 20, 'complete', [q('answered', { answer: 'Yes' }), q('expired')]),
      msg('b', 21, 'streaming', [q('declined', { declined: true }), q('open')]),
    ], 0);
    expect(list.map((x) => x.key)).toEqual(['q:answered', 'q:open']);
  });

  // LABIB: the voice can't speak a reply (signed out, the minutes ran out, no way to the voice): it is written here
  it('writes out a reply the voice couldn’t speak, before its cards, and only that reply', () => {
    const list = canvasItems([
      msg('r1', 21, 'complete', [{ type: 'text', text: 'Spoken fine.' }, card('cmp_a')]),
      msg('r2', 30, 'streaming', [{ type: 'thought', text: 'hm' }, { type: 'text', text: '**Sales** rose.' }, card('cmp_b'), { type: 'text', text: 'More soon.' }]),
      msg('r3', 31, 'streaming', [{ type: 'text', text: '  ' }]),
    ], 0, { r2: 'allowance', r3: 'allowance' });
    expect(list.map((x) => x.key)).toEqual(['c:cmp_a', 'r:r2', 'c:cmp_b']);
    const written = list[1]!;
    expect(isUnspoken(written) && written).toMatchObject({ messageId: 'r2', reply: '**Sales** rose.\n\nMore soon.', why: 'allowance', live: true });
  });
});

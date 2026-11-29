import { describe, expect, it } from 'vitest';
import type { Message, Part } from '@appubot/protocol';
import { openCards } from './voiceCards';

const q = (id: string, more: Partial<Extract<Part, { type: 'question' }>> = {}): Part => ({ type: 'question', questionId: id, question: id, options: [], ...more });
const msg = (id: string, status: Message['status'], parts: Part[], role: Message['role'] = 'agent'): Message => ({ id, threadId: 't', role, parts, status, via: 'desktop', createdAt: 1, updatedAt: 1 });

describe('what waits on you in a call', () => {
  it('the open questions and forms of the running turn', () => {
    const form = q('f', { form: { kind: 'form', fields: [] } as never });
    const list = openCards([
      msg('old', 'complete', [q('expired')]),
      msg('run', 'streaming', [{ type: 'text', text: 'hi' }, q('a', { answer: 'yes' }), q('b'), form, q('d', { declined: true })]),
    ]);
    expect(list.map((c) => [c.messageId, c.part.questionId])).toEqual([['run', 'b'], ['run', 'f']]);
  });
  it('nothing once the turn has ended', () => {
    expect(openCards([msg('m', 'complete', [q('x')]), msg('u', 'streaming', [q('y')], 'user')])).toEqual([]);
  });
});

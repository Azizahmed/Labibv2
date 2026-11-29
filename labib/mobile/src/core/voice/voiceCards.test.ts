import { describe, expect, test } from 'vitest';
import type { Message, Part, PermissionRequest } from '@appubot/protocol';
import { botApprovals, formMissing, openCards, phoneCanFill } from './voiceCards';
import { base64ToBytes, bytesToBase64, fromBase64Pcm, toBase64Pcm } from './pcm';

const q = (id: string, extra: Partial<Extract<Part, { type: 'question' }>> = {}): Part => ({ type: 'question', questionId: id, question: 'Which?', options: ['a', 'b'], ...extra });
const msg = (id: string, status: Message['status'], parts: Part[], role: Message['role'] = 'agent'): Message =>
  ({ id, threadId: 't1', role, status, parts, createdAt: 1 }) as Message;

describe('what a call shows (the desktop’s voiceCards rule)', () => {
  test('the open questions and cards of running turns, oldest first', () => {
    const cards = openCards([
      msg('m1', 'streaming', [q('q1'), q('q2', { answer: 'a' })]),
      msg('m2', 'streaming', [q('q3', { form: { kind: 'form', fields: [] } as never })]),
    ]);
    expect(cards.map((c) => c.part.questionId)).toEqual(['q1', 'q3']);
  });

  test('a turn that ended, a declined card or the user’s own message shows nothing', () => {
    expect(openCards([msg('m1', 'complete', [q('q1')]), msg('m2', 'streaming', [q('q2', { declined: true })]), msg('m3', 'streaming', [q('q3')], 'user')])).toEqual([]);
  });

  test('only the newest messages are looked through', () => {
    const old = msg('old', 'streaming', [q('q-old')]);
    const rest = Array.from({ length: 12 }, (_, i) => msg(`m${i}`, 'complete', []));
    expect(openCards([old, ...rest])).toEqual([]);
  });

  test('every approval of the bot, from any of its chats', () => {
    const p = (id: string, botId: string, resolvedAt?: number) => ({ id, botId, threadId: 'x', resolvedAt }) as unknown as PermissionRequest;
    expect(botApprovals([p('1', 'b1'), p('2', 'b2'), p('3', 'b1', 5)], 'b1').map((x) => x.id)).toEqual(['1']);
  });

  test('a phone fills plain forms; secrets, files and the computer’s own cards stay there', () => {
    const form = (kind: string, types: string[]) => q('f', { form: { kind, fields: types.map((type, i) => ({ id: `f${i}`, label: 'L', type, required: true, options: [] })) } as never }) as Extract<Part, { type: 'question' }>;
    expect(phoneCanFill(form('form', ['text', 'choice', 'toggle']))).toBe(true);
    expect(phoneCanFill(form('form', ['text', 'secret']))).toBe(false);
    expect(phoneCanFill(form('vault', ['text']))).toBe(false);
    expect(phoneCanFill(q('plain') as Extract<Part, { type: 'question' }>)).toBe(true);
    expect(formMissing(form('form', ['text', 'multichoice', 'toggle']), { f0: 'x', f1: [] })).toEqual(['f1', 'f2']);
  });
});

describe('PCM as base64', () => {
  test('round trips, and agrees with Node’s base64', () => {
    const pcm = new Int16Array([0, 1, -1, 32767, -32768, 1234, -4321]);
    const b64 = toBase64Pcm(pcm);
    expect(b64).toBe(Buffer.from(pcm.buffer).toString('base64'));
    expect([...fromBase64Pcm(b64)]).toEqual([...pcm]);
    for (const n of [0, 1, 2, 3, 4, 5, 13000]) {
      const b = new Uint8Array(n).map((_, i) => (i * 37) & 255);
      expect(bytesToBase64(b)).toBe(Buffer.from(b).toString('base64'));
      expect([...base64ToBytes(bytesToBase64(b))]).toEqual([...b]);
    }
  });
});

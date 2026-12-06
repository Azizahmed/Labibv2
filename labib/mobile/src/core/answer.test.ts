import { describe, expect, it } from 'vitest';
import { GatewayError } from '@appubot/client';
import { answerInWords } from './answer';

describe('answerInWords', () => {
  it('is answered when the computer takes it', async () => {
    expect(await answerInWords(async () => ({ ok: true }), 'q_1', 'Red')).toBe('answered');
  });

  it('is gone when the computer no longer has the question (Labib restarted since): the words go as a message', async () => {
    const call = async (id: string) => { throw new GatewayError('not_found', `Question not found: ${id}`); };
    expect(await answerInWords(call, 'q_1', 'Red')).toBe('gone');
  });

  it('failed otherwise (a dropped line may have delivered it: never sent twice)', async () => {
    expect(await answerInWords(async () => { throw new GatewayError('timeout', 'slow'); }, 'q_1', 'Red')).toBe('failed');
    expect(await answerInWords(async () => { throw new GatewayError('form_required', 'Fill it in on its card'); }, 'q_1', 'Red')).toBe('failed');
  });
});

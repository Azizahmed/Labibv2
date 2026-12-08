// LABIB (wave 4): a call on the phone talks in the bot's voice conversation, the desktop's Conversation tab, so its
// turns stay out of the bot's chat; a computer from before has none, and the call goes to the chat as it did.
import { describe, expect, test } from 'vitest';
import { ThreadSchema, type Thread } from '@appubot/protocol';
import { callThreadOf } from './callThread';

const thread = (id: string, extra: Partial<Thread> = {}): Thread =>
  ThreadSchema.parse({ id, botId: 'b1', title: 'x', providerId: 'p', cwd: '/', createdAt: 1, updatedAt: 1, ...extra });

describe('the thread a call talks in', () => {
  test("is the bot's voice conversation, even when the chat was written in later", () => {
    expect(callThreadOf([thread('chat', { lastActiveAt: 9 }), thread('talk', { voice: true, lastActiveAt: 0 })], 'b1')).toBe('talk');
  });
  test("is the bot's chat on a computer that has no voice conversation", () => {
    expect(callThreadOf([thread('chat', { lastActiveAt: 9 })], 'b1')).toBe('chat');
    expect(callThreadOf([], 'b1')).toBeNull();
  });
});

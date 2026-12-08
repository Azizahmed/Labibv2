/**
 * LABIB: the thread a call with a bot talks in (wave 4): its voice conversation (`Thread.voice`, `threads.voice`), the
 * desktop's Conversation tab, so a call's turns stay out of the bot's chat; a computer from before has none, and the
 * call goes to the bot's current chat as it did. Pure, so it's tested without the app.
 */
import { currentChat, voiceThread, type Thread } from '@appubot/protocol';

export function callThreadOf(threads: readonly Thread[], botId: string): string | null {
  return voiceThread(threads, botId)?.id ?? currentChat(threads, botId)?.id ?? null;
}

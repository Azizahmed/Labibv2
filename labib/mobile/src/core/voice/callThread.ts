/**
 * LABIB: the thread a call with a bot talks in (wave 4): its voice conversation (`Thread.voice`, `threads.voice`), the
 * desktop's Conversation tab, so a call's turns stay out of the bot's chat; a computer from before has none, and the
 * call goes to the bot's current chat as it did. Pure, so it's tested without the app.
 */
import { currentChat, voiceThread, type Thread } from '@appubot/protocol';

export function callThreadOf(threads: readonly Thread[], botId: string): string | null {
  return voiceThread(threads, botId)?.id ?? currentChat(threads, botId)?.id ?? null;
}

/**
 * LABIB: a call ended: the thread to tell the computer of (`threads.callEnded`), so the bot remembers what was said in
 * it, as a chat left for another does. Only its voice conversation: a call in the chat (a computer from before) needs
 * no word.
 */
export function callEndedThread(threads: readonly Thread[], threadId: string | null): string | null {
  return threadId && threads.some((t) => t.id === threadId && t.voice) ? threadId : null;
}

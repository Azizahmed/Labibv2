// LABIB: whole file. The chat's Conversation tab (wave 4): a voice conversation with an agent happens in a thread of
// its own (`Thread.voice`, made on first use by `threads.voice`), shown in a tab of its own among the agent's tabs
// (lib/chatTabs.ts, wave 5).
// The voice button (and the composer's, the palette's Talk, the Talk by voice suggestion) opens it and starts the
// call; the agent panel's Voice conversation row opens it without one. Closing the tab ends a live call and keeps the
// thread, so opening it again shows what was said. Moving to Home leaves the call on; leaving the agent ends it as
// before (useVoiceConversation `watch`). A computer from before the tab has no `threads.voice`: the call then runs in
// the chat on screen, as it did.
import { voiceThread, type Thread } from '@appubot/protocol';
import { GatewayError, rpc } from '../../lib/gateway';
import { deleteThread, toastCallError } from '../../lib/actions';
import { getState, ui, upsertThreads } from '../../lib/store';
import { VOICE } from '../../lib/chatTabs'; // LABIB: its entry among the agent's tabs (wave 5)
import { endVoice, startVoice } from '../voice/useVoiceConversation';
import { t } from '../../lib/i18n';

/** The agent's voice thread, from the store or made on the computer; null where the computer has none to give. */
async function voiceThreadOf(botId: string): Promise<Thread | 'unsupported' | null> {
  const have = voiceThread(getState().threads, botId);
  if (have) return have;
  try {
    const made = await rpc('threads.voice', { botId });
    upsertThreads([made]);
    return made;
  } catch (e) {
    if (e instanceof GatewayError && e.code === 'unknown_method') return 'unsupported';
    toastCallError(e, t('labib.chatTabs.openFailed'));
    return null;
  }
}

/**
 * Shows the agent's Conversation tab (opened if it was closed); `call`: and starts a voice call there unless one is on
 * with this agent already.
 */
export async function openConversation(botId: string, opts: { call?: boolean } = {}): Promise<void> {
  // an agent still on its way to the computer has no threads there yet
  if (botId.startsWith('local:')) return;
  const thread = await voiceThreadOf(botId);
  if (thread === null) return;
  if (thread === 'unsupported') {
    // a computer from before: the call in the chat on screen, as before the tab
    if (opts.call && getState().voiceMode?.botId !== botId) startVoice(botId, getState().selectedBotId === botId ? getState().selectedThreadId : null);
    return;
  }
  if (getState().selectedBotId !== botId) ui.selectBot(botId);
  ui.openTab(botId, VOICE);
  const vm = getState().voiceMode;
  if (opts.call && !(vm?.botId === botId && vm.threadId === thread.id)) startVoice(botId, thread.id);
}

/** Home on screen; the Conversation tab stays in the bar (a call there goes on). */
export function showHome(botId: string): void {
  ui.showHome(botId);
}

/** Closes the Conversation tab: a call with the agent ends, its thread (what was said) stays for next time. */
export function closeConversation(botId: string): void {
  if (getState().voiceMode?.botId === botId) endVoice();
  ui.closeTab(botId, VOICE);
}

/** Deletes what was said in the agent's voice calls (asked first): its tab closes, and the next call starts a new one. */
export function deleteConversation(botId: string): void {
  const thread = voiceThread(getState().threads, botId);
  if (thread) deleteThread(thread.id, () => closeConversation(botId));
}

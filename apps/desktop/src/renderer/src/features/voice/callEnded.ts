// LABIB: whole file (wave 4). A call in the agent's voice conversation ended, however it ended (its tab closed, End
// call, the agent left, another call started, the menu bar's call window closed): the computer is told, so the agent
// remembers what was said in it (`threads.callEnded`, as a chat left for another does). A call in the chat itself (a
// computer from before the tab) needs no word: leaving that chat does it. Quiet: a computer from before, or one gone,
// just doesn't remember.
import { rpc } from '../../lib/gateway';
import { getState, isVoiceThread } from '../../lib/store';

export function noteCallEnded(threadId: string | null): void {
  if (!threadId || !isVoiceThread(getState(), threadId)) return;
  void rpc('threads.callEnded', { id: threadId }).catch(() => undefined);
}

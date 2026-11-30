// LABIB: what waits on you in voice mode besides an agent's permission prompts: the bot's open questions and cards
// (`ask_user`, `ask_form`, a Vault item, an app to connect, a Telegram bot, a routine, a bot or a goal to allow) in the
// running turns of the chat on screen, so the call never has to end to answer them. Pure: CallCanvas.tsx draws them (callCanvas.ts).
import type { Message, Part } from '@appubot/protocol';

export type OpenCard = { messageId: string; part: Extract<Part, { type: 'question' }> };

/** how many of the newest messages are looked through */
const LOOK_BACK = 12;

/** The unanswered questions and cards of the chat's running turns, oldest first. */
export function openCards(messages: readonly Message[]): OpenCard[] {
  const out: OpenCard[] = [];
  for (const m of messages.slice(-LOOK_BACK)) {
    // a turn that has ended takes no answer any more (its card shows as expired in the chat)
    if (m.role !== 'agent' || m.status !== 'streaming') continue;
    for (const p of m.parts) {
      if (p.type === 'question' && p.answer === undefined && !p.declined) out.push({ messageId: m.id, part: p });
    }
  }
  return out;
}

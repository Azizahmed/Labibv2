/**
 * LABIB: which voice a live call speaks in (feedback 2026-12-20 #8). The server's own voice is a woman's (Sulafat), so an
 * agent with a man's name sounded wrong: Labib guesses the agent's gender from what it has, its instructions first (a
 * soul written to a woman: «من أنتِ», «كيف تعملين») and then its name, and a man's gets Live's male voice, Varo. Agents
 * have no gender of their own; a name Labib can't place counts as a man's, as most agents' names are.
 */

import { genderOfName, type AgentGender } from '@labib/avatar/core'; // the names' lists: an agent's face goes by them too

export { genderOfName, type AgentGender };

/** Live's male voice */
export const MALE_LIVE_VOICE = 'Varo';

/** Arabic addressed to a woman in an agent's instructions (the catalogue's souls, soul.ts's other headings) */
const FEMININE_AR = /أنتِ|أنتي|تعملين|تفعلينه|تفعلين|تعرفينه|تجدينه|تكتبين|تساعدين|تجعلين|اكتبي|احفظي|اسألي|تأكدي/;

/** the agent's gender as Labib guesses it: its instructions, then its name; a man's when neither says */
export function guessAgentGender(bot: { name: string; instructions?: string; job?: string }): AgentGender {
  const words = `${bot.instructions ?? ''}\n${bot.job ?? ''}`;
  if (FEMININE_AR.test(words)) return 'female';
  return genderOfName(bot.name) ?? 'male';
}

/** the voice a live call with this agent speaks in: a man's gets Varo, a woman's the server's own (undefined) */
export function liveVoiceFor(bot: { name: string; instructions?: string; job?: string }): string | undefined {
  return guessAgentGender(bot) === 'male' ? MALE_LIVE_VOICE : undefined;
}

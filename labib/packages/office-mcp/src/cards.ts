/**
 * A card the person accepts, for everything the Office manager changes. It is AppuBot's own question card
 * (`AgentBridgeService.open`): it waits in the chat, on the phone and on Telegram until the person answers it, in every
 * approval mode (Auto and Full access included: no mode answers a question for the person). Only the person's answer
 * ("Allow", from the window's `chat.answer`, a method no agent session may call) lets the change through.
 */
import type { CallerContext, OfficeCore } from './core';
import { ANSWERS, MANAGER_FALLBACK, type CardLang } from './cardText';
import { officeLang } from './manager';

export const ALLOW = ANSWERS.en.allow;
export const DONT_ALLOW = ANSWERS.en.deny;

/** The proposer a card names: the manager's own bot name, else "The Office manager" in the card's language. */
export function managerName(core: OfficeCore, a: CallerContext, lang: CardLang = officeLang(core)): string {
  return core.s.bots.get(a.botId)?.name ?? MANAGER_FALLBACK[lang];
}

/** "Allow" in either language lets a change through (a Telegram answer may be typed in either). */
const ALLOW_WORDS: ReadonlySet<string> = new Set([ANSWERS.en.allow.toLowerCase(), ANSWERS.ar.allow]);

/** `unanswered`: no answer in time, or nobody can answer (a hidden turn). Nothing changes unless `allowed`. */
export type Decision = 'allowed' | 'declined' | 'unanswered';

/** The card, its answers in the person's language (`officeLang`); `title` and `lines` come already in that language. */
export async function askPerson(core: OfficeCore, a: CallerContext, title: string, lines: readonly string[], timeoutSec = 600): Promise<Decision> {
  const question = [title, '', ...lines].join('\n');
  const answers = ANSWERS[officeLang(core)];
  const o = await core.s.agentBridge.open(a, { question, options: [answers.allow, answers.deny] }, timeoutSec);
  if (!o) return 'unanswered';
  if (o.declined) return 'declined';
  return ALLOW_WORDS.has(o.answer.trim().toLowerCase()) ? 'allowed' : 'declined';
}

/** What the manager is told when the person did not allow a change. */
export const refusal = (d: Exclude<Decision, 'allowed'>, what: string): string =>
  d === 'declined' ? `The person did not allow it: ${what} was not changed.` : `The person did not answer in time: ${what} was not changed. Ask again only if they ask you to.`;

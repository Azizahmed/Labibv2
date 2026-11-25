/**
 * A card the person accepts, for everything the Office manager changes. It is AppuBot's own question card
 * (`AgentBridgeService.open`): it waits in the chat, on the phone and on Telegram until the person answers it, in every
 * approval mode (Auto and Full access included: no mode answers a question for the person). Only the person's answer
 * ("Allow", from the window's `chat.answer`, a method no agent session may call) lets the change through.
 */
import type { CallerContext, OfficeCore } from './core';

export const ALLOW = 'Allow';
export const DONT_ALLOW = "Don't allow";

/** `unanswered`: no answer in time, or nobody can answer (a hidden turn). Nothing changes unless `allowed`. */
export type Decision = 'allowed' | 'declined' | 'unanswered';

export async function askPerson(core: OfficeCore, a: CallerContext, title: string, lines: readonly string[], timeoutSec = 600): Promise<Decision> {
  const question = [title, '', ...lines].join('\n');
  const o = await core.s.agentBridge.open(a, { question, options: [ALLOW, DONT_ALLOW] }, timeoutSec);
  if (!o) return 'unanswered';
  if (o.declined) return 'declined';
  return o.answer.trim().toLowerCase() === ALLOW.toLowerCase() ? 'allowed' : 'declined';
}

/** What the manager is told when the person did not allow a change. */
export const refusal = (d: Exclude<Decision, 'allowed'>, what: string): string =>
  d === 'declined' ? `The person did not allow it: ${what} was not changed.` : `The person did not answer in time: ${what} was not changed. Ask again only if they ask you to.`;

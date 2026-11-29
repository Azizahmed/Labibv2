/**
 * What waits on you during a call besides an agent's permission prompts: the bot's open questions and cards (`ask_user`,
 * `ask_form`, a Vault item, an app to connect, a routine, a bot or a goal to allow) in the chat's running turns, so the
 * call never has to end to answer them. The desktop's rule, as is (features/voice/voiceCards.ts, `openCards`): a turn
 * that ended takes no answer any more. Pure.
 */
import type { Message, Part, PermissionRequest } from '@appubot/protocol';

export type OpenCard = { messageId: string; part: Extract<Part, { type: 'question' }> };

/** how many of the newest messages are looked through */
const LOOK_BACK = 12;

/** The unanswered questions and cards of the chat's running turns, oldest first. */
export function openCards(messages: readonly Message[]): OpenCard[] {
  const out: OpenCard[] = [];
  for (const m of messages.slice(-LOOK_BACK)) {
    if (m.role !== 'agent' || m.status !== 'streaming') continue;
    for (const p of m.parts) {
      if (p.type === 'question' && p.answer === undefined && !p.declined) out.push({ messageId: m.id, part: p });
    }
  }
  return out;
}

/** Every approval the bot waits on, from this chat or another of its chats (the desktop's call shows them all). */
export function botApprovals(pending: readonly PermissionRequest[], botId: string): PermissionRequest[] {
  return pending.filter((p) => p.botId === botId && !p.resolvedAt);
}

/** What a form card can take on a phone; the rest (secrets, files, codes) is answered on the computer. */
export const PHONE_FIELD_TYPES = ['text', 'longtext', 'number', 'email', 'url', 'phone', 'date', 'time', 'choice', 'multichoice', 'toggle', 'rating'] as const;

/** A form the phone can fill in whole (a plain `form` card whose every field it draws). */
export function phoneCanFill(part: OpenCard['part']): boolean {
  const f = part.form;
  if (!f) return true;
  if (f.kind !== 'form') return false;
  return f.fields.every((x) => (PHONE_FIELD_TYPES as readonly string[]).includes(x.type));
}

/** A form's values as the person filled them, with the required ones that are still empty. */
export function formMissing(part: OpenCard['part'], values: Record<string, string | string[] | boolean>): string[] {
  return (part.form?.fields ?? []).filter((f) => f.required).filter((f) => {
    const v = values[f.id];
    return v === undefined || v === '' || (Array.isArray(v) && !v.length);
  }).map((f) => f.id);
}

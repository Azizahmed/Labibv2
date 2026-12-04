/**
 * What first-run setup needs besides its strings (`./strings.ts`, `labib.setup.*`): the computer said the way each
 * language says it, and a name or price kept whole inside Arabic text.
 */
import { getLocale, t } from '@appubot/chat-core';

/**
 * The computer as a phrase for `{machine}`: English names it ("this Mac", "your PC", "this computer"); Arabic says
 * الجهاز whatever it is, and its "this" and "your" are different words (هذا الجهاز, جهازك), not a prefix.
 */
export function machinePhrase(form: 'this' | 'your', machine: string, lang: string = getLocale()): string {
  if (lang === 'ar') return form === 'this' ? 'هذا الجهاز' : 'جهازك';
  return `${form} ${machine}`;
}

/**
 * A value set into Arabic text (a bot's or team's name, a price, a product), isolated so its own direction can't move
 * the words around it: "SAR 89" or "Aziz’s Cloud Computer" inside an Arabic line, or a number beside one. First strong
 * isolate and pop directional isolate (U+2068, U+2069), which `unicode-bidi: isolate` is for elements. English: as is.
 */
export function iso(value: string, lang: string = getLocale()): string {
  return lang === 'ar' && value ? `\u2068${value}\u2069` : value;
}

/** the phases of a cloud computer that can't be opened which have their own words (the rest: `other`) */
const HELD = new Set(['on-hold', 'export-only', 'suspended', 'failed', 'deleted']);

/**
 * A cloud computer setup can't open (payment on hold, a review, a plan that ended): its badge and line. English keeps
 * Billing's own words (`phaseWords`, with its dates); Arabic says the same without the dates, from `labib.setup.held.*`.
 */
export function heldWords(phase: string, english: { label: string; line: string }, lang: string = getLocale()): { label: string; line: string } {
  if (lang !== 'ar') return english;
  const k = HELD.has(phase) ? phase : 'other';
  return { label: t(`labib.setup.held.${k}`), line: t(`labib.setup.held.${k}.line`) };
}

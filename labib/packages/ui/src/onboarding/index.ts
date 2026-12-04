/**
 * What first-run setup needs besides its strings (`./strings.ts`, `labib.setup.*`): the computer said the way each
 * language says it, and a name or price kept whole inside Arabic text.
 */
import { getLocale } from '@appubot/chat-core';
import { X_ACCOUNT, xFollowUrl } from '@labib/brand';

export { authMethodWords, authVarLabel } from './agentLogin';

/** Labib's X account for setup's Follow step and Settings › About: '' while none is set in `@labib/brand`. */
export const X_URL = xFollowUrl();
export const X_HANDLE = X_URL ? X_ACCOUNT.handle : '';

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

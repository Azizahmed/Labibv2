/**
 * LABIB: the launch gift's words in the window's language. `LAUNCH_GIFT` reads as chat-core's (same shape), each
 * string by its path in Arabic (`labib.ft.gift.<path>`), chat-core's own English otherwise; read at each use, so a
 * language picked later shows at the next draw. The X posts stay as written: they are for X.
 */
import { LAUNCH_GIFT as EN, getLocale, giftEndsText, giftProgressText, t, tn } from '@appubot/chat-core';

type Widen<T> = T extends string ? string : { readonly [K in keyof T]: Widen<T[K]> };
type Words = Widen<typeof EN>;

function said(node: unknown, path: string): unknown {
  if (typeof node === 'string') return t(`labib.ft.gift.${path}`);
  return Object.fromEntries(Object.entries(node as Record<string, unknown>).map(([k, v]) => [k, said(v, path ? `${path}.${k}` : k)]));
}

/** chat-core's `LAUNCH_GIFT`, in the window's language */
export const LAUNCH_GIFT: Words = new Proxy({} as Words, {
  get: (_, key) => (getLocale() === 'ar' ? (said(EN, '') as Record<string | symbol, unknown>) : (EN as unknown as Record<string | symbol, unknown>))[key],
});

/** "Ends in 21 hours" / «ينتهي بعد 21 ساعة» */
export function giftEndsWords(endsAt: number | undefined, now: number, lang: string = getLocale()): string {
  if (lang !== 'ar' || endsAt === undefined) return giftEndsText(endsAt, now);
  const left = endsAt - now;
  if (left <= 60_000) return t('labib.ft.gift.endsSoon');
  const hours = Math.floor(left / 3_600_000);
  if (hours >= 1) return tn('labib.ft.gift.endsHours', hours);
  return tn('labib.ft.gift.endsMinutes', Math.max(1, Math.floor(left / 60_000)));
}

/** what the card says while Start runs */
export function giftProgressWords(step: 'account' | 'install' | undefined, lang: string = getLocale()): string {
  if (lang !== 'ar') return giftProgressText(step);
  return t(step === 'install' ? 'labib.ft.gift.installing' : 'labib.ft.gift.getting');
}

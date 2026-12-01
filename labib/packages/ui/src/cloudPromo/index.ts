/**
 * The sidebar's cloud card in Labib's words and prices: the plans' price comes from the backend's catalog (SAR, VAT
 * included, labib/server/src/plans.ts) and the trial from its `trialDays` (the backend's TRIAL_DAYS); this file only
 * says them, in the window's language. The SAR prices the preview and the dev fake use are @labib/brand's copy.
 */
import { getLocale, t, tn } from '@appubot/chat-core';

export { MEMBER_MONTHLY_HALALAS, PLAN_CURRENCY, PLAN_MONTHLY_HALALAS, sarPrice, type PlanPriceId } from '@labib/brand';

/** A catalog price for a person: English as the backend writes it (`SAR 89`); Arabic `89 ر.س`, in Latin digits. */
export function priceText(p: { amount: number; currency: string; display: string }, lang: string = getLocale()): string {
  if (lang !== 'ar') return p.display;
  const n = p.amount / 100;
  const num = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(n);
  return p.currency === 'SAR' ? `${num} ر.س` : p.display;
}

/** The card's link: "Try free for 3 days" while a first plan starts with a trial, else "See plans". */
export const cloudPromoCta = (trialDays: number): string => (trialDays > 0 ? tn('labib.cloudPromo.try', trialDays) : t('labib.cloudPromo.seePlans'));

/** The price beside it: "then from SAR 89 a month" / "from SAR 89 a month". */
export const cloudPromoFrom = (trialDays: number, cheapest: { amount: number; currency: string; display: string }): string =>
  t(trialDays > 0 ? 'labib.cloudPromo.thenFrom' : 'labib.cloudPromo.from', { price: priceText(cheapest) });

/**
 * The sidebar's cloud card in Labib's words and prices: the plans' price comes from the backend's catalog (SAR, VAT
 * included, labib/server/src/plans.ts) and the trial from its `trialDays` (the backend's TRIAL_DAYS); this file only
 * says them, in the window's language. The SAR prices the preview and the dev fake use are @labib/brand's copy.
 */
import { getLocale, t, tn } from '@appubot/chat-core';
import { iso } from '../onboarding';

export { MEMBER_MONTHLY_HALALAS, PLAN_CURRENCY, PLAN_MONTHLY_HALALAS, sarPrice, type PlanPriceId } from '@labib/brand';

export interface CatalogPriceLike { amount: number; currency: string; display: string }

/** The price the cards say: a plan's own, or an active offer's with how long it lasts and what comes after. */
export type PromoPrice = CatalogPriceLike & {
  /** the offer is for a newcomer's first `months` billing months (absent: a price that goes on) */
  months?: number;
  /** the plan's own price after those months */
  regular?: CatalogPriceLike;
};

/** Lowest active monthly starting price across plans, preferring an active lower offer price (e.g. SAR 44 pre-launch). */
export function cheapestMonthlyPrice(
  plans: readonly { monthly?: CatalogPriceLike | null; offer?: { monthly: CatalogPriceLike; months?: number; endsAt?: number } | null }[] | undefined,
  now = Date.now(),
): PromoPrice | undefined {
  return (plans ?? [])
    .map((p): PromoPrice | undefined => {
      const regular = p.monthly ?? undefined;
      const offer = p.offer;
      if (offer && regular && offer.monthly.currency === regular.currency && offer.monthly.amount < regular.amount && (offer.endsAt === undefined || offer.endsAt >= now)) {
        return offer.months ? { ...offer.monthly, months: offer.months, regular } : offer.monthly;
      }
      return regular;
    })
    .filter((p): p is PromoPrice => !!p)
    .sort((a, b) => a.amount - b.amount)[0];
}

/** A catalog price for a person: English as the backend writes it (`SAR 89`); Arabic `89 ر.س`, in Latin digits. */
export function priceText(p: CatalogPriceLike, lang: string = getLocale()): string {
  if (lang !== 'ar') return p.display;
  const n = p.amount / 100;
  const num = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(n);
  return p.currency === 'SAR' ? `${num} ر.س` : p.display;
}

/** The card's link: "Try free for 3 days" while a first plan starts with a trial, else "See plans". */
export const cloudPromoCta = (trialDays: number): string => (trialDays > 0 ? tn('labib.cloudPromo.try', trialDays) : t('labib.cloudPromo.seePlans'));

/**
 * The price beside it: "then from SAR 89 a month" / "from SAR 89 a month". An offer for a number of months says that
 * instead, "then SAR 44 for the first month": it is not a price that goes on.
 */
export const cloudPromoFrom = (trialDays: number, cheapest: PromoPrice): string => {
  const price = priceText(cheapest);
  if (cheapest.months) return tn(trialDays > 0 ? 'labib.cloudPromo.thenFirst' : 'labib.cloudPromo.first', cheapest.months, { price });
  return t(trialDays > 0 ? 'labib.cloudPromo.thenFrom' : 'labib.cloudPromo.from', { price });
};

/**
 * The price line under setup's cloud button and the Computer tab's (no full stop): "Plans from SAR 89/mo", or under an
 * offer for a number of months, what it costs first and after: "SAR 44 for the first month, then SAR 89 a month".
 */
export const planPriceLine = (trialDays: number, cheapest: PromoPrice): string => {
  const price = iso(priceText(cheapest));
  if (cheapest.months && cheapest.regular) {
    return tn(trialDays > 0 ? 'labib.cloudPromo.afterTrial' : 'labib.cloudPromo.offerLine', cheapest.months, { price, regular: iso(priceText(cheapest.regular)) });
  }
  return t(trialDays > 0 ? 'labib.setup.thenFrom' : 'labib.setup.from', { price });
};

/**
 * The pre-launch offer on Starter, as the pricing and home pages show it. The offer is not in this site's files: the owner
 * switches it on the server (labib/server `STARTER_OFFER*`), and the server's public catalog carries it on the Starter
 * plan while it is on. The pages are built with the plan's own price (lib/plans.ts) and ask the catalog once open
 * (lib/useStarterOffer.ts, components/StarterPrice.tsx); with the offer off, or the server out of reach, it keeps showing the plan's own price.
 */
import { SITE } from '@labib/brand';
import { num, t, tn, type Lang } from './strings';

/** the server's public catalog (no sign-in, no cookie) */
export const CATALOG_URL = `${SITE.api}/v1/billing/catalog?v=2`;

export interface StarterOffer {
  /** the offer's monthly price in SAR */
  price: number;
  /** the billing months a newcomer keeps it for (absent: for as long as they stay on the plan) */
  months?: number;
  /** when the offer closes to newcomers */
  endsAt?: number;
  /** how much lower than the plan's price, in whole percents, rounded down */
  percent: number;
}

/**
 * The offer in a catalog answer, or null: only a SAR price below the plan's own (`regular`, in SAR), on the Starter
 * plan, not past its last day. Anything else reads as no offer.
 */
export function starterOffer(catalog: unknown, regular: number, now: number): StarterOffer | null {
  const plans = (catalog as { plans?: unknown } | null)?.plans;
  if (!Array.isArray(plans)) return null;
  const starter = plans.find((p) => (p as { id?: unknown } | null)?.id === 'starter') as { offer?: { monthly?: { amount?: unknown; currency?: unknown }; months?: unknown; endsAt?: unknown } } | undefined;
  const o = starter?.offer;
  const amount = o?.monthly?.amount;
  if (!o || typeof amount !== 'number' || !Number.isInteger(amount) || amount <= 0 || o.monthly?.currency !== 'SAR') return null;
  const price = amount / 100;
  if (price >= regular) return null;
  const endsAt = typeof o.endsAt === 'number' && Number.isFinite(o.endsAt) ? o.endsAt : undefined;
  if (endsAt !== undefined && endsAt < now) return null;
  const months = typeof o.months === 'number' && Number.isInteger(o.months) && o.months > 0 ? o.months : undefined;
  return { price, percent: Math.floor((1 - price / regular) * 100), ...(months ? { months } : {}), ...(endsAt !== undefined ? { endsAt } : {}) };
}

const day = (lang: Lang, ms: number): string => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-nu-latn-ca-gregory' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Riyadh' }).format(ms);

/** what the card says about the offer: its label, how much is off, the price with how long it lasts and what comes after, and its last day */
export function offerWords(lang: Lang, offer: StarterOffer, regular: number): { badge: string; off: string; line: string; until?: string } {
  const params = { price: num(offer.price), regular: num(regular) };
  return {
    badge: t(lang, 'offer.badge'),
    off: t(lang, 'offer.off', { percent: offer.percent }),
    line: offer.months ? tn(lang, 'offer.first', offer.months, params) : t(lang, 'offer.kept', params),
    ...(offer.endsAt !== undefined ? { until: t(lang, 'offer.until', { date: day(lang, offer.endsAt) }) } : {}),
  };
}

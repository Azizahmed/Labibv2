/**
 * The numbers, prices, dates and names Settings › Account and management (Account, Billing, Usage, Permissions, Team)
 * puts inside its sentences, in the interface's language. AppuBot's helpers (chat-core `cloud.ts`, `paywall.ts`) say
 * them in English only and are shared with the phone and the server, so they stay as they are and the desktop's pages
 * call these instead.
 *
 * English reads exactly as AppuBot's helpers did (the pages' tests pin it). Arabic uses Latin digits (Labib's rule),
 * SAR as `499 ر.س` (as the sidebar's cloud card does, `cloudPromo`), and sets every price, count and Latin name apart
 * (FSI … PDI) so "SAR 199 + 4" or "4 of 5" can't be reordered by the Arabic around them.
 */
import {
  computerDisplayName, getLocale, keepDaysText, moneyText, peopleText, shortDate as enShortDate, t, tn,
} from '@appubot/chat-core';
import type { CloudInterval, CloudPrice } from '@appubot/protocol';

const isAr = (): boolean => getLocale() === 'ar';

/** set apart from the sentence around it in Arabic (FSI … PDI); English is left as it was */
export const iso = (s: string): string => (isAr() && s ? `⁨${s}⁩` : s);

const AR_NUMBER = 'ar-SA-u-nu-latn';
const AR_DATE = 'ar-SA-u-nu-latn-ca-gregory';

/**
 * an amount in a currency's minor units: SAR as the backend's catalog writes it in English ("SAR 499"; chat-core's
 * `moneyText` would say "499 SAR" for a sum it adds up itself, such as a team's seats) and as `499 ر.س` in Arabic, the
 * number and the symbol held together (no-break space) and set apart; other currencies keep chat-core's form
 */
export function moneyWords(minor: number, currency: string): string {
  if (currency.toUpperCase() !== 'SAR') return iso(moneyText(minor, currency));
  const n = new Intl.NumberFormat(isAr() ? AR_NUMBER : 'en-US', { maximumFractionDigits: 2, useGrouping: true }).format(minor / 100);
  return isAr() ? iso(`${n}\u00a0ر.س`) : `SAR ${n}`;
}

/** a catalog price: the backend's English `display`, a SAR sum the way the catalog writes one, Arabic from its amount */
export function priceWords(p: Pick<CloudPrice, 'amount' | 'currency' | 'display'>): string {
  return isAr() || p.currency.toUpperCase() === 'SAR' ? moneyWords(p.amount, p.currency) : p.display;
}

type Per = Pick<CloudPrice, 'amount' | 'currency' | 'display' | 'interval'>;

/** "SAR 499 / month" (a plan card's price) */
export function perWords(p: Per): string {
  const price = priceWords(p);
  if (p.interval === 'month') return t('labib.acct.perMonth', { price });
  if (p.interval === 'year') return t('labib.acct.perYear', { price });
  return isAr() ? price : `${p.display} / ${p.interval}`;
}

/** "SAR 499 a month" (in a sentence) */
export function priceAWord(p: Per): string {
  const price = priceWords(p);
  if (p.interval === 'month') return t('labib.acct.aMonth', { price });
  if (p.interval === 'year') return t('labib.acct.aYear', { price });
  return price;
}

/** "14 Dec" / "14 ديسمبر", the year only when it isn't this one */
export function dateWords(ts: number, now = Date.now()): string {
  if (!isAr()) return enShortDate(ts, now);
  const d = new Date(ts);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  try {
    return d.toLocaleDateString(AR_DATE, { day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) });
  } catch {
    return enShortDate(ts, now);
  }
}

/** "5 people" / "1 person" */
export const peopleWords = (n: number): string => (isAr() ? tn('labib.acct.people', n) : peopleText(n));

/** "one day" / "7 days" (how long a stopped computer is kept) */
export const keepDaysWords = (days: number): string => (isAr() ? tn('labib.acct.days', days) : keepDaysText(days));

/** "Monthly" / "Yearly" */
export const intervalWords = (i: CloudInterval): string => t(i === 'yearly' ? 'labib.acct.yearly' : 'labib.acct.monthly');

/** "Sarthak’s Cloud Computer", "Acme Cloud Computer"; in Arabic the team's name or the person's set apart */
export function computerWords(of: { team: string | null | undefined } | { person: string | null | undefined }): string {
  if (!isAr()) return computerDisplayName(of);
  if ('team' in of) {
    const n = of.team?.trim() ?? '';
    return n ? t('labib.acct.computer.team', { team: iso(n) }) : t('labib.acct.computer.teamless');
  }
  // the person's own computer is only ever shown to them: "your cloud computer", whatever their name
  return t('labib.acct.computer.own');
}

/** "Acme’s Labib computer" (in a sentence) */
export function teamComputerWords(teamName: string | undefined): string {
  const n = teamName?.trim();
  return n ? t('labib.acct.teamComputer', { team: iso(n) }) : t('labib.acct.teamComputerNone');
}

/** "4 vCPU · 8 GB RAM · 20 GB disk" (a plan's size) */
export const shapeWords = (s: { cpu: number; memory: number; disk: number }): string =>
  t('labib.acct.shape', { memory: s.memory, cpu: s.cpu, disk: s.disk });

/** a question in the interface's language ("Upgrade to Pro?" / "…؟") */
export const question = (label: string): string => t('labib.acct.question', { label });

/** the pieces of a line joined as the interface joins them ("a · b") */
export const joinWords = (parts: readonly string[]): string => parts.filter(Boolean).join(' · ');

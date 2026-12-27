/**
 * Labib's cloud plans' prices: SAR, in halalas, VAT included, a month (yearly is ten months). The backend's catalog
 * (labib/server/src/plans.ts, served to the app) is what a person is shown and charged; this copy feeds what has no
 * backend to ask: the window's mock preview and the core's dev fake backend (APPUBOT_CLOUD_FAKE). plans.test.ts holds
 * it equal to the backend's table.
 *
 * `PLAN_AGENTS_AT_ONCE` is what the plan cards say in place of the machine's CPU and memory (the catalog carries no
 * such number): the backend's `agentsAtOnce`, which the cloud computer holds to. The same test holds it equal too.
 */
export const PLAN_CURRENCY = 'SAR';

export const PLAN_MONTHLY_HALALAS = {
  starter: 8_900, pro: 19_900, max: 29_900, ultra: 40_900,
  team: 19_900, business: 29_900, scale: 40_900,
} as const;

/** the most agents working at the same time on each plan's computer (a Work plan's is its personal twin's) */
export const PLAN_AGENTS_AT_ONCE = {
  starter: 2, pro: 5, max: 11, ultra: 25,
  team: 5, business: 11, scale: 25,
} as const;

/** the largest number of agents any plan works at the same time: with it, there is no larger plan to look at */
export const MOST_AGENTS_AT_ONCE: number = Math.max(...Object.values(PLAN_AGENTS_AT_ONCE));

/**
 * the hours of spoken replies each plan includes a month (the backend's `voiceHoursMonthly`, which is what counts; the
 * plan cards say this copy, and plans.test.ts holds it equal)
 */
export const PLAN_VOICE_HOURS = {
  starter: 2, pro: 5, max: 10, ultra: 20,
  team: 5, business: 10, scale: 20,
} as const;

/** the photos each plan includes a month (the backend's `photosMonthly`, which is what counts; held equal by plans.test.ts) */
export const PLAN_PHOTOS = {
  starter: 100, pro: 200, max: 400, ultra: 1000,
  team: 200, business: 400, scale: 1000,
} as const;

/** what each member after the first adds a month to a Work plan */
export const MEMBER_MONTHLY_HALALAS = 7_500;

export type PlanPriceId = keyof typeof PLAN_MONTHLY_HALALAS;

/** A price as the backend's catalog writes one (`priceOf` there): `SAR 89`, VAT included. */
export function sarPrice<I extends string>(halalas: number, interval: I): { amount: number; currency: string; display: string; interval: I; taxInclusive: boolean } {
  const sar = Math.round(halalas) / 100;
  return { amount: Math.round(halalas), currency: PLAN_CURRENCY, display: `SAR ${Number.isInteger(sar) ? sar : sar.toFixed(2)}`, interval, taxInclusive: true };
}

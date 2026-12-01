/**
 * Labib's cloud plans' prices: SAR, in halalas, VAT included, a month (yearly is ten months). The backend's catalog
 * (labib/server/src/plans.ts, served to the app) is what a person is shown and charged; this copy feeds what has no
 * backend to ask: the window's mock preview and the core's dev fake backend (APPUBOT_CLOUD_FAKE). plans.test.ts holds
 * it equal to the backend's table.
 */
export const PLAN_CURRENCY = 'SAR';

export const PLAN_MONTHLY_HALALAS = {
  starter: 8_900, pro: 19_900, max: 29_900, ultra: 40_900,
  team: 19_900, business: 29_900, scale: 40_900,
} as const;

/** what each member after the first adds a month to a Work plan */
export const MEMBER_MONTHLY_HALALAS = 7_500;

export type PlanPriceId = keyof typeof PLAN_MONTHLY_HALALAS;

/** A price as the backend's catalog writes one (`priceOf` there): `SAR 89`, VAT included. */
export function sarPrice<I extends string>(halalas: number, interval: I): { amount: number; currency: string; display: string; interval: I; taxInclusive: boolean } {
  const sar = Math.round(halalas) / 100;
  return { amount: Math.round(halalas), currency: PLAN_CURRENCY, display: `SAR ${Number.isInteger(sar) ? sar : sar.toFixed(2)}`, interval, taxInclusive: true };
}

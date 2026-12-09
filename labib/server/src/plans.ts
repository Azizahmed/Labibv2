import {
  CATALOG_PLANS_V1, CLOUD_TEAM_MEMBERS, cloudPaidSeats, isWorkPlan,
  type CloudCatalog, type CloudInterval, type CloudPlanId, type CloudPrice, type CloudShape, type CloudWorkPlanId,
} from '@appubot/protocol';

/**
 * The plans and what they cost (docs/PLAN.md, section 6). Prices are in SAR, in halalas (the minor unit), VAT (15%)
 * INCLUDED: what the customer is charged is what the catalog shows.
 *
 * AppuBot's plan ids are kept (the client validates them strictly: `CloudPlanId`), with Labib's tiers behind them:
 *   starter = أساسي 89, pro = احترافي 199, max = متقدم 299, ultra = أعمال 409.
 * Work plans (Team, Business, Scale) take the shape and base price of Pro, Max and Ultra, plus 75 SAR a month for every
 * member after the first (PLAN.md section 6: "75 ر.س لكل عضو إضافي"). Assumption: PLAN.md does not name the Work
 * plans; this mapping is ours. Yearly is ten months' price ("two months free").
 */
export const CURRENCY = 'SAR';
export const VAT_RATE = 0.15;
export const MEMBER_MONTHLY_HALALAS = 7_500;

/**
 * PLACEHOLDER, THE OWNER'S OPEN DECISION (logged item 77, 2026-12-09): how many hours of spoken replies a paid plan
 * includes each month has not been decided. Every plan below carries this value until it is; 0 means a paid plan adds
 * nothing to the 15 free minutes and the hours a person buys. To decide: put each plan's own number in its
 * `voiceHoursMonthly`. Cost basis: about USD 1.08 per spoken hour on Gemini 4 Live.
 */
export const VOICE_HOURS_UNDECIDED = 0;

export interface PlanDef {
  id: CloudPlanId; name: string; nameAr: string; blurb: string; shape: CloudShape;
  /** hours of spoken replies the plan includes each month (`VOICE_HOURS_UNDECIDED` until the owner decides) */
  voiceHoursMonthly: number;
  /** the monthly price, VAT included, in halalas (a Work plan's: the base, the first member included) */
  monthly: number;
  /** order of size, for up/down */
  rank: number;
  maxMembers?: number;
}

export const PLANS: Record<CloudPlanId, PlanDef> = {
  starter: { id: 'starter', voiceHoursMonthly: VOICE_HOURS_UNDECIDED, name: 'Starter', nameAr: 'أساسي', blurb: 'A few bots, routines and Telegram, running in the cloud around the clock.', shape: { cpu: 2, memory: 4, disk: 12 }, monthly: 8_900, rank: 1 },
  pro: { id: 'pro', voiceHoursMonthly: VOICE_HOURS_UNDECIDED, name: 'Pro', nameAr: 'احترافي', blurb: 'Bots that spend the day in a browser and your apps, on a cloud computer.', shape: { cpu: 4, memory: 8, disk: 20 }, monthly: 19_900, rank: 2 },
  max: { id: 'max', voiceHoursMonthly: VOICE_HOURS_UNDECIDED, name: 'Max', nameAr: 'متقدم', blurb: 'Many bots at once, heavy websites, long jobs and big files, all in the cloud.', shape: { cpu: 4, memory: 16, disk: 40 }, monthly: 29_900, rank: 3 },
  ultra: { id: 'ultra', voiceHoursMonthly: VOICE_HOURS_UNDECIDED, name: 'Ultra', nameAr: 'أعمال', blurb: 'The biggest computer in the cloud, for bots that never stop.', shape: { cpu: 4, memory: 32, disk: 80 }, monthly: 40_900, rank: 4 },
  team: { id: 'team', voiceHoursMonthly: VOICE_HOURS_UNDECIDED, name: 'Team', nameAr: 'فريق', blurb: 'A small team sharing bots, routines and apps on one computer in the cloud.', shape: { cpu: 4, memory: 8, disk: 20 }, monthly: 19_900, rank: 1, maxMembers: 5 },
  business: { id: 'business', voiceHoursMonthly: VOICE_HOURS_UNDECIDED, name: 'Business', nameAr: 'شركة', blurb: 'A growing team with busy bots all day, on one computer in the cloud.', shape: { cpu: 4, memory: 16, disk: 40 }, monthly: 29_900, rank: 2, maxMembers: 15 },
  scale: { id: 'scale', voiceHoursMonthly: VOICE_HOURS_UNDECIDED, name: 'Scale', nameAr: 'مؤسسة', blurb: 'The biggest computer in the cloud, for teams whose bots never stop.', shape: { cpu: 4, memory: 32, disk: 80 }, monthly: 40_900, rank: 3, maxMembers: 30 },
};
export const PERSONAL_ORDER: CloudPlanId[] = ['starter', 'pro', 'max', 'ultra'];
export const WORK_ORDER: CloudWorkPlanId[] = ['team', 'business', 'scale'];

export const planIsWork = (id: string): id is CloudWorkPlanId => isWorkPlan(id);

/** the price of one billing period in halalas: the plan, the interval, and for a Work plan its seats */
export function periodAmount(plan: CloudPlanId, interval: CloudInterval, seats?: number): number {
  const p = PLANS[plan];
  const monthly = p.monthly + (planIsWork(plan) ? MEMBER_MONTHLY_HALALAS * cloudPaidSeats(seats ?? CLOUD_TEAM_MEMBERS.min) : 0);
  return monthly * (interval === 'yearly' ? 10 : 1);
}

/** VAT inside a gross amount (halalas) */
export const vatIn = (gross: number): number => Math.round(gross - gross / (1 + VAT_RATE));
export const netOf = (gross: number): number => gross - vatIn(gross);

export const halalasToSar = (h: number): number => Math.round(h) / 100;

export function priceOf(amount: number, interval: CloudPrice['interval']): CloudPrice {
  const sar = amount / 100;
  return { amount, currency: CURRENCY, display: `SAR ${Number.isInteger(sar) ? sar : sar.toFixed(2)}`, interval, taxInclusive: true };
}
export const per = (i: CloudInterval): CloudPrice['interval'] => (i === 'yearly' ? 'year' : 'month');
export const planPrice = (plan: CloudPlanId, interval: CloudInterval, seats?: number): CloudPrice => priceOf(periodAmount(plan, interval, seats), per(interval));

export function periodLengthMs(interval: CloudInterval): number {
  return (interval === 'yearly' ? 365 : 30) * 86_400_000;
}

/** up or down by size, then by interval (yearly is the "up"), then by seats */
export function changeKind(from: { plan: CloudPlanId; interval: CloudInterval; seats?: number }, to: { plan: CloudPlanId; interval: CloudInterval; seats?: number }): 'upgrade' | 'downgrade' | 'same' {
  const a = PLANS[from.plan].rank, b = PLANS[to.plan].rank;
  if (b !== a) return b > a ? 'upgrade' : 'downgrade';
  if (from.interval !== to.interval) return to.interval === 'yearly' ? 'upgrade' : 'downgrade';
  const s0 = from.seats ?? 0, s1 = to.seats ?? s0;
  if (s1 !== s0) return s1 > s0 ? 'upgrade' : 'downgrade';
  return 'same';
}

export function catalog(now: number, opts: { version: number; trialDays: number; trialPriceHalalas: number }): CloudCatalog {
  const personal = PERSONAL_ORDER.filter((id) => opts.version >= 2 || (CATALOG_PLANS_V1 as readonly string[]).includes(id));
  return {
    plans: personal.map((id) => ({ id, name: PLANS[id].name, blurb: PLANS[id].blurb, shape: PLANS[id].shape, monthly: planPrice(id, 'monthly'), yearly: planPrice(id, 'yearly') })),
    asOf: now,
    work: {
      plans: WORK_ORDER.map((id) => ({
        id, name: PLANS[id].name, blurb: PLANS[id].blurb, shape: PLANS[id].shape,
        base: { monthly: planPrice(id, 'monthly', 1), yearly: planPrice(id, 'yearly', 1) },
        perMember: { monthly: priceOf(MEMBER_MONTHLY_HALALAS, 'month'), yearly: priceOf(MEMBER_MONTHLY_HALALAS * 10, 'year') },
        minMembers: CLOUD_TEAM_MEMBERS.min, maxMembers: PLANS[id].maxMembers!,
      })),
      members: { ...CLOUD_TEAM_MEMBERS },
    },
    ...(opts.trialDays > 0 ? { trialDays: opts.trialDays, trialPrice: priceOf(opts.trialPriceHalalas, 'once') } : {}),
  };
}

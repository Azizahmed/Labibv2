import {
  CATALOG_PLANS_V1, CLOUD_TEAM_MEMBERS, cloudPaidSeats, isWorkPlan,
  type CloudCatalog, type CloudInterval, type CloudPlanId, type CloudPrice, type CloudShape, type CloudWorkPlanId,
} from '@appubot/protocol';

/**
 * The plans and what they cost (docs/PLAN.md, section 6). Prices are in SAR, in halalas (the minor unit), VAT (15%)
 * INCLUDED: what the customer is charged is what the catalog shows.
 *
 * AppuBot's plan ids are kept (the client validates them strictly: `CloudPlanId`), with Labib's tiers behind them:
 *   starter = أساسي 89, pro = احترافي 199, max = متقدم 299, ultra = قصوى 409.
 * Work plans (Team فريق, Business مؤسسة, Scale شركة: in Saudi Arabia a مؤسسة is smaller than a شركة) take the shape and base price of Pro, Max and Ultra, plus 75 SAR a month for every
 * member after the first (PLAN.md section 6: "75 ر.س لكل عضو إضافي"). Assumption: PLAN.md does not name the Work
 * plans; this mapping is ours. Yearly is ten months' price ("two months free").
 *
 * What a person reads about a plan is how many agents work at the same time (`agentsAtOnce`: 2, 5, 11, 25; a Work plan's
 * is its personal twin's), never the machine's CPU or memory. The computer holds to that number: every heartbeat's answer
 * carries it (`ComputersService.heartbeat`), and the core refuses a turn past it (ChatService `makeRoomForSession`).
 */
export const CURRENCY = 'SAR';
export const VAT_RATE = 0.15;
export const MEMBER_MONTHLY_HALALAS = 7_500;

export interface PlanDef {
  id: CloudPlanId; name: string; nameAr: string; blurb: string; shape: CloudShape;
  /**
   * hours of spoken replies the plan includes each month (the owner's decision, 2026-12-10): 2, 5, 10 and 20 by price,
   * a team plan's as the personal plan of the same price. Cost basis: about USD 1.08 per spoken hour on Gemini 4 Live.
   */
  voiceHoursMonthly: number;
  /**
   * photos the plan includes each month (the owner's decision, 2026-12-27): 100, 200, 400 and 1000 by price, a team plan's
   * as the personal plan of the same price. Cost basis: USD 0.01 a photo on Muse Image 2 (config.ts `PHOTO_MODEL`).
   */
  photosMonthly: number;
  /** the monthly price, VAT included, in halalas (a Work plan's: the base, the first member included) */
  monthly: number;
  /** the most agents working at the same time on the plan's computer */
  agentsAtOnce: number;
  /** order of size, for up/down */
  rank: number;
  maxMembers?: number;
}

export const PLANS: Record<CloudPlanId, PlanDef> = {
  starter: { id: 'starter', name: 'Starter', nameAr: 'أساسي', blurb: 'Your agents keep working in the cloud while your computer is off.', shape: { cpu: 2, memory: 4, disk: 12 }, monthly: 8_900, agentsAtOnce: 2, voiceHoursMonthly: 2, photosMonthly: 100, rank: 1 },
  pro: { id: 'pro', name: 'Pro', nameAr: 'احترافي', blurb: 'For agents that spend the day in a browser and your apps.', shape: { cpu: 4, memory: 8, disk: 20 }, monthly: 19_900, agentsAtOnce: 5, voiceHoursMonthly: 5, photosMonthly: 200, rank: 2 },
  max: { id: 'max', name: 'Max', nameAr: 'متقدم', blurb: 'For many agents at once, heavy websites and long jobs.', shape: { cpu: 4, memory: 16, disk: 40 }, monthly: 29_900, agentsAtOnce: 11, voiceHoursMonthly: 10, photosMonthly: 400, rank: 3 },
  ultra: { id: 'ultra', name: 'Ultra', nameAr: 'قصوى', blurb: 'Our largest plan, for a whole team of agents at work.', shape: { cpu: 4, memory: 32, disk: 80 }, monthly: 40_900, agentsAtOnce: 25, voiceHoursMonthly: 20, photosMonthly: 1000, rank: 4 },
  team: { id: 'team', name: 'Team', nameAr: 'شركة صغيرة', blurb: 'A small team sharing agents, routines and apps.', shape: { cpu: 4, memory: 8, disk: 20 }, monthly: 19_900, agentsAtOnce: 5, voiceHoursMonthly: 5, photosMonthly: 200, rank: 1, maxMembers: 5 },
  business: { id: 'business', name: 'Business', nameAr: 'شركة متوسطة', blurb: 'A growing team whose agents are busy all day.', shape: { cpu: 4, memory: 16, disk: 40 }, monthly: 29_900, agentsAtOnce: 11, voiceHoursMonthly: 10, photosMonthly: 400, rank: 2, maxMembers: 15 },
  scale: { id: 'scale', name: 'Scale', nameAr: 'شركة كبيرة', blurb: 'Our largest team plan, for a company with many agents at work.', shape: { cpu: 4, memory: 32, disk: 80 }, monthly: 40_900, agentsAtOnce: 25, voiceHoursMonthly: 20, photosMonthly: 1000, rank: 3, maxMembers: 30 },
};
export const PERSONAL_ORDER: CloudPlanId[] = ['starter', 'pro', 'max', 'ultra'];
export const WORK_ORDER: CloudWorkPlanId[] = ['team', 'business', 'scale'];

export const planIsWork = (id: string): id is CloudWorkPlanId => isWorkPlan(id);

/**
 * The plans a first plan's free trial exists for (the owner's decision, 2026-12-10): Starter only. Every other plan,
 * personal or team, is paid for at checkout. Decided here by plan id and nowhere else: what an app sends or shows
 * never makes a trial.
 */
export const TRIAL_PLANS: readonly CloudPlanId[] = ['starter'];
export const planHasTrial = (id: CloudPlanId): boolean => TRIAL_PLANS.includes(id);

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

/**
 * The pre-launch offer (the owner's decisions, 2026-12-10): Starter, paid monthly, at a lower price for the first billing
 * months of someone who joins while it is on. The owner sets it in the server's environment (config.ts `STARTER_OFFER*`);
 * `PLANS.starter.monthly` stays the real price. Yearly has no offer: a year of Starter costs what it did.
 */
export const OFFER_PLAN: CloudPlanId = 'starter';
export interface Offer { priceHalalas: number; /** billing months at that price; 0: no limit */ months: number; /** closed to newcomers after this moment (null: until switched off) */ endsAt: number | null }
export const offerFits = (plan: CloudPlanId, interval: CloudInterval): boolean => plan === OFFER_PLAN && interval === 'monthly';
/** the offer as a newcomer meets it at `now`: null when off, or past its last day */
export const offerAt = (offer: Offer | null, now: number): Offer | null => (offer && (offer.endsAt === null || now <= offer.endsAt) ? offer : null);

export function catalog(now: number, opts: { version: number; trialDays: number; trialPriceHalalas: number; offer?: Offer | null; /** company plans are shown but not sold yet */ companySoon?: boolean }): CloudCatalog {
  const personal = PERSONAL_ORDER.filter((id) => opts.version >= 2 || (CATALOG_PLANS_V1 as readonly string[]).includes(id));
  const offer = opts.offer ?? null;
  return {
    plans: personal.map((id) => ({
      id, name: PLANS[id].name, blurb: PLANS[id].blurb, shape: PLANS[id].shape, monthly: planPrice(id, 'monthly'), yearly: planPrice(id, 'yearly'),
      ...(offer && id === OFFER_PLAN ? { offer: { monthly: priceOf(offer.priceHalalas, 'month'), ...(offer.months > 0 ? { months: offer.months } : {}), ...(offer.endsAt !== null ? { endsAt: offer.endsAt } : {}) } } : {}),
    })),
    asOf: now,
    work: {
      plans: WORK_ORDER.map((id) => ({
        id, name: PLANS[id].name, blurb: PLANS[id].blurb, shape: PLANS[id].shape,
        base: { monthly: planPrice(id, 'monthly', 1), yearly: planPrice(id, 'yearly', 1) },
        perMember: { monthly: priceOf(MEMBER_MONTHLY_HALALAS, 'month'), yearly: priceOf(MEMBER_MONTHLY_HALALAS * 10, 'year') },
        minMembers: CLOUD_TEAM_MEMBERS.min, maxMembers: PLANS[id].maxMembers!,
      })),
      members: { ...CLOUD_TEAM_MEMBERS },
      ...(opts.companySoon ? { soon: true } : {}),
    },
    ...(opts.trialDays > 0 ? { trialDays: opts.trialDays, trialPlans: [...TRIAL_PLANS], trialPrice: priceOf(opts.trialPriceHalalas, 'once') } : {}),
  };
}

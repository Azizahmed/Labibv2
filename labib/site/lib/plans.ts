/**
 * The plans the pricing page shows. The source of truth is labib/server/src/plans.ts (halalas, VAT included);
 * test/plans.test.ts reads that file and fails when these numbers drift from it.
 */
export const VAT_PERCENT = 15;
/** a Work plan's price for each member after the first, a month, in SAR */
export const MEMBER_MONTHLY_SAR = 75;
/** a yearly plan costs this many months */
export const YEARLY_MONTHS = 10;

export interface Shape { cpu: number; memory: number; disk: number }
export interface CloudPlan {
  id: 'starter' | 'pro' | 'max' | 'ultra';
  monthly: number;
  shape: Shape;
  /** the most agents working at the same time (the server's `agentsAtOnce`, which the cloud computer holds to) */
  agents: number;
  /** hours of spoken replies included each month (the server's `voiceHoursMonthly`) */
  voiceHours: number;
  /** photos included each month (the server's `photosMonthly`) */
  photos: number;
  recommended?: boolean;
}
export interface WorkPlan {
  id: 'team' | 'business' | 'scale';
  /** the monthly base, the first member included */
  monthly: number;
  shape: Shape;
  maxMembers: number;
  /** the most agents working at the same time, as the personal plan of the same size */
  agents: number;
  /** hours of spoken replies included each month, as the personal plan of the same price */
  voiceHours: number;
  /** photos included each month, as the personal plan of the same price */
  photos: number;
}

export const PERSONAL: CloudPlan[] = [
  { id: 'starter', monthly: 89, shape: { cpu: 2, memory: 4, disk: 12 }, agents: 2, voiceHours: 2, photos: 100 },
  { id: 'pro', monthly: 199, shape: { cpu: 4, memory: 8, disk: 20 }, agents: 5, voiceHours: 5, photos: 200, recommended: true },
  { id: 'max', monthly: 299, shape: { cpu: 4, memory: 16, disk: 40 }, agents: 11, voiceHours: 10, photos: 400 },
  { id: 'ultra', monthly: 409, shape: { cpu: 4, memory: 32, disk: 80 }, agents: 25, voiceHours: 20, photos: 1000 },
];

export const WORK: WorkPlan[] = [
  { id: 'team', monthly: 199, shape: { cpu: 4, memory: 8, disk: 20 }, maxMembers: 5, agents: 5, voiceHours: 5, photos: 200 },
  { id: 'business', monthly: 299, shape: { cpu: 4, memory: 16, disk: 40 }, maxMembers: 15, agents: 11, voiceHours: 10, photos: 400 },
  { id: 'scale', monthly: 409, shape: { cpu: 4, memory: 32, disk: 80 }, maxMembers: 30, agents: 25, voiceHours: 20, photos: 1000 },
];

/** the plan a card says it builds on ("Everything in Starter, plus"); the first team plan builds on none */
export const BEFORE: Record<CloudPlan['id'] | WorkPlan['id'], 'free' | CloudPlan['id'] | WorkPlan['id'] | null> = {
  starter: 'free', pro: 'starter', max: 'pro', ultra: 'max', team: null, business: 'team', scale: 'business',
};
/** the largest team a plan takes; a bigger one writes to us */
export const MAX_TEAM = Math.max(...WORK.map((p) => p.maxMembers));

/** the smallest team, and the one the page opens with (the server's `minMembers` and the app's `CLOUD_TEAM_MEMBERS.default`) */
export const MIN_TEAM = 2;
export const TEAM_START = 5;

export const yearly = (monthly: number): number => monthly * YEARLY_MONTHS;
/** a Work plan's monthly price for a team of `people` */
export const teamMonthly = (plan: WorkPlan, people: number): number => plan.monthly + MEMBER_MONTHLY_SAR * Math.max(0, people - 1);

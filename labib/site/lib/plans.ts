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
  /** about how many agents work at once (the earlier site's guide); `more`: "or more" */
  agents: { count: number; more?: boolean };
  recommended?: boolean;
}
export interface WorkPlan {
  id: 'team' | 'business' | 'scale';
  /** the monthly base, the first member included */
  monthly: number;
  shape: Shape;
  maxMembers: number;
}

export const PERSONAL: CloudPlan[] = [
  { id: 'starter', monthly: 89, shape: { cpu: 2, memory: 4, disk: 12 }, agents: { count: 4 } },
  { id: 'pro', monthly: 199, shape: { cpu: 4, memory: 8, disk: 20 }, agents: { count: 8 }, recommended: true },
  { id: 'max', monthly: 299, shape: { cpu: 4, memory: 16, disk: 40 }, agents: { count: 15, more: true } },
  { id: 'ultra', monthly: 409, shape: { cpu: 4, memory: 32, disk: 80 }, agents: { count: 30, more: true } },
];

export const WORK: WorkPlan[] = [
  { id: 'team', monthly: 199, shape: { cpu: 4, memory: 8, disk: 20 }, maxMembers: 5 },
  { id: 'business', monthly: 299, shape: { cpu: 4, memory: 16, disk: 40 }, maxMembers: 15 },
  { id: 'scale', monthly: 409, shape: { cpu: 4, memory: 32, disk: 80 }, maxMembers: 30 },
];

export const yearly = (monthly: number): number => monthly * YEARLY_MONTHS;
/** a Work plan's monthly price for a team of `people` */
export const teamMonthly = (plan: WorkPlan, people: number): number => plan.monthly + MEMBER_MONTHLY_SAR * Math.max(0, people - 1);

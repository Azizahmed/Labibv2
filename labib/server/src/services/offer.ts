import type { Ctx } from '../context';
import type { SubscriptionOfferRow, SubscriptionRow } from '../db/tables';
import { offerFits, periodAmount } from '../plans';

/**
 * The offer price a subscription holds (the pre-launch offer on Starter, plans.ts). Someone who joins while the offer is on
 * keeps its price for a number of billing months, whatever the offer's setting says later: what they were promised at
 * checkout is written on a row beside their subscription (`subscription_offers`) and counted down as each month is
 * charged. Leaving Starter monthly ends it.
 */

/** does this row still set the subscription's price: on the offer's plan, with months left */
export const offerHolds = (sub: Pick<SubscriptionRow, 'plan' | 'interval'>, row: SubscriptionOfferRow | undefined): SubscriptionOfferRow | undefined =>
  (row && offerFits(sub.plan, sub.interval) && (row.monthsLeft === null || row.monthsLeft > 0) ? row : undefined);

/** the offer this subscription is charged under as it stands (none: its plan's own price) */
export async function offerOf(ctx: Ctx, sub: SubscriptionRow | undefined): Promise<SubscriptionOfferRow | undefined> {
  if (!sub || !offerFits(sub.plan, sub.interval)) return undefined;
  return offerHolds(sub, await ctx.repo.subscriptionOffers.get(sub.id));
}

/** what one period of this subscription is charged, in halalas: nothing for a free plan, the offer's price while it holds, else the plan's */
export const dueAmount = (sub: { plan: SubscriptionRow['plan']; interval: SubscriptionRow['interval']; seats?: number | null | undefined; free?: SubscriptionRow['free'] }, offer: SubscriptionOfferRow | undefined): number =>
  (sub.free ? 0 : offer ? offer.priceHalalas : periodAmount(sub.plan, sub.interval, sub.seats ?? undefined));

/** a renewal that wasn't paid is charged again this long after the last try */
export const RENEWAL_RETRY_MS = 12 * 3_600_000;

/** what a subscription's next renewal is: the plan it is for (a change that waits applies with it) and what it costs */
export interface NextCharge { plan: SubscriptionRow['plan']; interval: SubscriptionRow['interval']; seats?: number; /** the plan stays as it is */ stays: boolean; offer?: SubscriptionOfferRow; amount: number }
export async function nextCharge(ctx: Ctx, sub: SubscriptionRow): Promise<NextCharge> {
  const { plan, interval } = sub.scheduledChange ?? sub;
  const seats = sub.scheduledChange?.seats ?? sub.seats ?? undefined;
  const stays = plan === sub.plan && interval === sub.interval;
  // the offer's price while its months last, for a plan that stays as it is
  const offer = stays ? await offerOf(ctx, sub) : undefined;
  return { plan, interval, ...(seats !== undefined ? { seats } : {}), stays, ...(offer ? { offer } : {}), amount: dueAmount({ plan, interval, seats }, offer) };
}

/** a subscription starts under the offer: `monthsLeft` months still to charge at its price (null: no limit) */
export async function grantOffer(ctx: Ctx, subscriptionId: string, priceHalalas: number, monthsLeft: number | null): Promise<void> {
  if (monthsLeft !== null && monthsLeft <= 0) { await clearOffer(ctx, subscriptionId); return; }
  const had = await ctx.repo.subscriptionOffers.get(subscriptionId);
  if (had) await ctx.repo.subscriptionOffers.update(subscriptionId, { priceHalalas, monthsLeft, since: ctx.clock() });
  else await ctx.repo.subscriptionOffers.insert({ id: subscriptionId, priceHalalas, monthsLeft, since: ctx.clock() });
}

/** a month was charged at the offer's price: what is left after it (null: no limit). A number, not one less, so it can be written twice */
export async function setOfferMonths(ctx: Ctx, subscriptionId: string, left: number | null): Promise<void> {
  if (left === null) return;
  if (left <= 0) await clearOffer(ctx, subscriptionId);
  else await ctx.repo.subscriptionOffers.update(subscriptionId, { monthsLeft: left });
}

/** the subscription left the offer's plan, or ended */
export async function clearOffer(ctx: Ctx, subscriptionId: string): Promise<void> {
  if (await ctx.repo.subscriptionOffers.get(subscriptionId)) await ctx.repo.subscriptionOffers.delete(subscriptionId);
}

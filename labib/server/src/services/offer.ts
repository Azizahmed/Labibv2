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

/** a subscription starts under the offer: `monthsLeft` months still to charge at its price (null: no limit) */
export async function grantOffer(ctx: Ctx, subscriptionId: string, priceHalalas: number, monthsLeft: number | null): Promise<void> {
  if (monthsLeft !== null && monthsLeft <= 0) { await clearOffer(ctx, subscriptionId); return; }
  const had = await ctx.repo.subscriptionOffers.get(subscriptionId);
  if (had) await ctx.repo.subscriptionOffers.update(subscriptionId, { priceHalalas, monthsLeft, since: ctx.clock() });
  else await ctx.repo.subscriptionOffers.insert({ id: subscriptionId, priceHalalas, monthsLeft, since: ctx.clock() });
}

/** one month was charged at the offer's price */
export async function spendOfferMonth(ctx: Ctx, offer: SubscriptionOfferRow): Promise<void> {
  if (offer.monthsLeft === null) return;
  if (offer.monthsLeft <= 1) await ctx.repo.subscriptionOffers.delete(offer.id);
  else await ctx.repo.subscriptionOffers.update(offer.id, { monthsLeft: offer.monthsLeft - 1 });
}

/** the subscription left the offer's plan, or ended */
export async function clearOffer(ctx: Ctx, subscriptionId: string): Promise<void> {
  if (await ctx.repo.subscriptionOffers.get(subscriptionId)) await ctx.repo.subscriptionOffers.delete(subscriptionId);
}

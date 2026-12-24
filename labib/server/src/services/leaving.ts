/**
 * Accounts on their way out (services/deletion.ts), as the billing sees them: from the moment a person asks for deletion
 * nothing is charged to their card any more, whoever's plan it pays for, and money that still arrives goes back.
 */
import type { PaymentEvent } from '../adapters/payment/types';
import type { Ctx } from '../context';
import type { PaymentRow, SubscriptionRow } from '../db/tables';
import { E } from '../errors';
import { errMessage } from '../util';

/** the person asked for their account to be deleted (and didn't call it off), or it is deleted */
export async function isLeaving(ctx: Ctx, accountId: string): Promise<boolean> {
  const row = await ctx.repo.accountDeletions.get(accountId);
  if (row && row.status !== 'asking' && row.status !== 'undone') return true;
  return !!(await ctx.repo.accounts.get(accountId))?.deletedAt;
}

/** nothing new is bought by someone who is leaving */
export async function refuseLeaving(ctx: Ctx, accountId: string): Promise<void> {
  if (await isLeaving(ctx, accountId)) throw E.conflict('Your account is set to be deleted. Call that off first, from your account page.');
}

/** whose card a subscription's token is: who paid its newest checkout (a team's may be another admin's than the one asking) */
export async function cardOwner(ctx: Ctx, sub: SubscriptionRow): Promise<string | null> {
  const paid = (await ctx.repo.payments.find({ subscriptionId: sub.id, purpose: 'checkout', status: 'approved' }, { orderBy: ['createdAt', 'desc'], limit: 1 }))[0];
  return paid?.accountId ?? null;
}

/** may this subscription's card be charged: not when it is the card of someone who is leaving (`accountId`: who it is charged for, when nobody is known to have put it there) */
export async function mayCharge(ctx: Ctx, sub: SubscriptionRow, accountId: string): Promise<boolean> {
  return !(await isLeaving(ctx, (await cardOwner(ctx, sub)) ?? accountId));
}

/**
 * A payment page opened before the person asked for deletion was paid after: nothing is started for it. It is written down
 * as paid (it was) and sent back; the operators hear of it either way.
 */
export async function giveBack(ctx: Ctx, pay: PaymentRow, ev: PaymentEvent, refund: (orderId: string) => Promise<unknown>): Promise<void> {
  await ctx.repo.payments.update(pay.id, { status: 'approved', providerTxnId: ev.transactionId, updatedAt: ctx.clock() });
  let how = 'It was refunded';
  try { await refund(pay.id); } catch (e) { how = `The refund did not work (${errMessage(e)}): do it by hand, pnpm --filter @labib/server refund ${pay.id}`; }
  ctx.log(`payment ${pay.id} arrived for an account that is being deleted. ${how}`);
  void ctx.alerts.event('payment:leaving', 'A payment arrived for an account that is being deleted', { key: pay.id, text: `order ${pay.id}, ${pay.amount} halalas. ${how}` });
}

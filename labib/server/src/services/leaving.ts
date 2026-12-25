/**
 * Accounts on their way out (services/deletion.ts), as the billing sees them: from the moment a person asks for deletion
 * nothing is charged to their card any more, whoever's plan it pays for, and money that still arrives goes back.
 */
import type { Ctx } from '../context';
import type { PaymentRow, SubscriptionRow } from '../db/tables';
import { E } from '../errors';

/** the person asked for their account to be deleted (and didn't call it off), or it is deleted */
export async function isLeaving(ctx: Ctx, accountId: string): Promise<boolean> {
  const row = await ctx.repo.accountDeletions.get(accountId);
  if (row && row.status !== 'asking' && row.status !== 'undone') return true;
  return !!(await ctx.repo.accounts.get(accountId))?.deletedAt;
}

/** what someone who is leaving is told when they buy (in Arabic: labib/packages/ui, serverWords) */
export const LEAVING_WORDS = 'Your account is set to be deleted. Call that off first, from your account page.';
/** nothing new is bought by someone who is leaving */
export async function refuseLeaving(ctx: Ctx, accountId: string): Promise<void> {
  if (await isLeaving(ctx, accountId)) throw E.conflict(LEAVING_WORDS);
}

/** whose card a subscription's token is: who paid its newest checkout (a team's may be another admin's than the one asking) */
export async function cardOwner(ctx: Ctx, sub: SubscriptionRow): Promise<string | null> {
  const paid = (await ctx.repo.payments.find({ subscriptionId: sub.id, purpose: 'checkout', status: 'approved' }, { orderBy: ['createdAt', 'desc'], limit: 1 }))[0];
  return paid?.accountId ?? null;
}

/**
 * may this subscription's card be charged: not when it is the card of someone who is leaving Labib, or who isn't on the
 * team it pays for any more (`accountId`: who it is charged for, when nobody is known to have put it there)
 */
export async function mayCharge(ctx: Ctx, sub: SubscriptionRow, accountId: string): Promise<boolean> {
  const card = await cardOwner(ctx, sub);
  if (card && sub.ownerKind === 'team' && !(await ctx.repo.teamMembers.get(`${sub.ownerId}:${card}`))) return false;
  return !(await isLeaving(ctx, card ?? accountId));
}

/** is a team's saved card this person's: the one its renewals are charged to */
export async function paysTeam(ctx: Ctx, sub: SubscriptionRow | undefined, accountId: string): Promise<boolean> {
  return !!sub?.recurringToken && !sub.free && ['active', 'past_due', 'on_hold'].includes(sub.status) && (await cardOwner(ctx, sub)) === accountId;
}

/**
 * A card of this person's that pays for a team is forgotten: they took it off themselves, aren't on the team any more, or
 * delete their account. Another person's stays. The plan goes on to the end of what is paid for. True: there was one
 */
export async function forgetTeamCard(ctx: Ctx, teamId: string, accountId: string): Promise<boolean> {
  const sub = await ctx.repo.subscriptions.one({ ownerKind: 'team', ownerId: teamId });
  if (!sub?.recurringToken || (await cardOwner(ctx, sub)) !== accountId) return false;
  // (unless another card took its place this very moment)
  return (await ctx.repo.changeBilling(sub.id, null, ({ sub: s }) => (s?.recurringToken === sub.recurringToken ? { sub: { recurringToken: null, updatedAt: ctx.clock() } } : null))).changed;
}

/**
 * A payment page opened before the person asked for deletion was paid after: nothing is started for it. That it was paid and
 * that all of it is owed back is written down in one step, so whoever stops after that, the money isn't forgotten:
 * the rounds send it (`BillingService.settleRefunds`). Undefined: it was written down before.
 */
export async function giveBack(ctx: Ctx, orderId: string, transactionId: string): Promise<PaymentRow | undefined> {
  const now = ctx.clock();
  return ctx.repo.changePayment(orderId, (p) => (p.status === 'approved' ? null : { status: 'approved', providerTxnId: transactionId, refundDue: now, meta: { ...p.meta, leaving: true }, updatedAt: now }));
}

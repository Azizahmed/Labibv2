/**
 * Accounts on their way out (services/deletion.ts), as the billing sees them: from the moment a person asks for deletion
 * nothing is charged to their card any more, whoever's plan it pays for, and money that still arrives goes back. And people
 * who leave a team: their card goes with them, and what they still pay for it goes back.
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

/** the payment a subscription's saved card came with: its newest checkout */
export async function cardPayment(ctx: Ctx, sub: SubscriptionRow): Promise<PaymentRow | undefined> {
  return (await ctx.repo.payments.find({ subscriptionId: sub.id, purpose: 'checkout', status: 'approved' }, { orderBy: ['createdAt', 'desc'], limit: 1 }))[0];
}
/** whose card a subscription's token is: who paid its newest checkout (a team's may be another admin's than the one asking) */
export async function cardOwner(ctx: Ctx, sub: SubscriptionRow): Promise<string | null> {
  return (await cardPayment(ctx, sub))?.accountId ?? null;
}

/**
 * Whose card a payment's refund goes to, and who is written to about it: a renewal's is that of who had paid the checkout
 * before it (an older order may be listed under the team's first admin)
 */
export async function refundGoesTo(ctx: Ctx, pay: PaymentRow): Promise<string> {
  const bought = pay.purpose === 'renewal' && pay.subscriptionId
    ? (await ctx.repo.payments.find({ subscriptionId: pay.subscriptionId, purpose: 'checkout', status: 'approved', createdAt: { lte: pay.createdAt } }, { orderBy: ['createdAt', 'desc'], limit: 1 }))[0]
    : undefined;
  return bought?.accountId ?? pay.accountId;
}

/** the admins of a team who can act (not suspended), the longest-standing first */
export async function actingAdmins(ctx: Ctx, teamId: string): Promise<string[]> {
  const off = new Set((await ctx.repo.teamMemberStates.find({ teamId })).filter((r) => r.suspendedAt).map((r) => r.accountId));
  return (await ctx.repo.teamMembers.find({ teamId, role: 'admin' }, { orderBy: ['since', 'asc'] })).map((m) => m.accountId).filter((id) => !off.has(id));
}

/**
 * may this subscription's card be charged: not when it is the card of someone who is leaving Labib, or who doesn't
 * manage the team it pays for any more: they left it, were made a member or are suspended (`accountId`: who it is charged for, when nobody is known to have put it there)
 */
export async function mayCharge(ctx: Ctx, sub: SubscriptionRow, accountId: string): Promise<boolean> {
  const card = await cardOwner(ctx, sub);
  if (card && sub.ownerKind === 'team' && !(await actingAdmins(ctx, sub.ownerId)).includes(card)) return false;
  return !(await isLeaving(ctx, card ?? accountId));
}

/** is a team's saved card this person's: the one its renewals are charged to */
export async function paysTeam(ctx: Ctx, sub: SubscriptionRow | undefined, accountId: string): Promise<boolean> {
  return !!sub?.recurringToken && !sub.free && ['active', 'past_due', 'on_hold'].includes(sub.status) && (await cardOwner(ctx, sub)) === accountId;
}

/** why a person's card doesn't pay for a team any more: an admin made them a member or suspended them, they took it off, or they aren't on the team any more */
export type CardOffWhy = 'changed' | 'own' | 'left';

/**
 * A card of this person's that pays for a team is forgotten. Another person's stays. The plan goes on to the end of what is
 * paid for. That and why is written on the card's payment in the same step, for the emails about it
 * (`BillingService.dropCard`). True: there was one
 */
export async function forgetTeamCard(ctx: Ctx, teamId: string, accountId: string, why: CardOffWhy): Promise<boolean> {
  const sub = await ctx.repo.subscriptions.one({ ownerKind: 'team', ownerId: teamId });
  const paid = sub?.recurringToken ? await cardPayment(ctx, sub) : undefined;
  if (!sub || paid?.accountId !== accountId) return false;
  // (unless another card took its place this very moment)
  return (await ctx.repo.changeBilling(sub.id, paid.id, ({ sub: s, pay }) => (s?.recurringToken !== sub.recurringToken ? null : {
    sub: { recurringToken: null, updatedAt: ctx.clock() }, ...(pay ? { pay: { meta: { ...pay.meta, cardOff: ctx.clock(), ...(why === 'changed' ? {} : { cardOffWhy: why }) } } } : {}),
  }))).changed;
}

/**
 * Why a payment for a team that was there when its page was opened can't be used: its payer isn't on the team any more
 * (paying never gives anyone their place back), or the team was deleted since. A page that brings a deleted team back was
 * opened after that. Being made a member or suspended is no reason: the team has what was paid for.
 */
export async function cantPayTeam(ctx: Ctx, pay: PaymentRow): Promise<'left' | 'gone' | null> {
  const teamId = pay.meta.teamId;
  if (pay.purpose !== 'checkout' || !teamId) return null;
  const team = await ctx.repo.teams.get(teamId);
  if (!team || team.deletedAt || ((await ctx.repo.teamSpaces.get(teamId))?.archivedAt ?? 0) > pay.createdAt) return 'gone';
  return (await ctx.repo.teamMembers.get(`${teamId}:${pay.accountId}`)) ? null : 'left';
}

/**
 * A payment page that was paid after its person asked for deletion, or left the team it is for: nothing is started for it. That it was paid and
 * that all of it is owed back is written down in one step, so whoever stops after that, the money isn't forgotten:
 * the rounds send it (`BillingService.settleRefunds`). Undefined: it was written down before.
 */
export async function giveBack(ctx: Ctx, orderId: string, transactionId: string, forTeam: 'left' | 'gone' | null = null): Promise<PaymentRow | undefined> {
  const now = ctx.clock();
  return ctx.repo.changePayment(orderId, (p) => (p.status === 'approved' ? null : { status: 'approved', providerTxnId: transactionId, refundDue: now, meta: { ...p.meta, leaving: true, ...(forTeam ? { forTeam } : {}) }, updatedAt: now }));
}

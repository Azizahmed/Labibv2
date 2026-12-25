/**
 * When a person is written to about their plan and its money, and who (the words: planMail.ts). The billing says what
 * happened (`started`, `renewalFailed`…): that puts a job on the queue and never throws, so an email can't fail a payment,
 * a renewal or a refund, nor hold one up. The job (`mail.plan`) looks again before it writes: what is no longer so (a
 * renewal that was paid meanwhile, a cancellation taken back) isn't sent, and the dates and prices are those of that moment.
 *
 * Once each: every email has a key (`mail:failed:<subscription>:<its period>`), which is its job's and, once it went, a row in
 * `pulses` (kept 90 days, services/cleanup.ts). A process that dies between the two sends it again under the same
 * Idempotency-Key, which the email service takes for the same message.
 */
import { MailError } from '../adapters/messaging/mailer';
import { enqueue, type Ctx } from '../context';
import type { AccountRow, PaymentRow, SubscriptionRow } from '../db/tables';
import { isRefusal } from '../errors';
import { offerFits, periodAmount, periodLengthMs } from '../plans';
import { DAY, MINUTE, errMessage } from '../util';
import { actingAdmins, cardOwner, cardPayment, isLeaving, mayCharge } from './leaving';
import { nextCharge, RENEWAL_RETRY_MS } from './offer';
import { planMail, type NextRenewal, type PlanMailWhat } from './planMail';
import { cardMissing, computerOf } from './views';

/** the pre-launch price ends: told this long before the plan's own is charged */
export const OFFER_NOTICE_DAYS = 7;
/** the email service said no: asked again after this long (its month is used up, a domain isn't verified) */
const REFUSED_AGAIN_MS = 6 * 60 * MINUTE;
/** it didn't answer: no other of these emails is tried for this long, so a service that hangs doesn't hold the queue up */
const QUIET_MS = 5 * MINUTE;
/** news older than this isn't news */
const TOO_OLD_MS = 7 * DAY;
/** a plan that started before its webhook came: the saved card (which only that brings) is given this long before the email says there is none */
const CARD_WAIT_MS = 10 * MINUTE;
/** the emails about a card taken off a team's plan are asked for just before it is: one still there after this long stayed */
const CARD_OFF_WAIT_MS = 10 * MINUTE;

type Job =
  | { kind: 'failed' | 'offer' | 'cancelled'; subscriptionId: string; /** the end of the period it is about */ period: number }
  | { kind: 'started' | 'refund'; orderId: string }
  | { kind: 'cardOff'; /** the checkout the card came with */ orderId: string; /** who is written to */ accountId: string }
  | { kind: 'free'; subscriptionId: string; /** when it was given */ at: number; replacedPaid: boolean };
const keyOf = (j: Job): string => `mail:${j.kind}:${j.kind === 'cardOff' ? `${j.orderId}:${j.accountId}` : 'orderId' in j ? j.orderId : `${j.subscriptionId}:${j.kind === 'free' ? j.at : j.period}`}`;

interface Letter { to: AccountRow; team?: { id: string; name: string }; what: PlanMailWhat }

export class PlanNews {
  private quietUntil = 0;
  constructor(private ctx: Ctx) {}

  /* ------------------------------------------------------------- what happened */

  /** a plan's order is being paid */
  started(orderId: string): Promise<void> { return this.tell({ kind: 'started', orderId }); }
  refunded(orderId: string): Promise<void> { return this.tell({ kind: 'refund', orderId }); }
  /** a renewal wasn't paid: told at the first try of a period, and asked for again at each later one in case that was lost */
  renewalFailed(sub: SubscriptionRow): Promise<void> { return this.tell({ kind: 'failed', subscriptionId: sub.id, period: sub.periodEnd }); }
  /** the person stopped the renewal, also of a plan with a payment owed: its card isn't tried again */
  async cancelled(sub: SubscriptionRow): Promise<void> {
    // (taken back and done again: the job that found it taken back is done, and this one takes its place)
    if (sub.status === 'active' || sub.status === 'past_due') await this.tell({ kind: 'cancelled', subscriptionId: sub.id, period: sub.periodEnd }, true);
  }
  /** an admin's change is taking the card off a team's plan: its person is told, and each admin who is left. Asked for before it is off, and sent only once it is */
  async cardOff(sub: SubscriptionRow): Promise<void> {
    if (!this.ctx.keptMailer.configured) return;
    const paid = await cardPayment(this.ctx, sub);
    if (!paid) return;
    for (const accountId of new Set([paid.accountId, ...(await actingAdmins(this.ctx, sub.ownerId))])) await this.tell({ kind: 'cardOff', orderId: paid.id, accountId }, true);
  }
  async free(sub: SubscriptionRow, replacedPaid: boolean): Promise<void> {
    if (sub.free) await this.tell({ kind: 'free', subscriptionId: sub.id, at: sub.free.at, replacedPaid });
  }

  private async tell(j: Job, again = false): Promise<void> {
    if (!this.ctx.keptMailer.configured) return;
    try { await enqueue(this.ctx, 'mail.plan', { ...j }, { key: keyOf(j), replaceDone: again }); } catch (e) { this.ctx.log(`the email ${keyOf(j)} was not queued: ${errMessage(e)}`); }
  }

  /** hourly: what a date brings. Today only the pre-launch price that ends within a week */
  async sweep(): Promise<void> {
    if (!this.ctx.keptMailer.configured) return;
    const now = this.ctx.clock();
    for (const sub of await this.ctx.repo.subscriptions.find({ status: 'active', cancelAtPeriodEnd: false, periodEnd: { gt: now, lte: now + OFFER_NOTICE_DAYS * DAY } })) {
      const j: Job = { kind: 'offer', subscriptionId: sub.id, period: sub.periodEnd };
      if (!(await this.offerEnds(sub)) || (await this.ctx.repo.pulses.get(keyOf(j)))) continue;
      await this.tell(j);
    }
  }

  /* ---------------------------------------------------------------- the job */

  /** answers when to look again, null when it went or isn't to be sent. Throws when the service didn't answer: the job tries again */
  async run(payload: Record<string, unknown>, askedAt: number): Promise<number | null> {
    const j = payload as unknown as Job;
    const key = keyOf(j);
    const now = this.ctx.clock();
    if (!this.ctx.keptMailer.configured || (await this.ctx.repo.pulses.get(key))) return null;
    if (now - askedAt > TOO_OLD_MS) { this.ctx.log(`the email ${key} was let go: it could not be sent for ${TOO_OLD_MS / DAY} days`); return null; }
    if (now < this.quietUntil) return this.quietUntil;
    const l = await this.write(j, askedAt);
    if (l === 'later') return now + MINUTE;
    if (!l) return null;
    const { publicUrl, SUPPORT_EMAIL } = this.ctx.config;
    const locale = l.to.locale?.startsWith('ar') ? 'ar' : l.to.locale?.startsWith('en') ? 'en' : null;
    try {
      await this.ctx.keptMailer.sendKept(planMail({
        key, to: l.to.email, locale, ...(l.team ? { team: l.team.name } : {}), what: l.what,
        account: `${publicUrl}/account${l.team ? `/teams/${encodeURIComponent(l.team.id)}` : ''}`, app: `${publicUrl}/app`, support: SUPPORT_EMAIL,
      }));
    } catch (e) {
      if (e instanceof MailError && e.suppressed) { this.ctx.log(`the email ${key} was not sent: mail to that address came back before`); return null; }
      if (!isRefusal(e)) { this.quietUntil = now + QUIET_MS; throw e; }
      this.ctx.log(`the email ${key} waits: ${errMessage(e)}`);
      return now + REFUSED_AGAIN_MS;
    }
    await this.ctx.repo.beat(key, this.ctx.clock(), 0);
    return null;
  }

  /** what the email says and to whom, as things are now; null: nothing to say any more */
  private async write(j: Job, askedAt: number): Promise<Letter | 'later' | null> {
    if ('orderId' in j) {
      const pay = await this.ctx.repo.payments.get(j.orderId);
      if (!pay) return null;
      // its webhook is still at work
      if (pay.status === 'pending') return 'later';
      if (pay.status !== 'approved') return null;
      if (j.kind === 'cardOff') return this.writeCardOff(pay, j.accountId, askedAt);
      return j.kind === 'started' ? this.writeStarted(pay) : this.writeRefund(pay);
    }
    const sub = await this.ctx.repo.subscriptions.get(j.subscriptionId);
    if (!sub) return null;
    const keepDays = this.ctx.config.KEEP_DAYS_AFTER_END;
    if (j.kind === 'free') {
      if (sub.status !== 'active' || sub.free?.at !== j.at) return null;
      const to = await this.ctx.repo.accounts.get(sub.ownerId);
      // an address somebody typed and never confirmed may be another person's. One the owner typed (an account they just made, with no way in but a code sent there) is who they mean
      if (!to || to.deletedAt || (!to.emailVerified && (await this.ctx.repo.passwords.get(to.id)))) return null;
      return { to, what: { kind: 'free', plan: sub.plan, until: sub.free.until, keepDays, replacedPaid: j.replacedPaid } };
    }
    if (sub.free || sub.periodEnd !== j.period) return null;
    const next = await nextCharge(this.ctx, sub);
    const letter = async (what: PlanMailWhat): Promise<Letter | null> => {
      const who = await this.payer(sub);
      return who && { ...who, what };
    };
    if (j.kind === 'cancelled') {
      // (its period over and still active: a charge whose result isn't known, so nothing true can be said of its end)
      const endsAt = !sub.cancelAtPeriodEnd ? null : sub.status === 'past_due' ? sub.pastDueEndsAt : sub.status === 'active' && sub.periodEnd > this.ctx.clock() ? sub.periodEnd : null;
      return endsAt ? letter({ kind: 'cancelled', plan: sub.plan, endsAt, keepDays }) : null;
    }
    if (j.kind === 'offer') {
      const from = sub.status === 'active' && !sub.cancelAtPeriodEnd && sub.periodEnd > this.ctx.clock() ? await this.offerEnds(sub) : null;
      return from === null ? null : letter({ kind: 'offer', plan: sub.plan, from, to: next.amount, at: sub.periodEnd, ...(cardMissing(sub) ? { noCard: true } : {}) });
    }
    // (cancelled since: the card isn't tried again, and the email about that says until when it works)
    if (sub.status !== 'past_due' || !sub.pastDueEndsAt || sub.cancelAtPeriodEnd) return null;
    const who = await this.payer(sub);
    if (!who) return null;
    const tried = !!sub.recurringToken && (await mayCharge(this.ctx, sub, who.to.id));
    return { ...who, what: { kind: 'failed', plan: next.plan, dueAt: sub.periodEnd, amount: next.amount, retryHours: tried ? RENEWAL_RETRY_MS / 3_600_000 : null, stopsAt: sub.pastDueEndsAt, keepDays } };
  }

  private async writeStarted(pay: PaymentRow): Promise<Letter | 'later' | null> {
    const m = pay.meta;
    const to = await this.reachable(pay.accountId);
    const sub = pay.subscriptionId ? await this.ctx.repo.subscriptions.get(pay.subscriptionId) : undefined;
    if (!to || !sub || !m.plan || !m.interval) return null;
    if (m.noCard && cardMissing(sub) && this.ctx.clock() - pay.updatedAt < CARD_WAIT_MS) return 'later';
    const team = await this.teamOf(pay);
    // changed since (another plan, a cancelled renewal): only what was paid is said
    const next = sub.plan === m.plan && sub.interval === m.interval && !m.cardOff ? await this.renewal(sub) : undefined;
    const offer = next && !sub.scheduledChange ? await this.offerWords(pay, sub) : undefined;
    return {
      to, ...(team ? { team } : {}),
      what: {
        kind: 'started', plan: m.plan, interval: m.interval, amount: pay.amount, ...(m.members ? { seats: m.members } : {}),
        ...(m.trial && sub.trialEndsAt ? { trialEndsAt: sub.trialEndsAt } : {}), ...(next ? { next } : {}), ...(offer ? { offer } : {}),
      },
    };
  }
  /** how long the pre-launch price a checkout was given holds; undefined: it wasn't, or it holds for as long as they stay */
  private async offerWords(pay: PaymentRow, sub: SubscriptionRow): Promise<'thisMonth' | { regular: number; from: number } | undefined> {
    if (!pay.meta.offer) return undefined;
    const { offer } = await nextCharge(this.ctx, sub);
    if (!offer) return 'thisMonth';
    return offer.monthsLeft === null ? undefined : { regular: periodAmount(sub.plan, sub.interval), from: sub.periodEnd + offer.monthsLeft * periodLengthMs(sub.interval) };
  }

  private async writeRefund(pay: PaymentRow): Promise<Letter | null> {
    const r = pay.meta.refund;
    if (!r) return null;
    // the money goes to the card: a renewal's is that of who had paid the checkout before it (an older order may be listed under the team's first admin)
    const bought = pay.purpose === 'renewal' && pay.subscriptionId
      ? (await this.ctx.repo.payments.find({ subscriptionId: pay.subscriptionId, purpose: 'checkout', status: 'approved', createdAt: { lte: pay.createdAt } }, { orderBy: ['createdAt', 'desc'], limit: 1 }))[0]
      : undefined;
    const to = await this.reachable(bought?.accountId ?? pay.accountId);
    if (!to) return null;
    const team = await this.teamOf(pay);
    const sub = pay.subscriptionId && pay.purpose !== 'voice_hour' ? await this.ctx.repo.subscriptions.get(pay.subscriptionId) : undefined;
    const mine = !team || !!(await this.ctx.repo.teamMembers.get(`${team.id}:${to.id}`));
    // it ended the plan, and nothing was bought since
    const over = !!sub && mine && pay.meta.ended !== undefined;
    const ended = over && sub.status === 'expired' && sub.endedAt === pay.meta.ended ? await this.endedWords(sub, to.id) : undefined;
    const next = sub && mine && !over ? await this.renewal(sub) : undefined;
    return {
      to, ...(team ? { team } : {}),
      what: { kind: 'refund', amount: r.amountHalalas, paid: pay.amount, paidAt: pay.createdAt, of: pay.purpose, ...(pay.purpose === 'checkout' && pay.meta.plan ? { plan: pay.meta.plan } : {}), ...(next ? { next } : {}), ...(ended ? { ended } : {}) },
    };
  }
  /** until when a plan that ended is kept: for its person, or a team's admins */
  private async endedWords(sub: SubscriptionRow, accountId: string): Promise<{ keptUntil?: number }> {
    const c = await computerOf(this.ctx, { kind: sub.ownerKind, id: sub.ownerId });
    const theirs = sub.ownerKind === 'account' || (await actingAdmins(this.ctx, sub.ownerId)).includes(accountId);
    return theirs && c?.exportUntil && c.exportUntil > this.ctx.clock() ? { keptUntil: c.exportUntil } : {};
  }

  /** a card was taken off a team's plan by an admin's change: to its person, or to an admin who is left (`accountId`) while the plan still needs one */
  private async writeCardOff(pay: PaymentRow, accountId: string, askedAt: number): Promise<Letter | 'later' | null> {
    const now = this.ctx.clock();
    if (pay.meta.cardOff === undefined) return now - askedAt < CARD_OFF_WAIT_MS ? 'later' : null;
    const to = await this.reachable(accountId);
    const team = pay.ownerId ? await this.ctx.repo.teams.get(pay.ownerId) : undefined;
    const sub = pay.subscriptionId ? await this.ctx.repo.subscriptions.get(pay.subscriptionId) : undefined;
    if (!to || !team || team.deletedAt || !sub) return null;
    const paidUntil = sub.status === 'active' && sub.periodEnd > now ? sub.periodEnd : null;
    if (accountId === pay.accountId) return { to, team, what: { kind: 'cardOff', yours: true, paidUntil } };
    if (sub.free || sub.cancelAtPeriodEnd || sub.recurringToken || !['active', 'past_due', 'on_hold'].includes(sub.status)) return null;
    if ((await isLeaving(this.ctx, accountId)) || !(await actingAdmins(this.ctx, team.id)).includes(accountId)) return null;
    // (its period is over and a charge's result isn't known: what is owed isn't either)
    if (sub.status === 'active' && !paidUntil) return 'later';
    return { to, team, what: { kind: 'cardOff', yours: false, plan: sub.plan, paidUntil, stopsAt: paidUntil ? paidUntil + this.ctx.config.GRACE_DAYS * DAY : sub.status === 'past_due' ? sub.pastDueEndsAt : null } };
  }

  /* ----------------------------------------------------------------- facts */

  /** the next renewal, if there is one: the plan works, is paid for, and goes on */
  private async renewal(sub: SubscriptionRow): Promise<NextRenewal | undefined> {
    if (sub.status !== 'active' || sub.cancelAtPeriodEnd || sub.free) return undefined;
    return { at: sub.periodEnd, amount: (await nextCharge(this.ctx, sub)).amount, ...(cardMissing(sub) ? { noCard: true } : {}) };
  }

  /** the pre-launch price this month was charged at, when the next one is charged at the plan's own (and nothing else changes with it); null: it isn't so */
  private async offerEnds(sub: SubscriptionRow): Promise<number | null> {
    if (sub.free || !offerFits(sub.plan, sub.interval)) return null;
    const next = await nextCharge(this.ctx, sub);
    if (!next.stays || next.offer) return null;
    const paid = (await this.ctx.repo.payments.find({ subscriptionId: sub.id, purpose: { in: ['checkout', 'renewal'] }, status: 'approved' }, { orderBy: ['createdAt', 'desc'] })).find((p) => !p.meta.settled?.lost);
    const price = paid?.meta.offer?.priceHalalas;
    return price !== undefined && price < next.amount ? price : null;
  }

  /** an account that can be written to: still there, its email known to be its person's */
  private async reachable(accountId: string): Promise<AccountRow | null> {
    const a = await this.ctx.repo.accounts.get(accountId);
    return a?.email && a.emailVerified && !a.deletedAt ? a : null;
  }

  /**
   * Who pays for a plan: its person, or for a team whoever's card it is while they are on the team, else its first admin.
   * With no card saved it is for an admin to pay: not for someone who paid once and is no admin any more, or is suspended. Not someone who is leaving Labib: their emails about that say what happens to the plan.
   */
  private async payer(sub: SubscriptionRow): Promise<Pick<Letter, 'to' | 'team'> | null> {
    const able = async (id: string): Promise<AccountRow | null> => ((await isLeaving(this.ctx, id)) ? null : this.reachable(id));
    if (sub.ownerKind === 'account') { const to = await able(sub.ownerId); return to && { to }; }
    const team = await this.ctx.repo.teams.get(sub.ownerId);
    if (!team || team.deletedAt) return null;
    const card = await cardOwner(this.ctx, sub);
    const on = card ? await this.ctx.repo.teamMembers.get(`${team.id}:${card}`) : undefined;
    const admins = await actingAdmins(this.ctx, team.id);
    for (const id of [...(on && card && (sub.recurringToken || admins.includes(card)) ? [card] : []), ...admins]) { const to = await able(id); if (to) return { to, team }; }
    return null;
  }

  private async teamOf(pay: PaymentRow): Promise<{ id: string; name: string } | undefined> {
    if (pay.ownerKind !== 'team' || !pay.ownerId) return undefined;
    const t = await this.ctx.repo.teams.get(pay.ownerId);
    return { id: pay.ownerId, name: t?.name || pay.meta.teamName || 'Labib' };
  }
}

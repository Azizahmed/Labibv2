import {
  CLOUD_TEAM_MEMBERS, isWorkPlan,
  type CloudCatalog, type CloudCheckoutRequest, type CloudCheckoutResponse, type CloudInterval, type CloudPlanChangePreview, type CloudPlanChangeRequest, type CloudPlanChangeResponse,
  type CloudPlanId, type CloudPortalResponse, type CloudShape,
} from '@appubot/protocol';
import { WebhookSignatureError, type ChargeResult, type FoundOrder, type PaymentEvent } from '../adapters/payment/types';
import { enqueue, type Ctx } from '../context';
import { UniqueViolation } from '../db/table';
import type { AccountRow, ComputerRow, PaymentMeta, PaymentRow, SubscriptionRow } from '../db/tables';
import { E, isRefusal } from '../errors';
import { PLANS, catalog, changeKind, offerAt, offerFits, periodAmount, periodLengthMs, planHasTrial, planIsWork, planPrice, priceOf } from '../plans';
import { DAY, MINUTE, errMessage, newId, signPayload } from '../util';
import type { ComputerService } from './computers';
import { actingAdmins, cantPayTeam, cardOwner, forgetTeamCard, giveBack, isLeaving, mayCharge, paysTeam, refuseLeaving, type CardOffWhy } from './leaving';
import { codeOf } from '../ops/codes';
import { declines, DECLINES_A_DAY } from '../ops/acts';
import { clearOffer, dueAmount, grantOffer, nextCharge, offerOf, RENEWAL_RETRY_MS, setOfferMonths } from './offer';
import { PlanNews } from './planNews';
import { canStartAgain, computerOf, isCustomer, subOf, subscriptionView, teamOwnerId, type Owner } from './views';
import { creditVoiceHour } from './voice';
import { creditPhotoPack } from './photos';
import { activateSpace } from './workspaces';

const PORTAL_TTL_MS = DAY;
/** the gateway's list can't be read: the owner is told once that has lasted this long, and it is tried this often meanwhile (services/watch.ts) */
const LIST_DOWN_MS = 60 * MINUTE;
export const LIST_TRY_MS = 10 * MINUTE;
/** money that has to go back and hasn't: the owner is told after this long (at once when the gateway refused) */
const REFUND_TELL_MS = 60 * MINUTE;
/** what the billing's buttons answer when they can't do what was asked (in Arabic: labib/packages/ui, serverWords, whose test reads this) */
export const BILLING_WORDS = {
  havePlan: 'You already have a Labib Cloud plan. Change it from your account page.',
  companySoon: 'Company plans aren’t open yet. Write to us, and we’ll tell you the day they open.',
  nothingOwed: 'There’s nothing to pay for this plan now.',
  // a free plan: there is nothing to pay, stop paying or move between
  free: 'Your plan is free, so there’s nothing to pay or cancel. Write to support to change it.',
  owed: 'Settle the last payment first (Manage billing), then change the plan.',
  samePlan: 'You’re on that plan already.',
  sameTeamPlan: 'That’s the plan and seats you have.',
  noChange: 'No plan change is waiting.',
};
/** a charge nobody answered: the gateway is first asked about it after this long (its list lags a little), then this often */
const ASK_AFTER_MS = 2 * MINUTE;
const ASK_AGAIN_MS = 60 * MINUTE;
/** still unknown after this long: the operators are told, and it stays open until they settle it (admin/settle.ts) */
export const OPEN_LIMIT_MS = DAY;
/**
 * A payment page nothing was heard of: the gateway's list is asked about it this long after it was opened, and that is all
 * (most were simply closed, so an order nobody paid is no trouble and no news). The list is rate-limited per key.
 */
const PAGE_LOOKS_MS = [10 * MINUTE, 40 * MINUTE, 4 * 60 * MINUTE, DAY, 3 * DAY];
/** and this long after its person came back from it with success: once per order, however often that page is opened */
const RETURN_LOOKS_MS = [30_000, 2 * MINUTE, 10 * MINUTE];
/** a page older than this isn't looked up (a server that was off for days still gives each its last look) */
const PAGE_OLD_MS = 7 * DAY;
/** the looks of one round, and those of one account among them */
const LOOKS_A_ROUND = 20;
const LOOKS_AN_ACCOUNT = 3;
/** of one account's pages in a day, those looked up right after it came back from them; more wait for the rounds */
const RETURNS_A_DAY = 5;
/** a page known to be paid whose plan couldn't be started: tried again in the next round, and the owner is told after two */
const PAID_AGAIN_MS = 5 * MINUTE;
const PAID_TELL_MS = 15 * MINUTE;
/** one at a time works on a payment page's order; a process that stopped in the middle holds it no longer than this */
const HELD_MS = 2 * MINUTE;
/** what a plan change whose payment isn't settled answers (in Arabic: labib/packages/ui, serverWords) */
export const CHANGE_WORDS = {
  waiting: 'We’re waiting for the payment service to confirm your payment. Your plan changes by itself once it’s confirmed. We won’t charge your card again before we know.',
  earlier: 'An earlier payment for this plan is still being confirmed. Try again a little later.',
  changed: 'Your plan changed a moment ago. Check it, then try again.',
  unreached: 'We couldn’t reach the payment service, so nothing was charged and your plan is as it was. Try again in a little while.',
  tooLate: 'We received your payment, but your plan had changed before it arrived. Write to support@labib.bot and we’ll refund it.',
  declined: 'The card saved for this plan was declined, so nothing was charged and the plan is as it was. Check the card with your bank, then try again. You can pay with another card only if a renewal isn’t paid, or after the plan ends.',
  noCard: 'There’s no saved card for this plan, so nothing was charged and the plan was not changed. You can pay with a card when the plan is due, and change it after that.',
};

type Plan = { plan: CloudPlanId; interval: CloudInterval; seats?: number };
/** what a team workspace adds to a Work plan's order (labib/packages/workspaces) */
export interface WorkExtra { mark?: { colour: number; pattern: number }; teamId?: string }
/** `web`: bought in the web version, so the payment page sends the person back to /app */
export interface CheckoutExtra extends WorkExtra { web?: boolean }
/** the team a Work plan's order makes (from the order, so a retried activation finds it) or brings back */
export const teamIdOf = (pay: PaymentRow): string => pay.meta.teamId ?? `team_${pay.id.replace(/^ord_/, '')}`;
/** the subscription a checkout makes, from the order for the same reason */
const subIdOf = (pay: PaymentRow): string => `sub_${pay.id.replace(/^ord_/, '')}`;
/** an order that charges a saved card (the others are paid on the gateway's page) */
const isCharge = (pay: PaymentRow): boolean => pay.purpose === 'renewal' || pay.purpose === 'upgrade';
/** a plan that is paid for and hasn't ended */
const goesOn = (sub: SubscriptionRow): boolean => !sub.free && ['active', 'past_due', 'on_hold'].includes(sub.status);
/** a payment page that may have been paid without our knowing: open, or refused once and its person came back with success after all */
const canLook = (pay: PaymentRow, now: number): boolean => !isCharge(pay) && now - pay.createdAt < PAGE_OLD_MS && !pay.meta.passed
  && (pay.status === 'pending' || (pay.status === 'declined' && !!pay.providerTxnId && !!pay.meta.returnedAt));
/** its next look is due: a moment to look at has passed since the last one (several missed are one) */
function lookDue(pay: PaymentRow, now: number): boolean {
  const { askedAt = 0, returnedAt, paidThere } = pay.meta;
  if (paidThere) return now - askedAt >= PAID_AGAIN_MS;
  return [...PAGE_LOOKS_MS.map((ms) => pay.createdAt + ms), ...(returnedAt ? RETURN_LOOKS_MS.map((ms) => returnedAt + ms) : [])].some((at) => at <= now && at > askedAt);
}

/** how long after the first payment of a first plan all of it is given back (docs/legal/refunds.md 2) */
const FULL_REFUND_MS = 14 * 24 * 3600_000;
/** what a refund gives back when no amount is named: what was asked for before, else all of it */
function refundAmount(p: PaymentRow, amountHalalas?: number): number {
  const asked = p.meta.refunding;
  return amountHalalas ?? (asked && !asked.refused ? asked.amountHalalas : p.amount);
}

/** what a charge that was paid changes on its subscription as it is now, or why there is nothing it can change any more */
function paidFor(pay: PaymentRow, sub: SubscriptionRow | undefined, now: number): Partial<SubscriptionRow> | string {
  const { renews: r, change: c } = pay.meta;
  if (!sub) return 'its plan is gone';
  if (sub.free) return 'the plan is a free one now';
  if (!['active', 'past_due', 'on_hold'].includes(sub.status)) return 'the plan has ended';
  const period = r?.period ?? c?.period;
  if (period === undefined) return 'the order doesn’t say what it was for';
  if (period !== sub.periodEnd) return 'another payment took its place';
  if (r) {
    // from the end of the period before, as if it had been answered at once; from now if the computer was stopped meanwhile, or the renewal came late
    const at = sub.status === 'on_hold' ? now : pay.createdAt;
    const start = at - sub.periodEnd < 2 * DAY ? sub.periodEnd : at;
    const end = start + periodLengthMs(r.interval);
    // a change asked for while the charge was open waits for the next renewal
    const sc = sub.scheduledChange;
    const asked = sc && (sc.plan !== r.plan || sc.interval !== r.interval || (sc.seats ?? r.seats) !== r.seats) ? { ...sc, at: end } : null;
    return { plan: r.plan, interval: r.interval, seats: r.seats ?? null, scheduledChange: asked, status: 'active', pastDueEndsAt: null, trialEndsAt: null, periodStart: start, periodEnd: end };
  }
  if (c!.from && (c!.from.plan !== sub.plan || c!.from.interval !== sub.interval || c!.from.seats !== sub.seats)) return 'the plan was changed otherwise meanwhile';
  if (!c!.newCycle && now >= sub.periodEnd) return 'the period it was for is over';
  return {
    plan: c!.plan, interval: c!.interval, seats: c!.seats ?? null, scheduledChange: null,
    ...(c!.newCycle ? { periodStart: now, periodEnd: now + periodLengthMs(c!.interval), trialEndsAt: null, status: 'active' as const, pastDueEndsAt: null } : {}),
  };
}

export class BillingService {
  constructor(private ctx: Ctx, private computers: ComputerService, /** the emails about all this: asking for one never throws */ private news = new PlanNews(ctx)) {}

  catalog(version: number): CloudCatalog {
    const now = this.ctx.clock();
    return catalog(now, { version, trialDays: this.ctx.config.TRIAL_DAYS, trialPriceHalalas: this.ctx.config.TRIAL_PRICE_HALALAS, companySoon: this.ctx.config.COMPANY_PLANS === 'soon', offer: offerAt(this.ctx.config.starterOffer, now) });
  }

  private returnUrl(order: PaymentRow, status: 'success' | 'failure'): string {
    return `${this.ctx.config.publicUrl}/checkout/return?order=${encodeURIComponent(order.id)}&status=${status}${order.meta.web ? '&to=web' : ''}`;
  }

  private async teamUsed(teamId: string): Promise<number> {
    const members = await this.ctx.repo.teamMembers.count({ teamId });
    const invites = await this.ctx.repo.teamInvites.count({ teamId, status: 'open', expiresAt: { gt: this.ctx.clock() } });
    return members + invites;
  }

  /* ---------------------------------------------------------------- checkout */

  /** `POST /v1/billing/checkout`: a hosted EdfaPay checkout for one plan. A Work plan makes a team (the buyer its first admin) once paid. */
  async checkout(account: AccountRow, req: CloudCheckoutRequest, extra: CheckoutExtra = {}): Promise<CloudCheckoutResponse> {
    return this.hosted(account, await this.newOrder(account, req, extra));
  }

  /**
   * A Work plan bought for a team workspace, or a team its owner archived bought again (`extra.teamId`): the same order
   * and checkout as `checkout`, except that an order with nothing due is activated at once instead of sending the person
   * to a payment page for nothing (no order is like that today: a team plan has no trial, `planHasTrial`).
   */
  async workCheckout(account: AccountRow, req: CloudCheckoutRequest, extra: WorkExtra): Promise<{ status: 'created'; teamId: string } | { status: 'checkout'; checkoutUrl: string; sessionId: string }> {
    const order = await this.newOrder(account, req, extra);
    if (order.amount === 0) {
      await this.activate(order, { id: `free:${order.id}`, transactionId: `free_${order.id}`, orderId: order.id, status: 'approved', rawStatus: 'free', type: 'purchase', amountHalalas: 0 });
      return { status: 'created', teamId: teamIdOf(order) };
    }
    const r = await this.hosted(account, order);
    return { status: 'checkout', checkoutUrl: r.checkoutUrl, sessionId: r.sessionId };
  }

  private async newOrder(account: AccountRow, req: CloudCheckoutRequest, extra: CheckoutExtra): Promise<PaymentRow> {
    // closed to new customers: one who has or had a plan pays for it, and comes back to it, as ever
    if (!this.ctx.config.SIGNUPS_OPEN && !(await isCustomer(this.ctx, account.id, extra.teamId))) throw E.signupsClosed();
    if (!account.emailVerified) throw E.emailUnverified();
    await refuseLeaving(this.ctx, account.id);
    // a card refused again and again today: a stolen one being tried, or a bank that says no each time
    if ((await declines(this.ctx, account.id, this.ctx.clock() - DAY)) >= DECLINES_A_DAY) throw E.rateLimited(3600, `Too many payments didn’t go through today. Try again tomorrow, or write to ${this.ctx.config.SUPPORT_EMAIL}.`);
    const work = isWorkPlan(req.plan);
    // a renewal that wasn't paid, paid here for the same plan: at the offer's price it would have been charged at, and that month counts
    let held: { priceHalalas: number; months: number } | null = null;
    if (!work && (extra.mark || extra.teamId)) throw E.invalid('A team workspace is on a Work plan.');
    if (work) {
      // a company's first plan, while they aren't sold yet (an account allowed to try the test payment page can)
      if (!extra.teamId && this.ctx.config.COMPANY_PLANS === 'soon' && !this.ctx.config.testCheckoutEmails.includes(account.email.toLowerCase())) throw E.conflict(BILLING_WORDS.companySoon);
      const max = PLANS[req.plan].maxMembers ?? CLOUD_TEAM_MEMBERS.max;
      if (!req.members || req.members < CLOUD_TEAM_MEMBERS.min) throw E.invalid(`A team has at least ${CLOUD_TEAM_MEMBERS.min} members.`);
      if (req.members > max) throw E.planLimit(`${PLANS[req.plan].name} takes up to ${max} members; pick a bigger plan.`);
    } else {
      const sub = await subOf(this.ctx, { kind: 'account', id: account.id });
      if (sub && sub.status === 'active') throw E.conflict(BILLING_WORDS.havePlan);
      const next = sub && ['past_due', 'on_hold'].includes(sub.status) ? await nextCharge(this.ctx, sub) : undefined;
      if (next?.offer && next.plan === req.plan && next.interval === req.interval) held = { priceHalalas: next.offer.priceHalalas, months: next.offer.monthsLeft ?? 0 };
    }
    // a first plan starts with the trial (when one is on, and only on a plan that has one: Starter): a small charge puts the
    // card on file, the plan's price comes when it ends. Every other plan is charged its price here, whatever the app showed
    const hadPlan = !!(await subOf(this.ctx, { kind: 'account', id: account.id })) || (await this.ctx.repo.teamMembers.count({ accountId: account.id })) > 0;
    const trial = this.ctx.config.TRIAL_DAYS > 0 && !hadPlan && planHasTrial(req.plan);
    const now = this.ctx.clock();
    // the pre-launch offer, when it is on and the order is for its plan: decided here from the server's settings, and kept on
    // the order, so what was promised at checkout holds even if the offer is switched off before the payment lands
    const open = held ?? (offerFits(req.plan, req.interval) ? offerAt(this.ctx.config.starterOffer, now) : null);
    // a discount code they kept (src/ops/codes.ts), when it is the better price
    const code = !held && offerFits(req.plan, req.interval) ? await codeOf(this.ctx, account.id) : null;
    const own = code && code.priceHalalas < Math.min(open?.priceHalalas ?? Infinity, periodAmount(req.plan, req.interval)) ? code : null;
    const offer = own ?? open;
    const amount = trial ? this.ctx.config.TRIAL_PRICE_HALALAS : offer ? offer.priceHalalas : periodAmount(req.plan, req.interval, work ? req.members : undefined);
    const order: PaymentRow = {
      id: newId('ord'), subscriptionId: null, ownerKind: null, ownerId: null, accountId: account.id, purpose: 'checkout', amount, currency: 'SAR', status: 'pending', providerTxnId: null,
      meta: { plan: req.plan, interval: req.interval, ...(work ? { members: req.members, teamName: req.teamName } : {}), region: req.region ?? 'sa', trial, ...(own ? { code: own.id } : {}), ...(offer ? { offer: { priceHalalas: offer.priceHalalas, months: offer.months } } : {}), ...(extra.mark ? { mark: extra.mark } : {}), ...(extra.teamId ? { teamId: extra.teamId } : {}), ...(extra.web ? { web: true } : {}) }, createdAt: now, updatedAt: now,
    };
    await this.ctx.repo.payments.insert(order);
    return order;
  }

  private async hosted(account: AccountRow, order: PaymentRow): Promise<CloudCheckoutResponse> {
    const trial = order.meta.trial === true;
    const amount = order.amount;
    try {
      const s = await this.ctx.payments.createCheckout({
        orderId: order.id, amountHalalas: amount, currency: 'SAR', saveCard: true,
        customer: { name: account.name ?? account.email.split('@')[0]!, email: account.email, ...(account.phone ? { phone: account.phone } : {}) },
        successUrl: this.returnUrl(order, 'success'), failureUrl: this.returnUrl(order, 'failure'),
      });
      return { checkoutUrl: s.redirectUrl, sessionId: order.id, ...(trial ? { trialDays: this.ctx.config.TRIAL_DAYS } : {}) };
    } catch (e) {
      await this.ctx.repo.payments.update(order.id, { status: 'declined', updatedAt: this.ctx.clock() });
      throw e;
    }
  }

  /* ----------------------------------------------------------------- webhook */

  /**
   * The gateway's callback: signature checked over the raw body, each delivery handled once (the same transaction and status
   * again changes nothing), the amount checked against the order. Returns what to answer: always 200 for a valid delivery.
   */
  async handleWebhook(raw: string, headers: { get(name: string): string | null | undefined }): Promise<{ status: 'ok' | 'duplicate' | 'ignored' }> {
    let ev: PaymentEvent | null;
    try { ev = this.ctx.payments.parseWebhook(raw, headers); } catch (e) {
      if (e instanceof WebhookSignatureError) throw E.unauthorized('Bad webhook signature.');
      throw e;
    }
    if (!ev) return { status: 'ignored' };
    try { await this.ctx.repo.paymentEvents.insert({ id: `${this.ctx.payments.name}:${ev.id}`, receivedAt: this.ctx.clock() }); } catch (e) {
      if (!(e instanceof UniqueViolation)) throw e;
      // (a process that stopped in the middle of a delivery left its order open: this one takes it up)
      const first = await this.ctx.repo.paymentEvents.get(`${this.ctx.payments.name}:${ev.id}`);
      const pay = await this.ctx.repo.payments.get(ev.orderId);
      const left = pay?.status === 'pending' && !(first && this.ctx.clock() - first.receivedAt < MINUTE);
      // (or the look at the gateway finished it meanwhile, without the card's token this one has)
      const card = pay?.status === 'approved' && !!pay.meta.noCard && !!ev.recurringToken;
      if (ev.status !== 'approved' || !(left || card)) return { status: 'duplicate' };
    }
    try { return { status: await this.apply(ev) }; } catch (e) {
      // not handled: forget the delivery so the gateway's retry is processed
      await this.ctx.repo.paymentEvents.delete(`${this.ctx.payments.name}:${ev.id}`);
      throw e;
    }
  }

  private async apply(ev: PaymentEvent): Promise<'ok' | 'ignored'> {
    if (ev.type !== 'purchase' && ev.type !== 'capture') return 'ignored';
    const pay = await this.ctx.repo.payments.get(ev.orderId);
    if (!pay) {
      this.ctx.log(`payment webhook for an unknown order ${ev.orderId}`);
      if (ev.status === 'approved') this.unapplied(`${ev.orderId}:${ev.transactionId}`, `${ev.amountHalalas} halalas were paid for order ${ev.orderId}, which isn’t one of ours. Look it up at the payment service`);
      return 'ignored';
    }
    if (ev.status === 'pending') return 'ignored';
    if (isCharge(pay)) return this.applyTo(pay, ev);
    return this.alone(pay.id, async () => this.applyTo((await this.ctx.repo.payments.get(pay.id)) ?? pay, ev));
  }

  /** a payment page's order is worked on by one at a time, of the webhook's deliveries and the looks at the gateway, in any process */
  private async alone<R>(orderId: string, f: () => Promise<R>): Promise<R> {
    const key = `order:${orderId}`;
    for (let i = 0; !(await this.ctx.repo.beat(key, this.ctx.clock(), HELD_MS)); i++) {
      // (the gateway sends its webhook again, and a look comes round again)
      if (i >= 40) throw E.conflict(`Order ${orderId} is being worked on.`);
      await this.ctx.sleep(150);
    }
    try { return await f(); } finally { await this.ctx.repo.pulses.delete(key); }
  }

  private async applyTo(pay: PaymentRow, ev: PaymentEvent): Promise<'ok' | 'ignored'> {
    if (pay.status === 'approved') {
      // a charge answered without its transaction's id: a refund needs it
      if (isCharge(pay) && !pay.providerTxnId && ev.status === 'approved') await this.ctx.repo.payments.update(pay.id, { providerTxnId: ev.transactionId });
      // paid on the gateway's page a second time
      else if (!isCharge(pay) && pay.providerTxnId && ev.status === 'approved' && ev.transactionId !== pay.providerTxnId) {
        this.unapplied(`${pay.id}:${ev.transactionId}`, `order ${pay.id} was paid twice: ${ev.amountHalalas} halalas came again. Refund the second payment at the payment service`);
      } else if (!isCharge(pay) && ev.status === 'approved') await this.keepCard(pay.id, ev.recurringToken);
      return 'ignored';
    }
    const now = this.ctx.clock();
    if (ev.status === 'declined') {
      if (pay.status === 'declined') return 'ignored';
      if (isCharge(pay)) await this.settleCharge(pay, { status: 'declined', transactionId: ev.transactionId });
      else await this.ctx.repo.changePayment(pay.id, (p) => (p.status === 'pending' && !p.meta.settled ? { status: 'declined', providerTxnId: ev.transactionId, updatedAt: now } : null));
      return 'ok';
    }
    // approved, also after it was written down as declined: the money is there
    if (ev.amountHalalas !== pay.amount) {
      this.ctx.log(`payment ${pay.id}: the gateway says ${ev.amountHalalas} halalas, the order was ${pay.amount}; not applied`);
      this.unapplied(`${pay.id}:${ev.transactionId}`, `order ${pay.id} is for ${pay.amount} halalas and ${ev.amountHalalas} were paid, so nothing was done with it. Refund it at the payment service`);
      if (!isCharge(pay)) await this.passOver(pay.id, ev.transactionId);
      return 'ignored';
    }
    if (isCharge(pay)) { await this.settleCharge(pay, { status: 'approved', transactionId: ev.transactionId }); return 'ok'; }
    if (pay.status === 'declined') pay = (await this.ctx.repo.changePayment(pay.id, (p) => (p.status === 'declined' ? { status: 'pending', updatedAt: now } : null))) ?? pay;
    // its buyer asked for their account to be deleted meanwhile, isn't on the team any more, or the team was deleted: nothing
    // starts, the money goes back. (One that began the plan already, in a step that stopped halfway, is finished instead)
    const leaving = (pay.purpose === 'checkout' || pay.purpose === 'voice_hour' || pay.purpose === 'photo_pack') && (await isLeaving(this.ctx, pay.accountId));
    const forTeam = leaving || pay.meta.settled ? null : await cantPayTeam(this.ctx, pay);
    if (leaving || forTeam) {
      const owed = await giveBack(this.ctx, pay.id, ev.transactionId, forTeam);
      // (what isn't sent now the rounds go on with, and tell)
      if (owed) await this.sendRefund(owed, owed.amount).catch((e) => this.ctx.log(`payment ${owed.id} ${this.cameFor(owed)}, and isn’t refunded yet: ${errMessage(e)}`));
      return 'ok';
    }
    // activation first, the order is marked paid last: a failure halfway leaves it pending, and the gateway's retry redoes the
    // (repeatable) steps instead of finding an approved order and skipping the work the customer paid for
    if (pay.purpose === 'checkout') await this.activate(pay, ev);
    // an hour of spoken replies, or a pack of photos: written down first (once per order), the order marked paid after
    else { await (pay.purpose === 'photo_pack' ? creditPhotoPack : creditVoiceHour)(this.ctx, pay); await this.ctx.repo.payments.update(pay.id, { status: 'approved', providerTxnId: ev.transactionId, updatedAt: now }); }
    return 'ok';
  }

  /** what a payment that goes back came for, as the log and the operators read it */
  private cameFor(p: PaymentRow): string {
    return p.meta.forTeam === 'left' ? 'arrived from someone who isn’t on its team any more' : p.meta.forTeam === 'gone' ? 'arrived for a team that was deleted' : 'arrived for an account that is being deleted';
  }

  /** money that came and nothing can be done with: the operators refund it */
  private unapplied(key: string, text: string): void {
    this.ctx.log(`payment not applied: ${text}`);
    void this.ctx.alerts.event('payment:unapplied', 'A payment arrived that nothing could be done with', { key, text });
  }

  /** a first (or a returning) payment landed: the subscription is live, the computer is on its way */
  private async activate(pay: PaymentRow, ev: PaymentEvent): Promise<void> {
    const account = await this.ctx.repo.accounts.get(pay.accountId);
    if (!account) return;
    const m = pay.meta;
    const now = this.ctx.clock();
    const work = isWorkPlan(m.plan!);
    let owner: Owner = work ? { kind: 'team', id: teamIdOf(pay) } : { kind: 'account', id: account.id };
    let hostName = 'Labib Cloud';
    const trialEnd = m.trial ? now + this.ctx.config.TRIAL_DAYS * DAY : null;
    const fields = {
      plan: m.plan!, interval: m.interval!, status: 'active' as const, periodStart: now, periodEnd: trialEnd ?? now + periodLengthMs(m.interval!), seats: work ? m.members ?? null : null,
      cancelAtPeriodEnd: false, scheduledChange: null, trialEndsAt: trialEnd, pastDueEndsAt: null, recurringToken: ev.recurringToken ?? null, region: m.region ?? 'sa' as const, endedAt: null, updatedAt: now, free: null,
    };
    let sub = await subOf(this.ctx, owner);
    if (sub && sub.id !== subIdOf(pay)) {
      // the plan and the order in one step, so an activation that is done again finds what it did
      const r = await this.ctx.repo.changeBilling(sub.id, pay.id, ({ sub: s, pay: p }) => {
        if (!s || !p || p.status === 'approved' || p.meta.settled) return null;
        // a second payment page, paid while the plan is paid for already
        if (s.status === 'active' && !s.free) return { pay: { meta: { ...p.meta, settled: { at: now, lost: 'the plan was paid for already' } } } };
        return { sub: fields, pay: { meta: { ...p.meta, settled: { at: now } } } };
      });
      if (r.pay?.status === 'approved') return;
      if (r.pay?.meta.settled?.lost) {
        this.unapplied(pay.id, `order ${pay.id} (checkout, ${pay.amount} halalas): ${r.pay.meta.settled.lost}. Refund it: pnpm --filter @labib/server refund ${pay.id}`);
        await this.ctx.repo.payments.update(pay.id, { status: 'approved', providerTxnId: ev.transactionId, updatedAt: this.ctx.clock() });
        return;
      }
      sub = r.sub!;
    }
    if (work) {
      // the team's id comes from the order, so a retried activation finds the team it made (a restored team: its own)
      const teamId = teamIdOf(pay);
      const team = (await this.ctx.repo.teams.get(teamId)) ?? await this.ctx.repo.teams.insert({ id: teamId, name: (m.teamName?.trim() || 'My team').slice(0, 60), logins: 'own', createdAt: now, deletedAt: null });
      if (m.teamId && (await cantPayTeam(this.ctx, pay)) === 'gone') {
        // begun, and the team was deleted since: it stays deleted, and so does its plan
        const on = (await subOf(this.ctx, owner))?.status === 'active';
        if (on) {
          await this.ctx.repo.subscriptions.update(sub!.id, { status: 'cancelled', endedAt: now, recurringToken: null, updatedAt: now });
          this.unapplied(pay.id, `order ${pay.id} (checkout, ${pay.amount} halalas): its team was deleted as it was paid. Refund it: pnpm --filter @labib/server refund ${pay.id}`);
        }
        await this.ctx.repo.changePayment(pay.id, () => ({ status: 'approved', providerTxnId: ev.transactionId, subscriptionId: sub?.id ?? null, ownerKind: owner.kind, ownerId: owner.id, updatedAt: now }));
        return;
      }
      // whoever makes a team is its first admin. Paying for one that is there gives nobody a place on it: they have theirs, or left
      if (!m.teamId && !(await this.ctx.repo.teamMembers.count({ teamId: team.id }))) await this.ctx.repo.teamMembers.insert({ id: `${team.id}:${account.id}`, teamId: team.id, accountId: account.id, role: 'admin', since: now });
      // a team workspace: its mark; a team bought again from its archive: the archive and its purge are called off
      if (m.mark || m.teamId) await activateSpace(this.ctx, team.id, m.mark);
      owner = { kind: 'team', id: team.id };
      hostName = team.name;
    }
    // (two pages of one person paid at the same moment: the second insert fails, its delivery comes again and finds the first)
    sub ??= await this.ctx.repo.subscriptions.insert({ id: subIdOf(pay), ownerKind: owner.kind, ownerId: owner.id, createdAt: now, ...fields });
    // joined under the offer: its price for the months promised (this payment was the first of them, unless it only started a trial)
    if (m.offer && offerFits(sub.plan, sub.interval)) await grantOffer(this.ctx, sub.id, m.offer.priceHalalas, m.offer.months ? m.offer.months - (m.trial ? 0 : 1) : null);
    else await clearOffer(this.ctx, sub.id);
    await this.computers.ensure(owner, sub, hostName);
    // before the order is marked paid, so a crash between the two can't lose the email (which waits for the mark)
    if (pay.amount > 0) await this.news.started(pay.id);
    const { id: subscriptionId, recurringToken } = sub;
    await this.ctx.repo.changePayment(pay.id, (p) => ({
      status: 'approved', providerTxnId: ev.transactionId, subscriptionId, ownerKind: owner.kind, ownerId: owner.id, updatedAt: this.ctx.clock(), ...(recurringToken ? {} : { meta: { ...p.meta, noCard: true } }),
    }));
    await this.fitComputer(owner, sub, pay.id);
    // (started by one that stopped halfway and didn't have the card's token)
    if (!recurringToken) await this.keepCard(pay.id, ev.recurringToken);
    // paid by someone who was made a member or suspended while the page was open (or removed this very moment): the team has what they paid for, and their card isn't kept
    if (work && !(await actingAdmins(this.ctx, owner.id)).includes(account.id)) await this.dropCard(owner.id, account.id, (await this.ctx.repo.teamMembers.get(`${owner.id}:${account.id}`)) ? 'changed' : 'left');
  }

  /**
   * The saved card of a plan that started without one, from a webhook that came after all. Only while that payment is the
   * plan's newest, its payer may still be charged for it, and no card or free plan took its place.
   */
  private async keepCard(orderId: string, token: string | undefined): Promise<void> {
    const pay = token ? await this.ctx.repo.payments.get(orderId) : undefined;
    const sub = pay?.meta.noCard && pay.subscriptionId ? await this.ctx.repo.subscriptions.get(pay.subscriptionId) : undefined;
    if (!pay || !sub) return;
    const newest = (await this.ctx.repo.payments.find({ subscriptionId: sub.id, purpose: 'checkout', status: 'approved' }, { orderBy: ['createdAt', 'desc'], limit: 1 }))[0];
    if (newest?.id !== pay.id || !(await mayCharge(this.ctx, sub, pay.accountId))) return;
    await this.ctx.repo.changeBilling(sub.id, pay.id, ({ sub: s, pay: p }) => {
      if (!s || !p?.meta.noCard || s.recurringToken || s.free || !['active', 'past_due', 'on_hold'].includes(s.status)) return null;
      const { noCard: _had, ...meta } = p.meta;
      return { sub: { recurringToken: token!, updatedAt: this.ctx.clock() }, pay: { meta } };
    });
  }

  /* ------------------------------------------------- payment pages nothing was heard of */

  /** its person came back from the payment page with success: the gateway is asked about it soon, unless the webhook comes first. Safe to call with anything, by anyone */
  async returned(orderId: string): Promise<void> {
    const now = this.ctx.clock();
    const first = await this.ctx.repo.changePayment(orderId, (p) => {
      const meta = { ...p.meta, returnedAt: now };
      return p.meta.returnedAt || !canLook({ ...p, meta }, now) ? null : { meta };
    });
    if (!first) return;
    const today = await this.ctx.repo.payments.find({ accountId: first.accountId, createdAt: { gt: now - DAY } });
    if (today.filter((p) => p.meta.returnedAt).length <= RETURNS_A_DAY) await enqueue(this.ctx, 'billing.look', { orderId }, { key: `look:${orderId}`, runAt: now + RETURN_LOOKS_MS[0]!, replaceDone: false });
  }

  /** the job after it: answers when to look again, null when it is settled or the rounds have it. What fails here the rounds try again, and tell */
  async lookReturned(orderId: string): Promise<number | null> {
    const p = await this.ctx.repo.payments.get(orderId);
    if (!p?.meta.returnedAt || !canLook(p, this.ctx.clock())) return null;
    try { await this.look(p); } catch (e) { this.ctx.log(`${p.id} is paid and not started yet: ${errMessage(e)}`); return null; }
    const after = await this.ctx.repo.payments.get(orderId);
    const now = this.ctx.clock();
    if (!after || !canLook(after, now)) return null;
    return RETURN_LOOKS_MS.map((ms) => p.meta.returnedAt! + ms).find((at) => at > now) ?? null;
  }

  /** each round: the pages whose look is due, a few at a time, those known to be paid and those their person came back from first */
  private async lookAtPages(): Promise<void> {
    const now = this.ctx.clock();
    const due = (await this.ctx.repo.payments.find({ status: { in: ['pending', 'declined'] }, purpose: { in: ['checkout', 'voice_hour', 'photo_pack'] }, createdAt: { gt: now - PAGE_OLD_MS } }, { orderBy: ['createdAt', 'desc'] }))
      .filter((p) => canLook(p, now) && lookDue(p, now));
    const rank = (p: PaymentRow): number => (p.meta.paidThere ? 0 : p.meta.returnedAt ? 1 : 2);
    // (then whoever waits longest since the last look; the sort keeps an account's newest first among those never looked at)
    due.sort((a, b) => rank(a) - rank(b) || (a.meta.askedAt ?? 0) - (b.meta.askedAt ?? 0));
    const seen = new Map<string, number>();
    const failed: { key: string; text: string }[] = [];
    let left = LOOKS_A_ROUND;
    for (const p of due) {
      const n = seen.get(p.accountId) ?? 0;
      if (n >= LOOKS_AN_ACCOUNT) continue;
      if (left-- <= 0) break;
      seen.set(p.accountId, n + 1);
      // the list can't be read: the others wait for the next round
      try { if ((await this.look(p)) === 'away') break; } catch (e) {
        this.ctx.log(`${p.id} is paid and not started yet: ${errMessage(e)}`);
        failed.push({ key: p.id, text: `order ${p.id} (${p.purpose}, ${p.amount} halalas): ${errMessage(e)}` });
      }
    }
    await this.ctx.alerts.state('billing.paid', 'A customer paid, and what they paid for could not be started', failed, PAID_TELL_MS);
  }

  /**
   * What the gateway's list says of an order. Every look goes through here: while the list can't be read, a lost payment
   * and a charge nobody answered stay as they are, so the owner is told once that has lasted.
   */
  private async listed(orderId: string): Promise<FoundOrder | null> {
    try {
      const found = await this.ctx.payments.findByOrder(orderId);
      await this.ctx.alerts.state('billing.list', 'The payment service’s list can’t be read', []);
      return found;
    } catch (e) {
      await this.ctx.alerts.state('billing.list', 'The payment service’s list can’t be read', [{ key: 'list', text: `${errMessage(e)}. Payments whose confirmation got lost aren’t found, and plans with an unanswered charge don’t renew` }], LIST_DOWN_MS);
      throw e;
    }
  }

  /** while it couldn't be read: tried again by itself, so the owner is told only of what lasts, and hears when it works again */
  async tryList(): Promise<void> {
    if (!(await this.ctx.alerts.open('billing.list')).some((a) => a.clearSince === null)) return;
    if (!(await this.ctx.repo.beat('watch:list', this.ctx.clock(), LIST_TRY_MS))) return;
    const [p] = await this.ctx.repo.payments.find({}, { orderBy: ['createdAt', 'desc'], limit: 1 });
    if (p) await this.listed(p.id).catch(() => undefined);
  }

  /**
   * What the page a person comes back to may say of their payment. "Not paid" only when that is known: a page refused once
   * can be paid after that, so one its person came back from with success is still being confirmed until the gateway's list
   * was read after the last look.
   */
  saidOnReturn(pay: PaymentRow | undefined, success: boolean): 'paid' | 'back' | 'failed' | 'waiting' {
    // (paid, and nothing could be started for it: all of it goes back)
    if (pay?.status === 'approved') return pay.meta.leaving ? 'back' : 'paid';
    if (pay && (pay.meta.paidThere || pay.meta.passed)) return 'waiting';
    if (!success) return 'failed';
    // (without a transaction the payment page never opened)
    if (pay?.status !== 'declined' || !pay.providerTxnId) return pay?.status === 'declined' ? 'failed' : 'waiting';
    const { returnedAt, heardAt } = pay.meta;
    return returnedAt && heardAt && heardAt >= returnedAt + RETURN_LOOKS_MS.at(-1)! ? 'failed' : 'waiting';
  }

  /** ask the gateway about one page, and do with a payment it lists what its webhook would have done. `away`: the list couldn't be read */
  private async look(p: PaymentRow): Promise<'looked' | 'away'> {
    const { repo } = this.ctx;
    const now = this.ctx.clock();
    // written down first, in one step: of two workers one asks, and a process that stops here doesn't ask again at once
    if (!(await repo.changePayment(p.id, (x) => (canLook(x, now) && lookDue(x, now) ? { meta: { ...x.meta, askedAt: now } } : null)))) return 'looked';
    let found: FoundOrder | null;
    try { found = await this.listed(p.id); } catch (e) { this.ctx.log(`the payment service couldn’t be asked about ${p.id}: ${errMessage(e)}`); return 'away'; }
    if (found?.status !== 'approved' && p.meta.returnedAt) await repo.changePayment(p.id, (x) => (x.status === 'approved' ? null : { meta: { ...x.meta, heardAt: now } }));
    if (!found || found.status === 'pending') return 'looked';
    const event = (transactionId: string, amountHalalas: number, status: 'approved' | 'declined', recurringToken?: string): PaymentEvent => ({
      id: `look:${transactionId}`, transactionId, orderId: p.id, status, rawStatus: 'listed', type: 'purchase', amountHalalas, ...(recurringToken ? { recurringToken } : {}),
    });
    if (found.status === 'declined') { await this.apply(event(found.transactionId, found.amountHalalas, 'declined')); return 'looked'; }
    if (found.refunded) { this.ctx.log(`${p.id} was paid and given back at the payment service; nothing is started for it`); await this.passOver(p.id, found.transactionId); return 'looked'; }
    if (!(await repo.changePayment(p.id, (x) => (x.status === 'approved' ? null : { meta: { ...x.meta, paidThere: true } })))) return 'looked';
    this.ctx.log(`${p.id} is paid at the payment service and its webhook hasn’t come: going on without it`);
    await this.apply(event(found.transactionId, found.amountHalalas, 'approved', found.recurringToken));
    for (const o of found.others ?? []) await this.apply(event(o.transactionId, o.amountHalalas, 'approved'));
    return 'looked';
  }

  private async passOver(orderId: string, transactionId: string): Promise<void> {
    await this.ctx.repo.changePayment(orderId, (p) => (p.status === 'approved' ? null : { meta: { ...p.meta, passed: transactionId } }));
  }

  /** a computer already there whose shape differs from the plan's (a returning customer on another plan) is resized */
  private async fitComputer(owner: Owner, sub: SubscriptionRow, orderId?: string): Promise<void> {
    const c = await computerOf(this.ctx, owner);
    const want = PLANS[sub.plan].shape;
    if (c && (c.shape.cpu !== want.cpu || c.shape.memory !== want.memory) && c.state !== 'provisioning') await this.computers.resize(owner, want, orderId);
  }

  /* --------------------------------------------------------------- free plans */

  /**
   * A personal plan for nothing: the owner's, from the admin website (`PanelService.giveFree` checks who and which server).
   * No order, no payment, no card kept: a card a paid plan left here is forgotten, so nothing can charge it later. `until`:
   * its last moment, when it ends as a cancelled plan does (the files are kept KEEP_DAYS_AFTER_END); null: its months roll
   * on until the owner ends it. Given again it takes the new plan and end date, and the computer already there stays.
   */
  async giveFree(accountId: string, o: { plan: CloudPlanId; until: number | null; by: string; host: string | null }): Promise<{ sub: SubscriptionRow; computer: ComputerRow }> {
    if (planIsWork(o.plan)) throw E.invalid('A free plan is a personal plan.');
    const owner: Owner = { kind: 'account', id: accountId };
    await refuseLeaving(this.ctx, accountId);
    const now = this.ctx.clock();
    const fields = {
      plan: o.plan, interval: 'monthly' as const, status: 'active' as const, periodStart: now, periodEnd: o.until ?? now + periodLengthMs('monthly'), seats: null,
      cancelAtPeriodEnd: o.until !== null, scheduledChange: null, trialEndsAt: null, pastDueEndsAt: null, recurringToken: null, endedAt: null, updatedAt: now, free: { by: o.by, at: now, until: o.until },
    };
    const had = await subOf(this.ctx, owner);
    const sub = had
      ? (await this.ctx.repo.subscriptions.update(had.id, fields))!
      : await this.ctx.repo.subscriptions.insert({ id: newId('sub'), ownerKind: owner.kind, ownerId: owner.id, region: 'sa', createdAt: now, ...fields });
    await clearOffer(this.ctx, sub.id);
    const computer = await this.computers.ensure(owner, sub, 'Labib Cloud', o.host);
    await this.fitComputer(owner, sub);
    // the same plan given again changes nothing for its person
    const same = had?.free && had.status === 'active' && had.plan === o.plan && had.free.until === o.until;
    if (!same) await this.news.free(sub, !!had && !had.free && ['active', 'past_due', 'on_hold'].includes(had.status));
    return { sub, computer };
  }

  /** the owner ends a free plan now: the computer stops and its files are kept, as when any plan ends */
  async endFree(accountId: string): Promise<boolean> {
    const o: Owner = { kind: 'account', id: accountId };
    const sub = await subOf(this.ctx, o);
    if (!sub?.free || sub.status !== 'active') return false;
    await this.end(sub, o);
    return true;
  }

  /* ------------------------------------------------------------------ portal */

  /** `POST /v1/billing/portal`: a link to our own account page (invoices, cancel at the period's end, keep it) */
  portal(account: AccountRow, team?: string): CloudPortalResponse {
    const expiresAt = this.ctx.clock() + PORTAL_TTL_MS;
    const token = signPayload(this.ctx.config.serverSecret, { k: 'portal', a: account.id, v: account.emailVerified, ...(team ? { t: team } : {}), e: expiresAt });
    return { url: `${this.ctx.config.publicUrl}/portal?t=${encodeURIComponent(token)}`, expiresAt };
  }

  /**
   * What a plan owes, paid with a card on the payment page, from the account page (a team's: its admins'): the plan as it
   * is, or as a change that waits makes it, and that card is kept for its renewals.
   */
  async payOwed(account: AccountRow, o: Owner): Promise<CloudCheckoutResponse> {
    const sub = await subOf(this.ctx, o);
    if (!sub || sub.free || !['past_due', 'on_hold'].includes(sub.status)) throw E.conflict(BILLING_WORDS.nothingOwed);
    const { plan, interval, seats } = await nextCharge(this.ctx, sub);
    if (o.kind === 'account') return this.checkout(account, { plan, interval, region: sub.region });
    const team = await this.ctx.repo.teams.get(o.id);
    const members = Math.max(CLOUD_TEAM_MEMBERS.min, seats ?? 0, await this.ctx.repo.teamMembers.count({ teamId: o.id }));
    return this.checkout(account, { plan, interval, members, region: sub.region, ...(team ? { teamName: team.name } : {}) }, { teamId: o.id });
  }

  /** what a team's plan that ended costs when it is started again: the plan and period it had, for its seats, or everyone on it and invited if that is more. Null: it can't be (`canStartAgain`) */
  async againFor(teamId: string): Promise<{ plan: CloudPlanId; interval: CloudInterval; members: number; amount: number } | null> {
    const o: Owner = { kind: 'team', id: teamId };
    const sub = await subOf(this.ctx, o);
    if (!sub || !canStartAgain(sub, await this.ctx.repo.teamSpaces.get(teamId), await computerOf(this.ctx, o))) return null;
    const members = Math.max(CLOUD_TEAM_MEMBERS.min, sub.seats ?? 0, await this.teamUsed(teamId));
    return { plan: sub.plan, interval: sub.interval, members, amount: periodAmount(sub.plan, sub.interval, members) };
  }

  /**
   * `POST /v1/teams/:id/billing/start-again`, and the team's page (its acting admins: the callers check that): a plan that
   * ended is bought again through the ordinary checkout. The same team, computer and files come back while they are kept.
   */
  async startAgain(account: AccountRow, teamId: string, web = false): Promise<CloudCheckoutResponse> {
    const [again, team] = [await this.againFor(teamId), await this.ctx.repo.teams.get(teamId)];
    if (!again || !team) throw E.conflict(BILLING_WORDS.nothingOwed);
    const { plan, interval, members } = again;
    const region = (await subOf(this.ctx, { kind: 'team', id: teamId }))!.region;
    return this.checkout(account, { plan, interval, members, region, teamName: team.name }, { teamId, ...(web ? { web } : {}) });
  }

  /** the subscription ends at the period's end (or no longer does) */
  async setCancelAtPeriodEnd(o: Owner, cancel: boolean): Promise<SubscriptionRow> {
    const sub = await subOf(this.ctx, o);
    if (!sub || sub.status === 'expired' || sub.status === 'cancelled') throw E.noSubscription('Nothing to manage yet.');
    if (sub.free) throw E.conflict(BILLING_WORDS.free);
    if (!cancel && o.kind === 'account') await refuseLeaving(this.ctx, o.id);
    const after = (await this.ctx.repo.subscriptions.update(sub.id, { cancelAtPeriodEnd: cancel, updatedAt: this.ctx.clock() }))!;
    if (cancel && !sub.cancelAtPeriodEnd) await this.news.cancelled(after);
    return after;
  }

  /**
   * Whoever's card pays for a team takes it off, whatever their place on the team is now: it isn't charged for the team
   * again. The plan stays as it is to the end of what is paid for; then it is owed, as with any plan without a card.
   * Asked again it changes nothing, and a card of somebody else's stays.
   */
  async takeCardOff(accountId: string, teamId: string): Promise<void> {
    await this.dropCard(teamId, accountId, 'own');
  }

  /**
   * This person was made a member of the team or suspended, isn't on it any more, or took their card off: a card of theirs
   * that pays for it goes with that, and doesn't come back by itself. The admins who are left are written to, and its person
   * when an admin's change took it off: asked for first, so a stop after the card is off can't lose the emails, which wait
   * for that (services/planNews.ts). Asked again it changes nothing.
   */
  async dropCard(teamId: string, accountId: string, why: CardOffWhy = 'changed'): Promise<void> {
    const sub = await subOf(this.ctx, { kind: 'team', id: teamId });
    if (sub && (await paysTeam(this.ctx, sub, accountId))) await this.news.cardOff(sub, why);
    if (await forgetTeamCard(this.ctx, teamId, accountId, why)) this.ctx.log(`the card that paid for team ${teamId} was taken off: ${why === 'own' ? 'its owner asked for that' : why === 'left' ? 'its owner isn’t on the team any more' : 'its owner doesn’t manage the team any more'}`);
  }

  /* --------------------------------------------------------------- plan change */

  private async liveSub(o: Owner): Promise<SubscriptionRow> {
    const sub = await subOf(this.ctx, o);
    if (!sub || ['expired', 'cancelled', 'failed', 'pending'].includes(sub.status)) throw E.noSubscription('There’s no Labib Cloud plan to change on this account.');
    if (sub.status === 'on_hold') throw E.onHold(BILLING_WORDS.owed);
    if (sub.status === 'past_due') throw E.conflict(BILLING_WORDS.owed);
    if (sub.free) throw E.conflict(BILLING_WORDS.free);
    return sub;
  }

  private async validateChange(o: Owner, sub: SubscriptionRow, req: CloudPlanChangeRequest): Promise<Plan & { kind: 'upgrade' | 'downgrade' }> {
    const team = o.kind === 'team';
    if (team !== planIsWork(req.plan)) throw E.invalid(team ? 'Pick a Work plan.' : 'Pick a personal plan.');
    let seats: number | undefined;
    if (team) {
      seats = req.seats ?? sub.seats ?? CLOUD_TEAM_MEMBERS.min;
      const max = PLANS[req.plan].maxMembers ?? CLOUD_TEAM_MEMBERS.max;
      if (seats > max) throw E.planLimit(`${PLANS[req.plan].name} takes up to ${max} members. Move up to a bigger plan for more.`);
      if (seats < CLOUD_TEAM_MEMBERS.min) throw E.invalid(`A team has at least ${CLOUD_TEAM_MEMBERS.min} seats.`);
      const used = await this.teamUsed(o.id);
      if (seats < used) throw E.seatLimit(`${used} people are on the team or invited: remove someone or call an invite off first.`);
    }
    const kind = changeKind({ plan: sub.plan, interval: sub.interval, seats: sub.seats ?? undefined }, { plan: req.plan, interval: req.interval, seats });
    if (kind === 'same') throw E.conflict(team ? BILLING_WORDS.sameTeamPlan : BILLING_WORDS.samePlan);
    return { plan: req.plan, interval: req.interval, ...(seats !== undefined ? { seats } : {}), kind };
  }

  /**
   * What a change costs and when it applies. `newCycle`: the subscription starts a new paid period now. A plan on its
   * free trial that moves to a plan with no trial (Starter to Pro) ends the trial and pays the new plan's whole price now;
   * one that stays on a plan with a trial (Starter monthly to yearly) keeps its trial's days and is charged when they end.
   */
  private async compute(o: Owner, sub: SubscriptionRow, to: Plan & { kind: 'upgrade' | 'downgrade' }): Promise<CloudPlanChangePreview & { newCycle: boolean }> {
    const now = this.ctx.clock();
    const c = await computerOf(this.ctx, o);
    const have: CloudShape = c?.shape ?? PLANS[sub.plan].shape;
    const want = PLANS[to.plan].shape;
    const shape: CloudShape = { cpu: want.cpu, memory: want.memory, disk: Math.max(want.disk, have.disk) };
    const recurring = planPrice(to.plan, to.interval, to.seats);
    const seats = to.seats;
    if (to.kind === 'downgrade') return { kind: 'downgrade', when: 'scheduled', effectiveAt: sub.periodEnd, recurring, shape, ...(seats ? { seats } : {}), newCycle: false };
    // an upgrade: the new plan's cycle less what is left of the old one; seats alone: the difference for the time left
    const trialing = !!sub.trialEndsAt && sub.trialEndsAt > now;
    const moved = to.plan !== sub.plan || to.interval !== sub.interval;
    const endsTrial = trialing && moved && !planHasTrial(to.plan);
    const newCycle = moved && (!trialing || endsTrial);
    const left = Math.max(0, Math.min(1, (sub.periodEnd - now) / Math.max(1, sub.periodEnd - sub.periodStart)));
    // what the period under way really cost: the offer's price while it holds, or what was actually paid for this period (a 1-month offer has 0 months left after checkout)
    const listed = dueAmount(sub, await offerOf(this.ctx, sub));
    const paid = (await this.ctx.repo.payments.find({ subscriptionId: sub.id }))
      .filter((p) => p.status === 'approved' && !p.meta.settled?.lost && (p.purpose === 'checkout' || p.purpose === 'renewal') && p.createdAt >= sub.periodStart - 60_000)
      .sort((a, b) => b.createdAt - a.createdAt)[0];
    const oldAmount = paid && paid.amount > 0 && paid.amount < listed ? paid.amount : listed;
    const newAmount = periodAmount(to.plan, to.interval, to.seats);
    const amount = trialing ? (endsTrial ? newAmount : 0) : newCycle ? Math.max(0, newAmount - Math.round(oldAmount * left)) : Math.max(0, Math.round((newAmount - oldAmount) * left));
    return { kind: 'upgrade', when: 'immediate', effectiveAt: now, ...(amount > 0 ? { chargeNow: priceOf(amount, 'once') } : {}), recurring, shape, ...(seats ? { seats } : {}), newCycle };
  }

  async previewPlanChange(o: Owner, req: CloudPlanChangeRequest): Promise<CloudPlanChangePreview> {
    const sub = await this.liveSub(o);
    const to = await this.validateChange(o, sub, req);
    const { newCycle: _n, ...preview } = await this.compute(o, sub, to);
    return preview;
  }

  async changePlan(account: AccountRow, o: Owner, req: CloudPlanChangeRequest): Promise<CloudPlanChangeResponse> {
    const sub = await this.liveSub(o);
    await refuseLeaving(this.ctx, account.id);
    const to = await this.validateChange(o, sub, req);
    const { newCycle, ...preview } = await this.compute(o, sub, to);
    const now = this.ctx.clock();
    let next: SubscriptionRow;
    if (preview.when === 'scheduled') {
      next = (await this.ctx.repo.subscriptions.update(sub.id, { scheduledChange: { plan: to.plan, interval: to.interval, at: sub.periodEnd, ...(to.seats ? { seats: to.seats } : {}) }, updatedAt: now }))!;
    } else {
      const due = preview.chargeNow?.amount ?? 0;
      if (due > 0) {
        // (nor one that may be charged: its owner is leaving, or left the team)
        if (!sub.recurringToken || !(await mayCharge(this.ctx, sub, account.id))) throw E.conflict(CHANGE_WORDS.noCard);
        // (what it changes is on the order: `paidFor`)
        const change = { plan: to.plan, interval: to.interval, ...(to.seats ? { seats: to.seats } : {}), period: sub.periodEnd, newCycle, from: { plan: sub.plan, interval: sub.interval, seats: sub.seats } };
        const said = await this.charge(sub, due, 'upgrade', account.id, `Labib plan change to ${PLANS[to.plan].name}`, { change });
        if (said !== 'approved') throw E.conflict(CHANGE_WORDS[said]);
        next = (await this.ctx.repo.subscriptions.get(sub.id))!;
      } else {
        // (not under a charge whose result isn't known: it says what the plan becomes)
        const r = await this.ctx.repo.changeBilling(sub.id, null, ({ open }) => (open.length ? null : { sub: this.changed(to, newCycle, now) }));
        if (!r.changed) throw E.conflict(CHANGE_WORDS.earlier);
        next = r.sub!;
        await this.afterChange(o, sub, to);
      }
    }
    return { ...preview, subscription: subscriptionView(next, await offerOf(this.ctx, next)) };
  }

  /** a plan change that applies now, on its subscription */
  private changed(to: Plan, newCycle: boolean, now: number): Partial<SubscriptionRow> {
    return {
      plan: to.plan, interval: to.interval, seats: to.seats ?? null, scheduledChange: null, updatedAt: now,
      ...(newCycle ? { periodStart: now, periodEnd: now + periodLengthMs(to.interval), trialEndsAt: null } : {}),
    };
  }
  /** and what follows it */
  private async afterChange(o: Owner, from: { plan: CloudPlanId; interval: CloudInterval }, to: Plan, orderId?: string): Promise<void> {
    // off Starter monthly: the offer's price ends with it
    const sub = await subOf(this.ctx, o);
    if (sub && (to.plan !== from.plan || to.interval !== from.interval)) await clearOffer(this.ctx, sub.id);
    await this.fitPlan(o, to.plan, orderId);
  }
  /** the computer gets the plan's size (its disk never shrinks); nothing when it has it */
  private async fitPlan(o: Owner, plan: CloudPlanId, orderId?: string): Promise<void> {
    const c = await computerOf(this.ctx, o);
    const want = PLANS[plan].shape;
    const disk = c ? Math.max(want.disk, c.shape.disk) : 0;
    if (c && c.state !== 'deleted' && (want.cpu !== c.shape.cpu || want.memory !== c.shape.memory || disk !== c.shape.disk)) await this.computers.resize(o, { ...want, disk }, orderId);
  }

  async cancelPlanChange(o: Owner): Promise<void> {
    const sub = await subOf(this.ctx, o);
    if (!sub?.scheduledChange) throw E.conflict(BILLING_WORDS.noChange);
    await this.ctx.repo.subscriptions.update(sub.id, { scheduledChange: null, updatedAt: this.ctx.clock() });
  }

  /** seats go down (or up) at the next billing date: what a removed member's `dropSeat` asks for */
  async scheduleSeats(sub: SubscriptionRow, seats: number): Promise<void> {
    const sc = sub.scheduledChange;
    await this.ctx.repo.subscriptions.update(sub.id, { scheduledChange: { plan: sc?.plan ?? sub.plan, interval: sc?.interval ?? sub.interval, at: sub.periodEnd, seats }, updatedAt: this.ctx.clock() });
  }

  /* ------------------------------------------------------------------ charging */

  /**
   * Charge the saved card now, once: while a charge of this subscription is open (its result isn't known) or the
   * subscription isn't as the caller read it any more, nothing is charged (`earlier`, `changed`). The order is written
   * down first, so a process that stops in the middle leaves it open (`settleOpen`). `waiting`: no answer yet;
   * `tooLate`: paid, but there is nothing left to do with it; `unreached`: the gateway wasn't, and there is no order.
   */
  private async charge(sub: SubscriptionRow, amount: number, purpose: 'renewal' | 'upgrade', accountId: string, description: string, meta: PaymentMeta): Promise<'approved' | 'declined' | 'waiting' | 'earlier' | 'changed' | 'unreached' | 'tooLate'> {
    // what its period was paid with is on its way back, and may end the plan
    if (await this.goingBack(sub)) return 'earlier';
    const now = this.ctx.clock();
    // the order is listed under whose card it is, for a team not always who pressed the button, nor its first admin
    const order: PaymentRow = {
      id: newId('ord'), subscriptionId: sub.id, ownerKind: sub.ownerKind, ownerId: sub.ownerId, accountId: (await cardOwner(this.ctx, sub)) ?? accountId, purpose, amount, currency: 'SAR', status: 'pending', providerTxnId: null, meta, createdAt: now, updatedAt: now,
    };
    const read = JSON.stringify(sub);
    const claim = await this.ctx.repo.changeBilling(sub.id, null, ({ sub: s, open }) => (open.length || JSON.stringify(s) !== read ? null : { insert: order }));
    if (!claim.changed) return claim.open.length ? 'earlier' : 'changed';
    // the card of someone who is leaving, or who just took it off, is never charged: the last look, right before the gateway is asked
    if ((await this.ctx.repo.subscriptions.get(sub.id))?.recurringToken !== sub.recurringToken || !(await mayCharge(this.ctx, sub, accountId))) {
      this.ctx.log(`${order.id} was not charged: the card was taken off, or is of someone who left the team or whose account is being deleted`);
      await this.settleCharge(order, { status: 'declined' });
      return 'declined';
    }
    let r: ChargeResult;
    try { r = await this.ctx.payments.chargeRecurring({ orderId: order.id, recurringToken: sub.recurringToken!, amountHalalas: amount, currency: 'SAR', description }); } catch (e) { r = { status: 'unknown', reason: errMessage(e) }; }
    if (r.status === 'unsent') {
      this.ctx.log(`${order.id} was not charged: ${r.reason ?? 'the payment service could not be reached'}`);
      await this.ctx.repo.payments.deleteWhere({ id: order.id, status: 'pending' });
      return 'unreached';
    }
    if (r.status === 'unknown') {
      this.ctx.log(`${order.id}: nobody knows yet whether it was charged (${r.reason ?? 'no answer'})`);
      // its webhook may have settled it meanwhile
      return this.outcome((await this.ctx.repo.payments.get(order.id)) ?? order);
    }
    return this.settleCharge(order, { status: r.status, ...(r.transactionId ? { transactionId: r.transactionId } : {}) });
  }

  private outcome(pay: PaymentRow): 'approved' | 'declined' | 'waiting' | 'tooLate' {
    if (pay.meta.settled) return pay.meta.settled.lost ? 'tooLate' : 'approved';
    return pay.status === 'pending' ? 'waiting' : pay.status;
  }

  /**
   * What became of a charge, from whoever says it first: the answer, the webhook, the gateway when asked, or an operator.
   * The order and its subscription change in one step, so it counts once. A refusal of what is paid, or already written
   * down as declined, changes nothing; a payment counts also after a refusal.
   */
  private async settleCharge(order: PaymentRow, said: { status: 'approved' | 'declined'; transactionId?: string }): Promise<'approved' | 'declined' | 'waiting' | 'tooLate'> {
    const now = this.ctx.clock();
    const r = await this.ctx.repo.changeBilling(order.subscriptionId!, order.id, ({ sub, pay }) => {
      if (!pay || pay.status === 'approved' || pay.meta.settled) return null;
      const txn = said.transactionId ?? pay.providerTxnId;
      if (said.status === 'declined') {
        if (pay.status !== 'pending') return null;
        const owes = sub && pay.purpose === 'renewal' && pay.meta.renews?.period === sub.periodEnd ? this.owed(sub, now) : null;
        return { pay: { status: 'declined', providerTxnId: txn, updatedAt: now }, ...(owes ? { sub: owes } : {}) };
      }
      const paid = paidFor(pay, sub, now);
      const lost = typeof paid === 'string' ? { lost: paid } : {};
      return { pay: { status: 'pending', providerTxnId: txn, meta: { ...pay.meta, settled: { at: now, ...lost } }, updatedAt: now }, ...(typeof paid === 'string' ? {} : { sub: { ...paid, updatedAt: now } }) };
    });
    if (!r.pay) return 'waiting';
    if (r.changed && r.pay.meta.settled) await this.finishCharge(r.pay);
    else if (r.changed && r.sub?.status === 'past_due' && order.purpose === 'renewal') await this.news.renewalFailed(r.sub);
    return this.outcome(r.pay);
  }

  /** a renewal that wasn't paid; null: nothing is owed (the plan is over, free, or its person cancelled the renewal meanwhile, and it ends) */
  private owed(sub: SubscriptionRow, now: number): Partial<SubscriptionRow> | null {
    if (sub.free || !(sub.status === 'past_due' || (sub.status === 'active' && !sub.cancelAtPeriodEnd))) return null;
    return { status: 'past_due', pastDueEndsAt: sub.pastDueEndsAt ?? now + this.ctx.config.GRACE_DAYS * DAY, updatedAt: now };
  }

  /** what follows a charge that was paid: each step can be done again, and the order is marked paid last */
  private async finishCharge(pay: PaymentRow): Promise<void> {
    const { settled, renews, change } = pay.meta;
    const sub = await this.ctx.repo.subscriptions.get(pay.subscriptionId!);
    if (settled!.lost || !sub) {
      this.unapplied(pay.id, `order ${pay.id} (${pay.purpose}, ${pay.amount} halalas): ${settled!.lost ?? 'its plan is gone'}. Refund it: pnpm --filter @labib/server refund ${pay.id}`);
    } else {
      const o: Owner = { kind: sub.ownerKind, id: sub.ownerId };
      if (renews) {
        if (renews.monthsLeft !== undefined) await setOfferMonths(this.ctx, sub.id, renews.monthsLeft);
        else await clearOffer(this.ctx, sub.id);
        if (renews.moved) await this.fitPlan(o, renews.plan, pay.id);
      } else if (change) await this.afterChange(o, change.from ?? change, change, pay.id);
      // it was on hold: the computer comes back
      const c = await computerOf(this.ctx, o);
      if (c?.state === 'on-hold' || (sub.status === 'active' && c?.exportUntil)) await this.computers.ensure(o, sub, c.hostName);
    }
    await this.ctx.repo.changePayment(pay.id, (p) => (p.status === 'pending' ? { status: 'approved', updatedAt: this.ctx.clock() } : null));
  }

  /**
   * The charges whose result isn't known: the gateway is asked what became of them, and one still unknown after
   * `OPEN_LIMIT_MS` is told to the operators, once a day, until it is settled. Nothing is charged meanwhile.
   */
  private async settleOpen(): Promise<void> {
    const { repo } = this.ctx;
    const stuck: { key: string; text: string }[] = [];
    for (const p of await repo.payments.find({ status: 'pending', purpose: { in: ['renewal', 'upgrade'] } }, { orderBy: ['createdAt', 'asc'] })) {
      const now = this.ctx.clock();
      try {
        // paid, and the process that was finishing it stopped
        if (p.meta.settled) { if (now - p.meta.settled.at >= MINUTE) await this.finishCharge(p); continue; }
        if (now - p.createdAt >= ASK_AFTER_MS && now - (p.meta.askedAt ?? 0) >= ASK_AGAIN_MS) {
          await repo.changePayment(p.id, (x) => ({ meta: { ...x.meta, askedAt: now } }));
          const found = await this.listed(p.id);
          if (found && found.status !== 'pending' && (found.status === 'declined' || found.amountHalalas === p.amount)) { await this.settleCharge(p, { status: found.status, transactionId: found.transactionId }); continue; }
        }
      } catch (e) { this.ctx.log(`${p.id} is still open: ${errMessage(e)}`); }
      if (now - p.createdAt >= OPEN_LIMIT_MS) stuck.push({ key: p.id, text: `order ${p.id} (${p.purpose}, ${p.amount} halalas) of subscription ${p.subscriptionId}` });
    }
    await this.ctx.alerts.state('billing.open', 'Nobody knows whether a card was charged', stuck);
  }

  /** the operator looked an open charge up at the payment service (admin/settle.ts): was it paid (`transactionId`), or not (null) */
  async settleByHand(orderId: string, transactionId: string | null): Promise<string> {
    const p = await this.ctx.repo.payments.get(orderId);
    if (!p || !isCharge(p) || p.status === 'approved' || p.meta.settled || (p.status === 'declined' && !transactionId)) throw E.conflict('That order isn’t an open charge.');
    const said = await this.settleCharge(p, transactionId ? { status: 'approved', transactionId } : { status: 'declined' });
    if (said === 'approved') return `${orderId}: paid. The ${p.purpose === 'renewal' ? 'plan renewed' : 'plan changed'}`;
    if (said === 'tooLate') return `${orderId}: paid, but nothing could be done with it any more. Refund it: pnpm --filter @labib/server refund ${orderId}`;
    return `${orderId}: not paid. A renewal is tried again by itself`;
  }

  /* ----------------------------------------------------------------- refunds */

  /**
   * Refund an approved payment (all of it by default): the operator's tool (`pnpm --filter @labib/server refund`). The
   * gateway allows one refund per transaction, so the refund is kept on the payment and a second one is refused. One that
   * was asked for and not answered may have been made: it is looked up, and asked for again only when the operator has
   * seen at the gateway that nothing went back (`again`). `done`: they saw, or made it there, that it did. All of what a
   * plan's period was paid with, given back, ends that plan (`endRefunded`).
   */
  async refund(orderId: string, amountHalalas?: number, seen?: 'again' | 'done'): Promise<{ refundId: string; amountHalalas: number }> {
    const p = await this.ctx.repo.payments.get(orderId);
    if (!p || p.status !== 'approved' || !p.providerTxnId) throw E.conflict('That payment can’t be refunded.');
    if (p.meta.refund) throw E.conflict('That payment was refunded already.');
    const asked = p.meta.refunding;
    const amount = refundAmount(p, amountHalalas);
    if (!Number.isInteger(amount) || amount <= 0 || amount > p.amount) throw E.invalid(`The refund must be between 1 and ${p.amount} halalas.`);
    if (seen === 'done') return this.refundMade(p.id, 'by-hand', amount);
    if (asked && !asked.refused) {
      if (this.ctx.clock() - asked.at < ASK_AFTER_MS) throw E.conflict('That refund was asked for a moment ago. Wait two minutes, then look it up at the payment service.');
      if ((await this.listed(p.id).catch(() => null))?.refunded) return this.refundMade(p.id, `listed:${p.providerTxnId}`, asked.amountHalalas);
      if (seen !== 'again') throw E.conflict(`That refund was asked for already and the payment service never said whether it was made. Look the order up there. If the money went back: refund ${p.id} done. If it did not: refund ${p.id} again`);
    }
    return this.sendRefund(p, amount);
  }

  /**
   * Ask the gateway for a refund, once: that it is asked is written down first, on the payment as `p` was read, so of two
   * that try at the same moment one asks, and a stop right after leaves it "asked, not answered" (`settleRefunds`).
   */
  private async sendRefund(p: PaymentRow, amount: number): Promise<{ refundId: string; amountHalalas: number }> {
    const now = this.ctx.clock();
    const read = JSON.stringify(p.meta.refunding ?? null);
    const mine = { at: now, amountHalalas: amount };
    const claimed = await this.ctx.repo.changePayment(p.id, (x) => (x.status !== 'approved' || !x.providerTxnId || x.meta.refund || JSON.stringify(x.meta.refunding ?? null) !== read
      ? null : { refundDue: x.refundDue ?? now, meta: { ...x.meta, refunding: mine }, updatedAt: now }));
    if (!claimed) throw E.conflict('That payment is being refunded already.');
    let r: { refundId: string };
    try { r = await this.ctx.payments.refund({ transactionId: claimed.providerTxnId!, amountHalalas: amount }); } catch (e) {
      const refused = isRefusal(e);
      // nothing went back. Money that has to is still owed: sent again by the rounds when the gateway wasn't reached, by hand when it said no
      if (refused || (e as { unsent?: boolean }).unsent) {
        await this.ctx.repo.changePayment(p.id, (x) => {
          if (x.meta.refund || x.meta.refunding?.at !== now) return null;
          const { refunding: _asked, ...meta } = x.meta;
          return x.meta.leaving ? { meta: refused ? { ...meta, refunding: { ...mine, refused: true } } : meta } : { refundDue: null, meta };
        });
      }
      throw e;
    }
    return this.refundMade(p.id, r.refundId, amount);
  }

  /** the money went back: written down, then the plan it paid for ends, then it is told. Each step can be done again, and `refundDue` goes last */
  private async refundMade(orderId: string, refundId: string, amountHalalas: number): Promise<{ refundId: string; amountHalalas: number }> {
    const now = this.ctx.clock();
    const done = await this.ctx.repo.changePayment(orderId, (x) => {
      if (x.meta.refund) return null;
      const { refunding: _asked, ...meta } = x.meta;
      return { refundDue: x.refundDue ?? now, meta: { ...meta, refund: { id: refundId, amountHalalas, at: now } }, updatedAt: now };
    });
    if (done) this.ctx.log(`refund ${refundId}: ${amountHalalas} halalas of ${orderId}`);
    const p = done ?? (await this.ctx.repo.payments.get(orderId))!;
    await this.refundTold(p);
    return { refundId: p.meta.refund!.id, amountHalalas: p.meta.refund!.amountHalalas };
  }

  private async refundTold(p: PaymentRow): Promise<void> {
    await this.endRefunded(p);
    if (p.meta.leaving) {
      this.ctx.log(`payment ${p.id} ${this.cameFor(p)}. It was refunded`);
      const { forTeam } = p.meta;
      await this.ctx.alerts.event(forTeam ? 'payment:team' : 'payment:leaving', forTeam ? 'A payment arrived for a team it can’t be used for' : 'A payment arrived for an account that is being deleted',
        { key: p.id, text: `order ${p.id}, ${p.amount} halalas${forTeam ? `, ${this.cameFor(p)}` : ''}. It was refunded` });
    }
    await this.news.refunded(p.id);
    await this.ctx.repo.changePayment(p.id, (x) => (x.meta.refund ? { refundDue: null } : null));
  }

  /**
   * What the period under way of a plan was paid with: its newest checkout or renewal that was paid, also one that is still
   * being finished. A plan change's extra charge isn't it, also when a new period began with that: what was left of this
   * payment went into it.
   */
  private async periodPayment(sub: SubscriptionRow): Promise<PaymentRow | undefined> {
    const at = (p: PaymentRow): number => p.meta.settled?.at ?? p.createdAt;
    const mine = await this.ctx.repo.payments.find({ subscriptionId: sub.id, purpose: { in: ['checkout', 'renewal'] } });
    // (a checkout that began this period a moment ago says whose it is only once it is marked paid)
    const beginning = (await this.ctx.repo.payments.find({ status: 'pending', purpose: 'checkout', createdAt: { gt: this.ctx.clock() - 2 * PAGE_OLD_MS } }))
      .filter((p) => p.meta.settled && planIsWork(p.meta.plan!) === (sub.ownerKind === 'team') && (sub.ownerKind === 'team' ? teamIdOf(p) : p.accountId) === sub.ownerId);
    return [...mine, ...beginning].filter((p) => (p.status === 'approved' || p.meta.settled) && !p.meta.settled?.lost).sort((a, b) => at(b) - at(a))[0];
  }

  /** does this plan end when all of this payment is back */
  private async standsOn(sub: SubscriptionRow, p: PaymentRow): Promise<boolean> {
    return goesOn(sub) && !p.meta.leaving && (await this.periodPayment(sub))?.id === p.id;
  }

  /** all of what its period was paid with is on its way back, or is back and the plan hasn't been ended yet: nothing is charged for it meanwhile */
  private async goingBack(sub: SubscriptionRow): Promise<boolean> {
    const p = await this.periodPayment(sub);
    if (!p) return false;
    const { refund, refunding: asked } = p.meta;
    return refund ? !!p.refundDue && refund.amountHalalas >= p.amount : !!asked && !asked.refused && asked.amountHalalas >= p.amount;
  }

  /**
   * All of what a plan's period was paid with went back: the plan ends now, the way any plan ends, and its card is
   * forgotten. Part of it, an older payment, a plan change's extra charge or an hour of voice ends nothing. That it ended is
   * written on the payment in the same step: after a stop only what follows is done again, and not to a plan bought since.
   */
  private async endRefunded(p: PaymentRow): Promise<void> {
    if (!p.subscriptionId || (p.meta.refund?.amountHalalas ?? 0) < p.amount) return;
    for (let i = 0; i < 5; i++) {
      const sub = await this.ctx.repo.subscriptions.get(p.subscriptionId);
      if (!sub) return;
      const o: Owner = { kind: sub.ownerKind, id: sub.ownerId };
      const ended = (await this.ctx.repo.payments.get(p.id))?.meta.ended;
      if (ended !== undefined) {
        // (a team its owner deleted since is kept by its archive's days)
        const archived = o.kind === 'team' && !!(await this.ctx.repo.teamSpaces.get(o.id))?.archivedAt;
        if (sub.status === 'expired' && sub.endedAt === ended && !archived) await this.ended(sub, o);
        return;
      }
      if (!(await this.standsOn(sub, p))) return;
      if (await this.end(sub, o, p.id)) { this.ctx.log(`subscription ${sub.id} ended: all of ${p.id} was refunded`); return; }
      // (it changed while it was looked at: again, as it is now)
    }
    throw new Error(`subscription ${p.subscriptionId} keeps changing; it is ended in the next round`);
  }

  /** what a refund of this payment does to its plan, for the operator who makes it (admin/refund.ts); null: it can't be refunded */
  async refundMeans(orderId: string, amountHalalas?: number): Promise<string | null> {
    const p = await this.ctx.repo.payments.get(orderId);
    if (!p || p.status !== 'approved' || p.meta.refund) return null;
    if (p.purpose === 'voice_hour') return 'It paid for extra voice time. No plan changes.';
    if (p.purpose === 'photo_pack') return 'It paid for extra photos. No plan changes.';
    const sub = p.subscriptionId ? await this.ctx.repo.subscriptions.get(p.subscriptionId) : undefined;
    if (!sub || p.meta.leaving) return 'No plan was started with it. No plan changes.';
    if (!goesOn(sub)) return sub.free ? 'The plan is a free one now. It stays as it is.' : 'Its plan has ended already.';
    if (refundAmount(p, amountHalalas) < p.amount) return 'Only part of the payment goes back, so the plan stays as it is.';
    if (p.purpose === 'upgrade') return 'It paid for a plan change. The plan stays as it is now, with that change.';
    if (!(await this.standsOn(sub, p))) return 'A newer payment pays for the plan now, so the plan stays as it is.';
    const more = (await this.ctx.repo.payments.find({ subscriptionId: sub.id, purpose: 'upgrade', status: 'approved', createdAt: { gte: p.createdAt } }, { orderBy: ['createdAt', 'asc'] })).filter((x) => !x.meta.refund && !x.meta.settled?.lost);
    // (docs/legal/refunds.md 2; the owner, 2026-12-25: an upgrade or a seat paid in those days goes back too)
    const early = p.purpose === 'checkout' && this.ctx.clock() - p.createdAt <= FULL_REFUND_MS;
    return [
      `All of what the plan’s current period was paid with goes back. Once the refund is known to be made, the ${PLANS[sub.plan].name} plan ends: nothing more is charged, its saved card is forgotten, its cloud computer stops, and its files are kept for ${this.ctx.config.KEEP_DAYS_AFTER_END} days.`,
      ...more.map((x) => `Not refunded with it: order ${x.id}, ${x.amount} halalas for a plan change since.${early ? ` If this was their first plan, it goes back too: pnpm --filter @labib/server refund ${x.id}` : ''}`),
    ].join('\n');
  }

  /** a refunded payment's plan, if that ended it: until when its files are kept (null: there are none) */
  async endedBy(orderId: string): Promise<{ keptUntil: number | null } | null> {
    const p = await this.ctx.repo.payments.get(orderId);
    if (!p?.meta.ended) return null;
    return { keptUntil: p.ownerKind && p.ownerId ? (await computerOf(this.ctx, { kind: p.ownerKind, id: p.ownerId }))?.exportUntil ?? null : null };
  }

  /**
   * Each round, the refunds that aren't finished: one that was never sent is sent; one whose answer never came, or that was
   * refused, is looked for in the gateway's list and never asked for again from here, since it may have been made. What
   * stays is told to the operators until they settle it.
   */
  private async settleRefunds(): Promise<void> {
    const stuck: { key: string; text: string }[] = [];
    for (const p of await this.ctx.repo.payments.find({ refundDue: { ne: null } }, { orderBy: ['createdAt', 'asc'] })) {
      const now = this.ctx.clock();
      const { refund, refunding: asked, leaving } = p.meta;
      const cmd = `pnpm --filter @labib/server refund ${p.id}`;
      const what = `order ${p.id} (${asked?.amountHalalas ?? p.amount} halalas)`;
      try {
        // (one at work on it this very moment isn't raced)
        if (refund) { if (now - refund.at >= MINUTE) await this.refundTold(p); continue; }
        if (!asked) {
          if (!leaving) await this.ctx.repo.changePayment(p.id, (x) => (x.meta.refunding || x.meta.refund ? null : { refundDue: null }));
          else if (now - p.refundDue! >= MINUTE) await this.sendRefund(p, p.amount);
          continue;
        }
        if (now - asked.at >= ASK_AFTER_MS && now - (asked.askedAt ?? 0) >= ASK_AGAIN_MS) {
          const mine = await this.ctx.repo.changePayment(p.id, (x) => (x.meta.refunding?.at === asked.at && x.meta.refunding.askedAt === asked.askedAt ? { meta: { ...x.meta, refunding: { ...x.meta.refunding, askedAt: now } } } : null));
          if (mine && (await this.listed(p.id))?.refunded) { await this.refundMade(p.id, `listed:${p.providerTxnId}`, asked.amountHalalas); continue; }
        }
      } catch (e) { this.ctx.log(`the refund of ${p.id} isn’t made yet: ${errMessage(e)}`); }
      const after = (await this.ctx.repo.payments.get(p.id))!.meta;
      if (after.refund) continue;
      if (after.refunding?.refused) stuck.push({ key: p.id, text: `${what}: the payment service refused the refund. Do it by hand there, then run: ${cmd} done. Or try again from here: ${cmd}` });
      else if (after.refunding) { if (now - after.refunding.at >= REFUND_TELL_MS) stuck.push({ key: p.id, text: `${what}: it was asked for and nobody knows whether it was made. If the money went back: ${cmd} done. If it did not: ${cmd} again` }); }
      else if (leaving && now - p.refundDue! >= REFUND_TELL_MS) stuck.push({ key: p.id, text: `${what}: the payment service can’t be reached. It is tried again by itself` });
    }
    await this.ctx.alerts.state('billing.refund', 'A refund isn’t finished', stuck);
  }

  /* ------------------------------------------------------------------ renewals */

  /** Every period's end: apply a scheduled change, charge the card, move the period on; a card that fails is past due, then on hold; an ended plan stops. */
  async runRenewals(): Promise<void> {
    const failed: { key: string; text: string }[] = [];
    // (what this can't look at stays open, and an open charge keeps its subscription from being charged)
    try { await this.settleOpen(); } catch (e) { this.ctx.log(`looking at the open charges failed: ${errMessage(e)}`); failed.push({ key: 'open', text: `the open charges: ${errMessage(e)}` }); }
    const now = this.ctx.clock();
    const due = await this.ctx.repo.subscriptions.find({ status: { in: ['active', 'past_due'] }, periodEnd: { lte: now } });
    for (const sub of due) {
      try { await this.renewOne(sub); } catch (e) { this.ctx.log(`renewal of ${sub.id} failed: ${errMessage(e)}`); failed.push({ key: sub.id, text: `subscription ${sub.id}: ${errMessage(e)}` }); }
    }
    try { await this.settleRefunds(); } catch (e) { this.ctx.log(`looking at the refunds failed: ${errMessage(e)}`); }
    try { await this.stopLeft(); } catch (e) { this.ctx.log(`looking for computers without a plan failed: ${errMessage(e)}`); }
    // an error, not a card that was declined (that is the customer's to put right, and their app says so)
    await this.ctx.alerts.state('billing.renewals', 'Renewals end in an error', failed);
    try { await this.lookAtPages(); } catch (e) { this.ctx.log(`looking at the payment pages failed: ${errMessage(e)}`); }
  }

  /**
   * A plan that ended or went on hold whose computer isn't stopped, and has no stop waiting: the server stopped between the
   * two, or the stop was given up. It is asked for again. Not for a team its owner deleted (its archive says how long it is
   * kept) nor an account being deleted, whose own steps do this.
   */
  private async stopLeft(): Promise<void> {
    const { repo } = this.ctx;
    const over = await repo.subscriptions.find({ status: { in: ['expired', 'on_hold'] } });
    if (!over.length) return;
    const left = new Map((await repo.computers.find({ state: { in: ['provisioning', 'running', 'asleep', 'waking', 'stopped', 'suspended', 'failed', 'on-hold'] } })).map((c) => [`${c.ownerKind}:${c.ownerId}`, c]));
    for (const { id, ownerKind, ownerId } of over) {
      const c = left.get(`${ownerKind}:${ownerId}`);
      // (as it is now: it may have been bought again since)
      const sub = c && (await repo.subscriptions.get(id));
      if (!c || !sub || !['expired', 'on_hold'].includes(sub.status)) continue;
      const to = sub.status === 'expired' ? 'export-only' : 'on-hold';
      if (c.state === to || (await repo.jobs.one({ key: `stop:${c.id}:${to}`, status: { in: ['queued', 'running'] } }))) continue;
      if (ownerKind === 'team' && ((await repo.teamSpaces.get(ownerId))?.archivedAt || (await repo.teams.get(ownerId))?.deletedAt !== null)) continue;
      const person = ownerKind === 'account' ? ownerId : await teamOwnerId(this.ctx, ownerId);
      if (!person || (await repo.accounts.get(person))?.deletedAt !== null) continue;
      this.ctx.log(`subscription ${id} is ${sub.status} and computer ${c.id} isn’t stopped: stopping it`);
      if (to === 'export-only') await this.ended(sub, { kind: ownerKind, id: ownerId });
      else await this.computers.stopFor({ kind: ownerKind, id: ownerId }, to);
    }
  }

  private async renewOne(sub: SubscriptionRow): Promise<void> {
    const now = this.ctx.clock();
    const o: Owner = { kind: sub.ownerKind, id: sub.ownerId };
    // a charge whose result isn't known: nothing is charged, held or ended before it is. Cancelled, it isn't waited for longer than a day
    const open = sub.free ? undefined : (await this.ctx.repo.payments.find({ subscriptionId: sub.id, status: 'pending', purpose: { in: ['renewal', 'upgrade'] } }, { orderBy: ['createdAt', 'asc'], limit: 1 }))[0];
    if (open && !(sub.cancelAtPeriodEnd && now - open.createdAt >= OPEN_LIMIT_MS)) return;
    if (sub.status === 'active' && sub.cancelAtPeriodEnd) { await this.end(sub, o); return; }
    // a free plan: its next month starts, with nothing charged and nobody asked for a card
    if (sub.free) {
      const len = periodLengthMs(sub.interval);
      const start = sub.periodEnd + Math.floor((now - sub.periodEnd) / len) * len;
      await this.ctx.repo.subscriptions.update(sub.id, { periodStart: start, periodEnd: start + len, updatedAt: now });
      return;
    }
    // cancelled with a payment owed: the card isn't tried again, and it ends on the day it would have been put on hold
    if (sub.status === 'past_due' && sub.cancelAtPeriodEnd) { if (now >= (sub.pastDueEndsAt ?? 0)) await this.end(sub, o); return; }
    if (sub.status === 'past_due' && sub.pastDueEndsAt && now >= sub.pastDueEndsAt) { await this.hold(sub, o); return; }
    // the last try was recently: not again yet
    const last = (await this.ctx.repo.payments.find({ subscriptionId: sub.id, purpose: 'renewal' }, { orderBy: ['createdAt', 'desc'], limit: 1 }))[0];
    if (last && now - last.createdAt < RENEWAL_RETRY_MS) return;
    const next = await nextCharge(this.ctx, sub);
    const { offer, amount } = next;
    const payer = await this.payerOf(sub);
    if (!sub.recurringToken || !payer) {
      // no card to charge
      const r = await this.ctx.repo.changeBilling(sub.id, null, ({ sub: s }) => { const owes = s?.periodEnd === sub.periodEnd ? this.owed(s, now) : null; return owes && { sub: owes }; });
      if (r.changed) await this.news.renewalFailed(sub);
      return;
    }
    const said = await this.charge(sub, amount, 'renewal', payer, `Labib ${PLANS[next.plan].name} renewal`, {
      ...(offer ? { offer: { priceHalalas: offer.priceHalalas } } : {}),
      renews: {
        period: sub.periodEnd, plan: next.plan, interval: next.interval, ...(next.seats !== undefined ? { seats: next.seats } : {}),
        ...(offer ? { monthsLeft: offer.monthsLeft === null ? null : offer.monthsLeft - 1 } : {}), ...(next.plan !== sub.plan ? { moved: true } : {}),
      },
    });
    if (said === 'unreached') throw new Error('the payment service could not be reached; nothing was charged');
  }

  /** who a plan is charged for when nobody is known to have put its card there: the team's first admin, or the account */
  private async payerOf(sub: SubscriptionRow): Promise<string | null> {
    if (sub.ownerKind === 'account') return sub.ownerId;
    const admin = (await this.ctx.repo.teamMembers.find({ teamId: sub.ownerId, role: 'admin' }, { orderBy: ['since', 'asc'], limit: 1 }))[0];
    return admin?.accountId ?? null;
  }

  /** its plan stops, unless it isn't as it was read any more (paid this very moment, by another worker). `refunded`: the payment whose refund ends it, which says so */
  private async stop(sub: SubscriptionRow, patch: Partial<SubscriptionRow>, refunded: string | null = null): Promise<boolean> {
    const read = JSON.stringify(sub);
    return (await this.ctx.repo.changeBilling(sub.id, refunded, ({ sub: s, pay }) => (JSON.stringify(s) !== read ? null : { sub: patch, ...(pay ? { pay: { meta: { ...pay.meta, ended: patch.endedAt! } } } : {}) }))).changed;
  }

  private async end(sub: SubscriptionRow, o: Owner, refunded?: string): Promise<boolean> {
    const now = this.ctx.clock();
    if (!(await this.stop(sub, { status: 'expired', endedAt: now, scheduledChange: null, updatedAt: now, ...(refunded ? { recurringToken: null } : {}) }, refunded))) return false;
    await this.ended(sub, o);
    return true;
  }
  /** what follows a plan's end: its price is over, its computer stops and is kept for its days */
  private async ended(sub: SubscriptionRow, o: Owner): Promise<void> {
    await clearOffer(this.ctx, sub.id);
    await this.computers.stopFor(o, 'export-only');
  }

  private async hold(sub: SubscriptionRow, o: Owner): Promise<void> {
    if (!(await this.stop(sub, { status: 'on_hold', updatedAt: this.ctx.clock() }))) return;
    await this.computers.stopFor(o, 'on-hold');
  }
}

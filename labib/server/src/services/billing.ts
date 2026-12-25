import {
  CLOUD_TEAM_MEMBERS, isWorkPlan,
  type CloudCatalog, type CloudCheckoutRequest, type CloudCheckoutResponse, type CloudInterval, type CloudPlanChangePreview, type CloudPlanChangeRequest, type CloudPlanChangeResponse,
  type CloudPlanId, type CloudPortalResponse, type CloudShape,
} from '@appubot/protocol';
import { WebhookSignatureError, type PaymentEvent } from '../adapters/payment/types';
import type { Ctx } from '../context';
import { UniqueViolation } from '../db/table';
import type { AccountRow, ComputerRow, PaymentRow, SubscriptionRow } from '../db/tables';
import { E } from '../errors';
import { PLANS, catalog, changeKind, offerAt, offerFits, periodAmount, periodLengthMs, planHasTrial, planIsWork, planPrice, priceOf } from '../plans';
import { DAY, errMessage, newId, signPayload } from '../util';
import type { ComputerService } from './computers';
import { giveBack, isLeaving, mayCharge, refuseLeaving } from './leaving';
import { clearOffer, dueAmount, grantOffer, nextCharge, offerOf, RENEWAL_RETRY_MS, spendOfferMonth } from './offer';
import { PlanNews } from './planNews';
import { computerOf, subOf, subscriptionView, type Owner } from './views';
import { creditVoiceHour } from './voice';
import { activateSpace } from './workspaces';

const PORTAL_TTL_MS = DAY;
/** what the person's own buttons answer on a free plan: there is nothing to pay, stop paying or move between */
const FREE_PLAN = 'Your plan is free, so there’s nothing to pay or cancel. Write to support to change it.';

type Plan = { plan: CloudPlanId; interval: CloudInterval; seats?: number };
/** what a team workspace adds to a Work plan's order (labib/packages/workspaces) */
export interface WorkExtra { mark?: { colour: number; pattern: number }; teamId?: string }
/** `web`: bought in the web version, so the payment page sends the person back to /app */
export interface CheckoutExtra extends WorkExtra { web?: boolean }
/** the team a Work plan's order makes (from the order, so a retried activation finds it) or brings back */
export const teamIdOf = (pay: PaymentRow): string => pay.meta.teamId ?? `team_${pay.id.replace(/^ord_/, '')}`;

export class BillingService {
  constructor(private ctx: Ctx, private computers: ComputerService, /** the emails about all this: asking for one never throws */ private news = new PlanNews(ctx)) {}

  catalog(version: number): CloudCatalog {
    const now = this.ctx.clock();
    return catalog(now, { version, trialDays: this.ctx.config.TRIAL_DAYS, trialPriceHalalas: this.ctx.config.TRIAL_PRICE_HALALAS, offer: offerAt(this.ctx.config.starterOffer, now) });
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
    if (!this.ctx.config.SIGNUPS_OPEN) throw E.signupsClosed();
    if (!account.emailVerified) throw E.emailUnverified();
    await refuseLeaving(this.ctx, account.id);
    const work = isWorkPlan(req.plan);
    if (!work && (extra.mark || extra.teamId)) throw E.invalid('A team workspace is on a Work plan.');
    if (work) {
      const max = PLANS[req.plan].maxMembers ?? CLOUD_TEAM_MEMBERS.max;
      if (!req.members || req.members < CLOUD_TEAM_MEMBERS.min) throw E.invalid(`A team has at least ${CLOUD_TEAM_MEMBERS.min} members.`);
      if (req.members > max) throw E.planLimit(`${PLANS[req.plan].name} takes up to ${max} members; pick a bigger plan.`);
    } else {
      const sub = await subOf(this.ctx, { kind: 'account', id: account.id });
      if (sub && sub.status === 'active') throw E.conflict('You already have a Labib Cloud plan. Change it from your account page.');
    }
    // a first plan starts with the trial (when one is on, and only on a plan that has one: Starter): a small charge puts the
    // card on file, the plan's price comes when it ends. Every other plan is charged its price here, whatever the app showed
    const hadPlan = !!(await subOf(this.ctx, { kind: 'account', id: account.id })) || (await this.ctx.repo.teamMembers.count({ accountId: account.id })) > 0;
    const trial = this.ctx.config.TRIAL_DAYS > 0 && !hadPlan && planHasTrial(req.plan);
    const now = this.ctx.clock();
    // the pre-launch offer, when it is on and the order is for its plan: decided here from the server's settings, and kept on
    // the order, so what was promised at checkout holds even if the offer is switched off before the payment lands
    const offer = offerFits(req.plan, req.interval) ? offerAt(this.ctx.config.starterOffer, now) : null;
    const amount = trial ? this.ctx.config.TRIAL_PRICE_HALALAS : offer ? offer.priceHalalas : periodAmount(req.plan, req.interval, work ? req.members : undefined);
    const order: PaymentRow = {
      id: newId('ord'), subscriptionId: null, ownerKind: null, ownerId: null, accountId: account.id, purpose: 'checkout', amount, currency: 'SAR', status: 'pending', providerTxnId: null,
      meta: { plan: req.plan, interval: req.interval, ...(work ? { members: req.members, teamName: req.teamName } : {}), region: req.region ?? 'sa', trial, ...(offer ? { offer: { priceHalalas: offer.priceHalalas, months: offer.months } } : {}), ...(extra.mark ? { mark: extra.mark } : {}), ...(extra.teamId ? { teamId: extra.teamId } : {}), ...(extra.web ? { web: true } : {}) }, createdAt: now, updatedAt: now,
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
      if (e instanceof UniqueViolation) return { status: 'duplicate' };
      throw e;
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
    if (!pay) { this.ctx.log(`payment webhook for an unknown order ${ev.orderId}`); return 'ignored'; }
    if (pay.status !== 'pending') return 'ignored';
    if (ev.status === 'pending') return 'ignored';
    const now = this.ctx.clock();
    if (ev.status === 'declined') {
      await this.ctx.repo.payments.update(pay.id, { status: 'declined', providerTxnId: ev.transactionId, updatedAt: now });
      return 'ok';
    }
    if (ev.amountHalalas !== pay.amount) {
      this.ctx.log(`payment ${pay.id}: the gateway says ${ev.amountHalalas} halalas, the order was ${pay.amount}; not applied`);
      return 'ignored';
    }
    // its buyer asked for their account to be deleted meanwhile: nothing starts, the money goes back
    if ((pay.purpose === 'checkout' || pay.purpose === 'voice_hour') && (await isLeaving(this.ctx, pay.accountId))) { await giveBack(this.ctx, pay, ev, (id) => this.refund(id)); return 'ok'; }
    // activation first, the order is marked paid last: a failure halfway leaves it pending, and the gateway's retry redoes the
    // (repeatable) steps instead of finding an approved order and skipping the work the customer paid for
    if (pay.purpose === 'checkout') await this.activate(pay, ev);
    // an hour of spoken replies: written down first (once per order), the order marked paid after
    else if (pay.purpose === 'voice_hour') { await creditVoiceHour(this.ctx, pay); await this.ctx.repo.payments.update(pay.id, { status: 'approved', providerTxnId: ev.transactionId, updatedAt: now }); }
    else await this.ctx.repo.payments.update(pay.id, { status: 'approved', providerTxnId: ev.transactionId, updatedAt: now });
    return 'ok';
  }

  /** a first (or a returning) payment landed: the subscription is live, the computer is on its way */
  private async activate(pay: PaymentRow, ev: PaymentEvent): Promise<void> {
    const account = await this.ctx.repo.accounts.get(pay.accountId);
    if (!account) return;
    const m = pay.meta;
    const now = this.ctx.clock();
    const work = isWorkPlan(m.plan!);
    let owner: Owner;
    let hostName = 'Labib Cloud';
    if (work) {
      // the team's id comes from the order, so a retried activation finds the team it made (a restored team: its own)
      const teamId = teamIdOf(pay);
      const team = (await this.ctx.repo.teams.get(teamId)) ?? await this.ctx.repo.teams.insert({ id: teamId, name: (m.teamName?.trim() || 'My team').slice(0, 60), logins: 'own', createdAt: now, deletedAt: null });
      if (!(await this.ctx.repo.teamMembers.get(`${team.id}:${account.id}`))) await this.ctx.repo.teamMembers.insert({ id: `${team.id}:${account.id}`, teamId: team.id, accountId: account.id, role: 'admin', since: now });
      // a team workspace: its mark; a team bought again from its archive: the archive and its purge are called off
      if (m.mark || m.teamId) await activateSpace(this.ctx, team.id, m.mark);
      owner = { kind: 'team', id: team.id };
      hostName = team.name;
    } else owner = { kind: 'account', id: account.id };
    const trialEnd = m.trial ? now + this.ctx.config.TRIAL_DAYS * DAY : null;
    const fields = {
      plan: m.plan!, interval: m.interval!, status: 'active' as const, periodStart: now, periodEnd: trialEnd ?? now + periodLengthMs(m.interval!), seats: work ? m.members ?? null : null,
      cancelAtPeriodEnd: false, scheduledChange: null, trialEndsAt: trialEnd, pastDueEndsAt: null, recurringToken: ev.recurringToken ?? null, region: m.region ?? 'sa' as const, endedAt: null, updatedAt: now, free: null,
    };
    const had = await subOf(this.ctx, owner);
    const sub = had
      ? (await this.ctx.repo.subscriptions.update(had.id, fields))!
      : await this.ctx.repo.subscriptions.insert({ id: newId('sub'), ownerKind: owner.kind, ownerId: owner.id, createdAt: now, ...fields });
    // joined under the offer: its price for the months promised (this payment was the first of them, unless it only started a trial)
    if (m.offer && offerFits(sub.plan, sub.interval)) await grantOffer(this.ctx, sub.id, m.offer.priceHalalas, m.offer.months ? m.offer.months - (m.trial ? 0 : 1) : null);
    else await clearOffer(this.ctx, sub.id);
    await this.computers.ensure(owner, sub, hostName);
    // before the order is marked paid, so a crash between the two can't lose the email (which waits for the mark)
    if (pay.amount > 0) await this.news.started(pay.id);
    await this.ctx.repo.payments.update(pay.id, { status: 'approved', providerTxnId: ev.transactionId, subscriptionId: sub.id, ownerKind: owner.kind, ownerId: owner.id, updatedAt: this.ctx.clock() });
    await this.fitComputer(owner, sub, pay.id);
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

  /** the subscription ends at the period's end (or no longer does) */
  async setCancelAtPeriodEnd(o: Owner, cancel: boolean): Promise<SubscriptionRow> {
    const sub = await subOf(this.ctx, o);
    if (!sub || sub.status === 'expired' || sub.status === 'cancelled') throw E.noSubscription('Nothing to manage yet.');
    if (sub.free) throw E.conflict(FREE_PLAN);
    if (!cancel && o.kind === 'account') await refuseLeaving(this.ctx, o.id);
    const after = (await this.ctx.repo.subscriptions.update(sub.id, { cancelAtPeriodEnd: cancel, updatedAt: this.ctx.clock() }))!;
    if (cancel && !sub.cancelAtPeriodEnd) await this.news.cancelled(after);
    return after;
  }

  /* --------------------------------------------------------------- plan change */

  private async liveSub(o: Owner): Promise<SubscriptionRow> {
    const sub = await subOf(this.ctx, o);
    if (!sub || ['expired', 'cancelled', 'failed', 'pending'].includes(sub.status)) throw E.noSubscription('There’s no Labib Cloud plan to change on this account.');
    if (sub.status === 'on_hold') throw E.onHold('Settle the last payment first (Manage billing), then change the plan.');
    if (sub.status === 'past_due') throw E.conflict('Settle the last payment first (Manage billing), then change the plan.');
    if (sub.free) throw E.conflict(FREE_PLAN);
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
    if (kind === 'same') throw E.conflict(team ? 'That’s the plan and seats you have.' : 'You’re on that plan already.');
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
      .filter((p) => p.status === 'approved' && (p.purpose === 'checkout' || p.purpose === 'renewal') && p.createdAt >= sub.periodStart - 60_000)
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
      let paid: string | undefined;
      if (due > 0) {
        if (!sub.recurringToken) throw E.conflict('There’s no card on file to charge. Use Manage billing to pay with a new card.');
        const r = await this.charge(sub, due, 'upgrade', account.id, `Labib plan change to ${PLANS[to.plan].name}`, { change: { plan: to.plan, interval: to.interval, ...(to.seats ? { seats: to.seats } : {}) } });
        if (r.status !== 'approved') throw E.conflict('Your card was declined, so the plan was not changed. Use Manage billing to update it.');
        paid = r.orderId;
      }
      next = (await this.ctx.repo.subscriptions.update(sub.id, {
        plan: to.plan, interval: to.interval, seats: to.seats ?? null, scheduledChange: null, updatedAt: now,
        ...(newCycle ? { periodStart: now, periodEnd: now + periodLengthMs(to.interval), trialEndsAt: null } : {}),
      }))!;
      // off Starter monthly: the offer's price ends with it
      if (to.plan !== sub.plan || to.interval !== sub.interval) await clearOffer(this.ctx, sub.id);
      const c = await computerOf(this.ctx, o);
      if (c && c.state !== 'deleted' && (preview.shape.cpu !== c.shape.cpu || preview.shape.memory !== c.shape.memory || preview.shape.disk !== c.shape.disk)) await this.computers.resize(o, preview.shape, paid);
    }
    return { ...preview, subscription: subscriptionView(next, await offerOf(this.ctx, next)) };
  }

  async cancelPlanChange(o: Owner): Promise<void> {
    const sub = await subOf(this.ctx, o);
    if (!sub?.scheduledChange) throw E.conflict('No plan change is waiting.');
    await this.ctx.repo.subscriptions.update(sub.id, { scheduledChange: null, updatedAt: this.ctx.clock() });
  }

  /** seats go down (or up) at the next billing date: what a removed member's `dropSeat` asks for */
  async scheduleSeats(sub: SubscriptionRow, seats: number): Promise<void> {
    const sc = sub.scheduledChange;
    await this.ctx.repo.subscriptions.update(sub.id, { scheduledChange: { plan: sc?.plan ?? sub.plan, interval: sc?.interval ?? sub.interval, at: sub.periodEnd, seats }, updatedAt: this.ctx.clock() });
  }

  /* ------------------------------------------------------------------ charging */

  /** charge the saved card now; the order is recorded either way */
  async charge(sub: SubscriptionRow, amount: number, purpose: 'renewal' | 'upgrade', accountId: string, description: string, meta: PaymentRow['meta'] = {}): Promise<{ status: 'approved' | 'declined'; orderId: string }> {
    const now = this.ctx.clock();
    const order = await this.ctx.repo.payments.insert({
      id: newId('ord'), subscriptionId: sub.id, ownerKind: sub.ownerKind, ownerId: sub.ownerId, accountId, purpose, amount, currency: 'SAR', status: 'pending', providerTxnId: null, meta, createdAt: now, updatedAt: now,
    });
    // the card of someone who is leaving is never charged: the last look, right before the gateway is asked
    if (!(await mayCharge(this.ctx, sub, accountId))) {
      await this.ctx.repo.payments.update(order.id, { status: 'declined', updatedAt: this.ctx.clock() });
      this.ctx.log(`${order.id} was not charged: the card is of an account that is being deleted`);
      return { status: 'declined', orderId: order.id };
    }
    let result;
    try { result = await this.ctx.payments.chargeRecurring({ orderId: order.id, recurringToken: sub.recurringToken!, amountHalalas: amount, currency: 'SAR', description }); } catch (e) {
      this.ctx.log(`charging ${order.id} failed: ${errMessage(e)}`);
      await this.ctx.repo.payments.update(order.id, { status: 'declined', updatedAt: this.ctx.clock() });
      return { status: 'declined', orderId: order.id };
    }
    // the webhook for this charge may have settled it first
    const cur = await this.ctx.repo.payments.get(order.id);
    if (cur?.status === 'pending') await this.ctx.repo.payments.update(order.id, { status: result.status, providerTxnId: result.transactionId ?? null, updatedAt: this.ctx.clock() });
    return { status: result.status, orderId: order.id };
  }

  /**
   * Refund an approved payment (all of it by default): the operator's tool (`pnpm --filter @labib/server refund`). The
   * gateway allows one refund per transaction, so the refund is kept on the payment and a second one is refused.
   */
  async refund(orderId: string, amountHalalas?: number): Promise<{ refundId: string; amountHalalas: number }> {
    const p = await this.ctx.repo.payments.get(orderId);
    if (!p || p.status !== 'approved' || !p.providerTxnId) throw E.conflict('That payment can’t be refunded.');
    if (p.meta.refund) throw E.conflict('That payment was refunded already.');
    const amount = amountHalalas ?? p.amount;
    if (!Number.isInteger(amount) || amount <= 0 || amount > p.amount) throw E.invalid(`The refund must be between 1 and ${p.amount} halalas.`);
    const r = await this.ctx.payments.refund({ transactionId: p.providerTxnId, amountHalalas: amount });
    await this.ctx.repo.payments.update(p.id, { meta: { ...p.meta, refund: { id: r.refundId, amountHalalas: amount, at: this.ctx.clock() } }, updatedAt: this.ctx.clock() });
    this.ctx.log(`refund ${r.refundId}: ${amount} halalas of ${p.id}`);
    await this.news.refunded(p.id);
    return { refundId: r.refundId, amountHalalas: amount };
  }

  /* ------------------------------------------------------------------ renewals */

  /** Every period's end: apply a scheduled change, charge the card, move the period on; a card that fails is past due, then on hold; an ended plan stops. */
  async runRenewals(): Promise<void> {
    const now = this.ctx.clock();
    const due = await this.ctx.repo.subscriptions.find({ status: { in: ['active', 'past_due'] }, periodEnd: { lte: now } });
    const failed: { key: string; text: string }[] = [];
    for (const sub of due) {
      try { await this.renewOne(sub); } catch (e) { this.ctx.log(`renewal of ${sub.id} failed: ${errMessage(e)}`); failed.push({ key: sub.id, text: `subscription ${sub.id}: ${errMessage(e)}` }); }
    }
    // an error, not a card that was declined (that is the customer's to put right, and their app says so)
    await this.ctx.alerts.state('billing.renewals', 'Renewals end in an error', failed);
  }

  private async renewOne(sub: SubscriptionRow): Promise<void> {
    const now = this.ctx.clock();
    const o: Owner = { kind: sub.ownerKind, id: sub.ownerId };
    if (sub.status === 'active' && sub.cancelAtPeriodEnd) { await this.end(sub, o); return; }
    // a free plan: its next month starts, with nothing charged and nobody asked for a card
    if (sub.free) {
      const len = periodLengthMs(sub.interval);
      const start = sub.periodEnd + Math.floor((now - sub.periodEnd) / len) * len;
      await this.ctx.repo.subscriptions.update(sub.id, { periodStart: start, periodEnd: start + len, updatedAt: now });
      return;
    }
    if (sub.status === 'past_due' && sub.pastDueEndsAt && now >= sub.pastDueEndsAt) { await this.hold(sub, o); return; }
    // the last try was recently: not again yet
    const last = (await this.ctx.repo.payments.find({ subscriptionId: sub.id, purpose: 'renewal' }, { orderBy: ['createdAt', 'desc'], limit: 1 }))[0];
    if (last && now - last.createdAt < RENEWAL_RETRY_MS) return;
    const next = await nextCharge(this.ctx, sub);
    const { stays, offer, amount } = next;
    const payer = await this.payerOf(sub);
    const r = sub.recurringToken && payer ? await this.charge(sub, amount, 'renewal', payer, `Labib ${PLANS[next.plan].name} renewal`, offer ? { offer: { priceHalalas: offer.priceHalalas } } : {}) : null;
    if (r?.status !== 'approved') {
      await this.ctx.repo.subscriptions.update(sub.id, { status: 'past_due', pastDueEndsAt: sub.pastDueEndsAt ?? now + this.ctx.config.GRACE_DAYS * DAY, updatedAt: now });
      await this.news.renewalFailed(sub);
      return;
    }
    const start = now - sub.periodEnd < 2 * DAY ? sub.periodEnd : now;
    const changedShape = next.plan !== sub.plan;
    await this.ctx.repo.subscriptions.update(sub.id, {
      plan: next.plan, interval: next.interval, seats: next.seats ?? null, scheduledChange: null, status: 'active', pastDueEndsAt: null, trialEndsAt: null,
      periodStart: start, periodEnd: start + periodLengthMs(next.interval), updatedAt: now,
    });
    if (offer) await spendOfferMonth(this.ctx, offer);
    else if (!stays) await clearOffer(this.ctx, sub.id);
    if (changedShape) await this.computers.resize(o, PLANS[next.plan].shape, r.orderId);
  }

  /** whose card pays: the team's first admin, or the account */
  private async payerOf(sub: SubscriptionRow): Promise<string | null> {
    if (sub.ownerKind === 'account') return sub.ownerId;
    const admin = (await this.ctx.repo.teamMembers.find({ teamId: sub.ownerId, role: 'admin' }, { orderBy: ['since', 'asc'], limit: 1 }))[0];
    return admin?.accountId ?? null;
  }

  private async end(sub: SubscriptionRow, o: Owner): Promise<void> {
    const now = this.ctx.clock();
    await this.ctx.repo.subscriptions.update(sub.id, { status: 'expired', endedAt: now, scheduledChange: null, updatedAt: now });
    await clearOffer(this.ctx, sub.id);
    await this.computers.stopFor(o, 'export-only');
  }

  private async hold(sub: SubscriptionRow, o: Owner): Promise<void> {
    await this.ctx.repo.subscriptions.update(sub.id, { status: 'on_hold', updatedAt: this.ctx.clock() });
    await this.computers.stopFor(o, 'on-hold');
  }
}

import type { Ctx } from '../context';
import type { PaymentRow } from '../db/tables';
import { mailDate } from '../adapters/messaging/template';
import { can, PanelRefusal, type Operator, type PanelService } from '../panel/service';
import type { AccountEmailService } from '../services/accountEmail';
import type { BillingService } from '../services/billing';
import type { TeamService } from '../services/teams';
import { DAY, errMessage } from '../util';
import type { OpsService } from './service';

/**
 * What an owner of the panel does for one customer that touches money or who holds an account: a refund, days added to a
 * plan, a new email, a team's new admin. Each needs a reason, the thing's own name typed, and a fresh code from the
 * authenticator, and each is written in the panel's log.
 */
export interface Sure { reason: string; confirm: string; code: string; ip: string }
const why = (typed: string): string => {
  const reason = typed.trim();
  if (reason.length < 3 || reason.length > 500) throw new PanelRefusal('reasonNeeded');
  return reason;
};
/** paid for, not delivered, and nobody has done it by hand or given the money back */
export const undelivered = (p: PaymentRow): boolean => p.status === 'approved' && !!p.meta.notApplied && !p.meta.notApplied.handled && !p.meta.refund;
/** a card tried this often without success in a day pays nothing more that day (`BillingService.newOrder`); half of it is shown to the operators */
export const DECLINES_A_DAY = 6;

/** how often this account's cards were refused since `since`: only refusals the payment service made, never one of ours */
export async function declines(ctx: Ctx, accountId: string, since: number): Promise<number> {
  const rows = await ctx.repo.payments.find({ accountId, status: 'declined', updatedAt: { gt: since } });
  return rows.filter((p) => p.providerTxnId && p.purpose !== 'renewal').length;
}

export class OpsActs {
  constructor(private ctx: Ctx, private panel: PanelService, private billing: BillingService, private teams: TeamService, private emails: AccountEmailService, private ops: OpsService) {}

  /** the reason and the typed name first, the code last: a slip in the form doesn't use the code up */
  private async sure(op: Operator, o: Sure, name: string): Promise<string> {
    const reason = why(o.reason);
    if (o.confirm.trim().toLowerCase() !== name.trim().toLowerCase()) throw new PanelRefusal('confirmMismatch');
    await this.panel.takeCode(op, o.code, o.ip);
    return reason;
  }

  /* ------------------------------------------------------------ refunds */

  private async paid(id: string): Promise<PaymentRow> {
    const p = await this.ctx.repo.payments.get(id);
    if (!p) throw new PanelRefusal('noPayment', 404);
    return p;
  }
  /** what a refund would do, before it is asked for: `all` ends the plan, `part` leaves it; `none`: it can't be refunded. `refunded`: what went back already, the one time it can */
  async refundMeans(op: Operator, id: string, halalas?: number): Promise<{ can: 'all' | 'part' | 'none' | 'asked'; most: number; means: string | null; plan: string | null; refunded: { halalas: number; at: number } | null }> {
    if (!can(op.role, 'money')) throw new PanelRefusal('readOnly', 403);
    const p = await this.paid(id);
    const plan = p.meta.change?.plan ?? p.meta.plan ?? null;
    const refunded = p.meta.refund ? { halalas: p.meta.refund.amountHalalas, at: p.meta.refund.at } : null;
    if (p.meta.refunding && !p.meta.refund) return { can: 'asked', most: p.meta.refunding.amountHalalas, means: null, plan, refunded };
    if (p.status !== 'approved' || !p.providerTxnId || p.meta.refund) return { can: 'none', most: 0, means: null, plan, refunded };
    const amount = halalas ?? p.amount;
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > p.amount) throw new PanelRefusal('refundAmount');
    return { can: amount === p.amount ? 'all' : 'part', most: p.amount, means: await this.billing.refundMeans(id, amount), plan, refunded };
  }
  async refund(op: Operator, id: string, o: Sure & { halalas?: number; once?: boolean }): Promise<{ amountHalalas: number; ended: boolean; keptUntil: number | null }> {
    if (!can(op.role, 'refund')) throw new PanelRefusal('readOnly', 403);
    const m = await this.refundMeans(op, id, o.halalas);
    if (m.can === 'none') throw new PanelRefusal('refundNot', 409);
    // the gateway was asked and never said: it is looked up there first, and finished with the server's own command
    if (m.can === 'asked') throw new PanelRefusal('refundAsked', 409);
    // EdfaPay gives back once for each payment: whoever gives back a part says they know the rest stays with us
    if (m.can === 'part' && !o.once) throw new PanelRefusal('refundOnce');
    const reason = await this.sure(op, o, id);
    const halalas = o.halalas ?? m.most;
    // written down before the money moves, so a server that stops in between leaves a trace of who asked
    await this.panel.audit(op.email, 'payment.refund', { targetKind: 'payment', targetId: id, detail: { reason, halalas }, ip: o.ip });
    let r: { refundId: string; amountHalalas: number };
    try { r = await this.billing.refund(id, halalas); } catch (e) {
      this.ctx.log(`panel: the refund of ${id} by ${op.email} failed: ${errMessage(e)}`);
      await this.panel.audit(op.email, 'payment.refund_failed', { targetKind: 'payment', targetId: id, ip: o.ip });
      throw new PanelRefusal('refundFailed', 502);
    }
    const ended = await this.billing.endedBy(id);
    return { amountHalalas: r.amountHalalas, ended: !!ended, keptUntil: ended?.keptUntil ?? null };
  }

  /** what a "paid, not delivered" payment was for, done by hand: it stops being listed as waiting. Nothing is sent to anyone */
  async settle(op: Operator, id: string, o: { reason: string; ip: string }): Promise<void> {
    if (!can(op.role, 'refund')) throw new PanelRefusal('readOnly', 403);
    if (!undelivered(await this.paid(id))) throw new PanelRefusal('nothingToSettle', 409);
    const reason = why(o.reason), now = this.ctx.clock();
    // judged again on the row as it is: of two who press at once one is written, and a refund made meanwhile stands
    const done = await this.ctx.repo.changePayment(id, (x) => (undelivered(x) ? { meta: { ...x.meta, notApplied: { ...x.meta.notApplied!, handled: { at: now, by: op.email } } }, updatedAt: now } : null));
    if (!done) throw new PanelRefusal('nothingToSettle', 409);
    await this.panel.audit(op.email, 'payment.settled', { targetKind: 'payment', targetId: id, detail: { reason }, ip: o.ip });
  }

  /** cards that were refused again and again: a stolen card being tried, or a customer who needs a hand */
  async suspects(op: Operator): Promise<{ accountId: string; email: string | null; declined: number; lastAt: number; blocked: boolean }[]> {
    if (!can(op.role, 'money')) throw new PanelRefusal('readOnly', 403);
    const now = this.ctx.clock(), by = new Map<string, PaymentRow[]>();
    for (const p of await this.ctx.repo.payments.find({ status: 'declined', updatedAt: { gt: now - 7 * DAY } }, { orderBy: ['updatedAt', 'desc'], limit: 5000 })) if (p.providerTxnId && p.purpose !== 'renewal') by.set(p.accountId, [...(by.get(p.accountId) ?? []), p]);
    const out = [...by].filter(([, ps]) => ps.length >= DECLINES_A_DAY / 2);
    const accounts = new Map((out.length ? await this.ctx.repo.accounts.find({ id: { in: out.map(([id]) => id) } }) : []).map((a) => [a.id, a]));
    return out.map(([id, ps]) => ({ accountId: id, email: accounts.get(id)?.email ?? null, declined: ps.length, lastAt: ps[0]!.updatedAt, blocked: ps.filter((p) => p.updatedAt > now - DAY).length >= DECLINES_A_DAY })).sort((a, b) => b.declined - a.declined);
  }

  /* ------------------------------------------------------------ one customer */

  /** days added to a paid plan for nothing: the next charge comes that much later. For something that went wrong on our side */
  async compensate(op: Operator, accountId: string, o: Sure & { days: number }): Promise<{ periodEnd: number }> {
    if (!can(op.role, 'compensate')) throw new PanelRefusal('readOnly', 403);
    const a = await this.ctx.repo.accounts.get(accountId);
    if (!a || a.deletedAt) throw new PanelRefusal('noCustomer', 404);
    if (!Number.isSafeInteger(o.days) || o.days < 1 || o.days > 90) throw new PanelRefusal('badDays');
    const sub = await this.ctx.repo.subscriptions.one({ ownerKind: 'account', ownerId: accountId });
    const now = this.ctx.clock();
    if (!sub || sub.status !== 'active' || sub.free) throw new PanelRefusal('notPaying', 409);
    // a charge names the period it pays for: moving that period's end under one would leave its money with nothing to pay
    const open = async () => sub.periodEnd <= now + 60 * 60_000 || (await this.ctx.repo.payments.find({ subscriptionId: sub.id, status: 'pending' })).length > 0;
    if (await open()) throw new PanelRefusal('chargeOpen', 409);
    const reason = await this.sure(op, o, a.email);
    const more = o.days * DAY;
    const r = await this.ctx.repo.changeBilling(sub.id, null, ({ sub: s, open: charges }) => (s && s.status === 'active' && !s.free && s.periodEnd === sub.periodEnd && !charges.length
      ? { sub: { periodEnd: s.periodEnd + more, ...(s.trialEndsAt && s.trialEndsAt > now ? { trialEndsAt: s.trialEndsAt + more } : {}), ...(s.scheduledChange ? { scheduledChange: { ...s.scheduledChange, at: s.scheduledChange.at + more } } : {}), updatedAt: now } } : null));
    if (!r.changed) throw new PanelRefusal('chargeOpen', 409);
    await this.panel.audit(op.email, 'customer.compensate', { targetKind: 'account', targetId: accountId, detail: { reason, days: o.days }, ip: o.ip });
    return { periodEnd: r.sub!.periodEnd };
  }

  /** a new email for someone who lost theirs: the link that finishes it goes to the new address */
  async changeEmail(op: Operator, accountId: string, o: Sure & { email: string }): Promise<{ sentTo: string }> {
    if (!can(op.role, 'email')) throw new PanelRefusal('readOnly', 403);
    const a = await this.ctx.repo.accounts.get(accountId);
    if (!a || a.deletedAt) throw new PanelRefusal('noCustomer', 404);
    if (!this.ctx.keptMailer.configured) throw new PanelRefusal('noMail', 409);
    let to: string;
    try { to = this.emails.address(o.email); } catch { throw new PanelRefusal('badField'); }
    const no = await this.emails.refusal(a, to);
    if (no) throw new PanelRefusal(no === 'same' ? 'emailSame' : no === 'taken' ? 'emailTaken' : 'operatorEmail', 409);
    const reason = await this.sure(op, o, a.email);
    await this.emails.start(a, to, 'operator');
    // (the log is kept for years and the address may be asked to be forgotten: only that it changed)
    await this.panel.audit(op.email, 'customer.email', { targetKind: 'account', targetId: accountId, detail: { reason }, ip: o.ip });
    return { sentTo: to };
  }

  /** a team's admin is gone or in dispute: another of its members becomes one. The admins there are stay so, unless `instead` names one */
  async teamAdmin(op: Operator, teamId: string, o: Sure & { memberId: string; instead?: string | null }): Promise<void> {
    if (!can(op.role, 'teams')) throw new PanelRefusal('readOnly', 403);
    const { repo } = this.ctx;
    const team = await repo.teams.get(teamId);
    if (!team || team.deletedAt) throw new PanelRefusal('noMember', 404);
    for (const id of [o.memberId, ...(o.instead ? [o.instead] : [])]) if (!(await repo.teamMembers.get(`${teamId}:${id}`))) throw new PanelRefusal('noMember', 404);
    const a = await repo.accounts.get(o.memberId);
    if (!a || a.deletedAt || a.suspended || o.instead === o.memberId || (await this.teams.isSuspended(teamId, o.memberId))) throw new PanelRefusal('noMember', 409);
    const reason = await this.sure(op, o, team.name);
    await this.teams.applyRole(teamId, o.memberId, 'admin');
    if (o.instead) await this.teams.applyRole(teamId, o.instead, 'member');
    await this.panel.audit(op.email, 'team.admin', { targetKind: 'team', targetId: teamId, detail: { reason, to: o.memberId, ...(o.instead ? { from: o.instead } : {}) }, ip: o.ip });
  }

  /* ------------------------------------------------------------ a disputed payment */

  /**
   * What answers a bank when a customer disputes a payment: that they signed in, had the computer and used it, and what
   * was given back. Dates and counts only; nothing of what they wrote or made.
   */
  async evidence(op: Operator, id: string): Promise<{ ar: string; en: string }> {
    const r = await this.ops.record(op, id);
    if (r.kind !== 'dispute') throw new PanelRefusal('noRecord', 404);
    const { repo } = this.ctx;
    const p = await this.paid(String(r.data.orderId));
    const a = await repo.accounts.get(p.accountId);
    const sub = p.subscriptionId ? await repo.subscriptions.get(p.subscriptionId) : undefined;
    const c = p.ownerKind && p.ownerId ? await repo.computers.one({ ownerKind: p.ownerKind, ownerId: p.ownerId }) : undefined;
    const sessions = await repo.sessions.find({ accountId: p.accountId }, { orderBy: ['createdAt', 'asc'] });
    const others = (await repo.payments.find({ accountId: p.accountId, status: 'approved' })).filter((x) => x.id !== p.id).length;
    const last = Math.max(0, ...sessions.map((x) => x.lastSeenAt), c?.lastActiveAt ?? 0);
    const sar = (h: number): string => `${(h / 100).toFixed(2)} SAR`;
    const plan = p.meta.change?.plan ?? p.meta.plan ?? sub?.plan ?? null;
    const say = (l: 'ar' | 'en'): string => {
      const d = (at: number): string => mailDate(at, l);
      const x = (ar: string, en: string): string => (l === 'ar' ? ar : en);
      return [
        x(`رقم العملية: ${p.id}`, `Order: ${p.id}`),
        ...(p.providerTxnId ? [x(`رقمها عند بوابة الدفع: ${p.providerTxnId}`, `Payment service’s number: ${p.providerTxnId}`)] : []),
        x(`المبلغ: ${sar(p.amount)}، بتاريخ ${d(p.createdAt)}`, `Amount: ${sar(p.amount)}, on ${d(p.createdAt)}`),
        ...(plan ? [x(`الخدمة: باقة ${plan} في لبيب (كمبيوتر سحابي ووكلاء)`, `Service: Labib’s ${plan} plan (a cloud computer and agents)`)] : []),
        ...(a && !a.deletedAt ? [x(`العميل: ${a.email}، ${a.emailVerified ? 'وبريده مؤكد' : 'وبريده غير مؤكد'}. الحساب منذ ${d(a.createdAt)}`, `Customer: ${a.email}, email ${a.emailVerified ? 'confirmed' : 'not confirmed'}. Account since ${d(a.createdAt)}`)] : []),
        ...(c ? [x(`جُهّز الكمبيوتر السحابي في ${d(c.createdAt)}، وآخر استخدام له في ${d(c.lastActiveAt)}`, `The cloud computer was made on ${d(c.createdAt)} and last used on ${d(c.lastActiveAt)}`)] : []),
        x(`دخل العميل إلى حسابه ${sessions.length} مرة، وآخر نشاط ظاهر ${last ? d(last) : 'غير معروف'}`, `The customer signed in ${sessions.length} times; last seen ${last ? d(last) : 'unknown'}`),
        x(`مدفوعات أخرى ناجحة لنفس العميل: ${others}`, `Other successful payments by the same customer: ${others}`),
        p.meta.refund ? x(`أُعيد إليه ${sar(p.meta.refund.amountHalalas)} في ${d(p.meta.refund.at)}`, `${sar(p.meta.refund.amountHalalas)} was refunded on ${d(p.meta.refund.at)}`) : x('لم يُعد المبلغ من جهتنا', 'We have not refunded it'),
        x(`شروط الاستخدام وسياسة الاسترجاع: ${this.ctx.config.webUrl}/legal/terms/ و${this.ctx.config.webUrl}/legal/refunds/`, `Terms and refund policy: ${this.ctx.config.webUrl}/en/legal/terms/ and ${this.ctx.config.webUrl}/en/legal/refunds/`),
      ].join('\n');
    };
    return { ar: say('ar'), en: say('en') };
  }
}

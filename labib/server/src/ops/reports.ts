import type { Ctx } from '../context';
import type { OpsRecordRow, PaymentRow } from '../db/tables';
import { netOf, vatIn } from '../plans';
import { can, PanelRefusal, type Operator } from '../panel/service';
import { dueAmount, offerHolds } from '../services/offer';
import { inHalalas } from './kinds';

/**
 * What Labib brought in, gave back and paid for, by month (Riyadh's), and what is missing: payments with no invoice yet,
 * customers whose computer costs more than they pay, and what isn't set up as it should be before real customers come.
 * Everything is worked out from rows that are there; nothing here changes any.
 */
const MONTHS = 12;
const RIYADH_MS = 3 * 3_600_000;

export interface MonthLine {
  /** 2026-12 */
  month: string;
  /** what was paid, and given back, that month; VAT included */
  paid: number; refunded: number;
  /** the VAT inside what stayed, and what is left without it */
  vat: number; net: number;
  costs: number; left: number;
  newCustomers: number; /** plans that ended, and paid plans at the month's start: churn is one over the other */ ended: number; atStart: number;
}
const monthOf = (at: number): string => new Date(at + RIYADH_MS).toISOString().slice(0, 7);
const startOf = (month: string): number => Date.parse(`${month}-01T00:00:00Z`) - RIYADH_MS;
const back = (month: string, n: number): string => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y!, m! - 1 - n, 1)).toISOString().slice(0, 7); };

/** what one cost took from one month: a yearly one is spread over its year, a single one falls on its day */
export function costIn(r: OpsRecordRow, month: string): number {
  const from = startOf(month), to = startOf(back(month, -1));
  if (r.amount === null || r.createdAt >= to || (r.closedAt !== null && r.closedAt < from)) return 0;
  const halalas = inHalalas(r.amount, r.data.currency);
  if (r.data.every === 'once') { const at = r.dueAt ?? r.createdAt; return at >= from && at < to ? halalas : 0; }
  return r.data.every === 'year' ? Math.round(halalas / 12) : halalas;
}

const hostOf = (providerId: string | null): string | null => { const i = providerId?.indexOf(':') ?? -1; return i > 0 ? providerId!.slice(0, i) : null; };

/** the servers Labib runs on: those that take new computers, and those that still hold one. A server only in `COMPUTE_HOSTS` takes them */
export async function serversInUse(ctx: Ctx): Promise<string[]> {
  const rows = await ctx.repo.computeHosts.find({});
  const holds = new Set((await ctx.repo.computers.find({ deletedAt: null })).filter((c) => c.state !== 'deleted').map((c) => hostOf(c.providerId)));
  return [
    ...rows.filter((r) => r.state === 'active' || (r.state !== 'removed' && holds.has(r.id))).map((r) => r.id),
    ...ctx.config.computeHosts.filter((h) => !rows.some((r) => r.id === h.name)).map((h) => h.name),
  ];
}
/** an invoice is issued once it has its number: one saved without, before that was asked, is still missing */
const numberOf = (r: OpsRecordRow): string | null => (typeof r.data.number === 'string' && r.data.number.trim() ? r.data.number : null);

export class OpsReports {
  constructor(private ctx: Ctx) {}

  async money(op: Operator): Promise<{ months: MonthLine[]; thin: { accountId: string | null; teamId: string | null; name: string; pays: number; costs: number }[]; server: { host: string; cost: number; computers: number }[] }> {
    if (!can(op.role, 'money')) throw new PanelRefusal('readOnly', 403);
    const { repo } = this.ctx, now = this.ctx.clock();
    const this_ = monthOf(now), months = Array.from({ length: MONTHS }, (_, i) => back(this_, MONTHS - 1 - i));
    const [pays, costs, accounts, subs] = await Promise.all([
      repo.payments.find({ status: 'approved' }), repo.opsRecords.find({ kind: 'cost' }), repo.accounts.find({ createdAt: { gte: startOf(months[0]!) } }), repo.subscriptions.find({}),
    ]);
    const lines = months.map((month): MonthLine => {
      const from = startOf(month), to = startOf(back(month, -1)), here = (at: number | null | undefined): boolean => at !== null && at !== undefined && at >= from && at < to;
      const paid = pays.filter((p) => here(p.createdAt)).reduce((n, p) => n + p.amount, 0);
      const refunded = pays.filter((p) => here(p.meta.refund?.at)).reduce((n, p) => n + p.meta.refund!.amountHalalas, 0);
      const kept = paid - refunded, cost = costs.reduce((n, r) => n + costIn(r, month), 0), real = subs.filter((s) => !s.free);
      return {
        month, paid, refunded, vat: vatIn(kept), net: netOf(kept), costs: cost, left: netOf(kept) - cost,
        newCustomers: accounts.filter((a) => here(a.createdAt)).length, ended: real.filter((s) => here(s.endedAt)).length, atStart: real.filter((s) => s.createdAt < from && (s.endedAt === null || s.endedAt >= from)).length,
      };
    });

    // a server's price shared by the computers on it, against what each one's plan brings in a month
    const computers = (await repo.computers.find({ deletedAt: null })).filter((c) => c.state !== 'deleted' && hostOf(c.providerId));
    const server = [...new Set(computers.map((c) => hostOf(c.providerId)!))].map((host) => ({ host, computers: computers.filter((c) => hostOf(c.providerId) === host).length, cost: costs.filter((r) => !r.closedAt && r.data.server === host).reduce((n, r) => n + costIn(r, this_), 0) }));
    const offers = new Map((await repo.subscriptionOffers.find({})).map((o) => [o.id, o]));
    const thin: { accountId: string | null; teamId: string | null; name: string; pays: number; costs: number }[] = [];
    for (const c of computers) {
      const on = server.find((x) => x.host === hostOf(c.providerId))!;
      const s = subs.find((x) => x.ownerKind === c.ownerKind && x.ownerId === c.ownerId && x.status === 'active');
      if (!on.cost || !s || s.free) continue;
      const share = Math.round(on.cost / on.computers), brings = netOf(Math.round(dueAmount(s, offerHolds(s, offers.get(s.id))) / (s.interval === 'yearly' ? 12 : 1)));
      if (brings >= share) continue;
      const name = c.ownerKind === 'team' ? (await repo.teams.get(c.ownerId))?.name : (await repo.accounts.get(c.ownerId))?.email;
      thin.push({ accountId: c.ownerKind === 'account' ? c.ownerId : null, teamId: c.ownerKind === 'team' ? c.ownerId : null, name: name ?? c.ownerId, pays: brings, costs: share });
    }
    return { months: lines, thin: thin.sort((a, b) => (a.pays - a.costs) - (b.pays - b.costs)), server };
  }

  /** what was paid, or given back, and has no invoice (or credit note) written down yet */
  async uninvoiced(op: Operator): Promise<{ orderId: string; what: 'invoice' | 'credit_note'; accountId: string; email: string | null; amount: number; at: number }[]> {
    if (!can(op.role, 'money')) throw new PanelRefusal('readOnly', 403);
    const { repo } = this.ctx;
    const page = (await this.missing()).slice(0, 300), ids = [...new Set(page.map((r) => r.p.accountId))];
    const emails = new Map((ids.length ? await repo.accounts.find({ id: { in: ids } }) : []).map((a) => [a.id, a.deletedAt ? null : a.email]));
    return page.map((r) => ({ orderId: r.p.id, what: r.what, accountId: r.p.accountId, email: emails.get(r.p.accountId) ?? null, amount: r.amount, at: r.at }));
  }

  /** the same, all of them and with no names: who may see it is the caller's to check */
  async missing(): Promise<{ p: PaymentRow; what: 'invoice' | 'credit_note'; amount: number; at: number }[]> {
    const { repo } = this.ctx;
    const have = new Set((await repo.opsRecords.find({ kind: 'invoice', status: 'issued' })).filter(numberOf).map((r) => `${String(r.data.what)}:${String(r.data.orderId ?? '')}`));
    const rows: { p: PaymentRow; what: 'invoice' | 'credit_note'; amount: number; at: number }[] = [];
    for (const p of await repo.payments.find({ status: 'approved' }, { orderBy: ['createdAt', 'desc'], limit: 3000 })) {
      if (p.amount > 0 && !have.has(`invoice:${p.id}`)) rows.push({ p, what: 'invoice', amount: p.amount, at: p.createdAt });
      if (p.meta.refund && !have.has(`credit_note:${p.id}`)) rows.push({ p, what: 'credit_note', amount: p.meta.refund.amountHalalas, at: p.meta.refund.at });
    }
    return rows;
  }

  /** the invoices of these payments, for the person who paid them: a number and a link, once each is issued */
  async invoicesOf(accountId: string): Promise<Map<string, { number: string | null; url: string | null }>> {
    const { repo } = this.ctx, orders = new Set((await repo.payments.find({ accountId })).map((p) => p.id));
    const rows = await repo.opsRecords.find({ kind: 'invoice', status: 'issued' });
    const say = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
    // by the order it is for: whom the invoice's own record names was typed by hand
    return new Map(rows.filter((r) => r.data.what === 'invoice' && numberOf(r) && orders.has(String(r.data.orderId))).map((r) => [String(r.data.orderId), { number: numberOf(r), url: say(r.data.url) }]));
  }

  /** what an owner still has to put right, by a key the website has words for (lib/opsWords.ts) */
  async readiness(op: Operator): Promise<{ key: ReadyKey; ok: boolean }[]> {
    if (!can(op.role, 'staff')) return [];
    const { config, repo } = this.ctx, site = new URL(config.webUrl).hostname.replace(/^www\./, '');
    const policies = await repo.opsRecords.find({ kind: 'policy', status: 'approved' });
    const costs = (await repo.opsRecords.find({ kind: 'cost', status: 'active' })).filter((r) => (r.amount ?? 0) > 0);
    const paidFor = new Set(costs.map((r) => String(r.data.server ?? '').trim().toLowerCase()));
    return [
      { key: 'mail', ok: !!config.email },
      { key: 'mailTwo', ok: !!config.emailSecond },
      { key: 'alerts', ok: config.alertEmails.length > 0 },
      // an alert about our own domain or its mail must not depend on them
      { key: 'alertsElsewhere', ok: config.alertEmails.some((a) => !a.endsWith(`@${site}`) && !a.endsWith(`.${site}`)) },
      { key: 'secondOwner', ok: config.panelOperators.filter((o) => o.role === 'owner').length > 1 },
      { key: 'payments', ok: config.PAYMENT_PROVIDER !== 'fake' },
      { key: 'offsite', ok: !!config.offsite },
      { key: 'policies', ok: policies.length >= 5 },
      { key: 'costs', ok: costs.length > 0 && (await serversInUse(this.ctx)).every((name) => paidFor.has(name)) },
    ];
  }
}
export type ReadyKey = 'mail' | 'mailTwo' | 'alerts' | 'alertsElsewhere' | 'secondOwner' | 'payments' | 'offsite' | 'policies' | 'costs';

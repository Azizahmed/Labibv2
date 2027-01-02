import { can, type Operator } from '../panel/service';
import type { Services } from '../services';
import { MINUTE } from '../util';
import { undelivered } from './acts';
import { mayRead } from './kinds';
import { serversInUse } from './reports';

/**
 * What can't wait, for the panel's first page: what is hurting customers now, the worst first, each only to who may see
 * it. Nothing here asks a server or the payment service anything, so the page never waits for the network: that a server
 * doesn't answer is what the watch found in its last look, a minute old at most (services/watch.ts).
 */
export type NowKey = 'incident' | 'serverDown' | 'noServer' | 'notDelivered' | 'refundStuck' | 'declines' | 'ticket' | 'noInvoice';
/** `since`: when the oldest of them began (null: not known). `id`, when there is exactly one: the record (incident, ticket) or the customer (the payments) to open */
export interface NowLine { key: NowKey; count: number; since: number | null; tab: 'incident' | 'servers' | 'payments' | 'ticket' | 'invoice'; id?: string }
interface One { at: number | null; id?: string }

/** a refund on its way for longer than this has had no answer (`BillingService.refund` looks it up from then on) */
const NO_ANSWER_MS = 2 * MINUTE;

export async function nowList({ ctx, acts, reports }: Services, op: Operator): Promise<NowLine[]> {
  const { repo } = ctx, now = ctx.clock();
  const money = can(op.role, 'money');
  // (a viewer reads everything, the servers too)
  const machines = can(op.role, 'servers') || op.role === 'viewer';

  const incidents = async (): Promise<One[]> => (mayRead(op.role, 'incident') ? (await repo.opsRecords.find({ kind: 'incident', closedAt: null }))
    .map((r) => ({ id: r.id, at: typeof r.data.startedAt === 'number' ? r.data.startedAt : r.createdAt })) : []);

  const servers = async (): Promise<{ down: One[]; none: One[] }> => {
    if (!machines) return { down: [], none: [] };
    const used = new Set(await serversInUse(ctx));
    // (`clearSince`: it answers again)
    const down = (await ctx.alerts.open('host:')).filter((a) => a.clearSince === null && a.id.endsWith(':down') && used.has(a.id.split(':')[1]!)).map((a) => ({ at: a.openedAt }));
    const rows = await repo.computeHosts.find({});
    const runsServers = ctx.config.COMPUTE_PROVIDER === 'host' || rows.length > 0;
    const takesNew = rows.some((r) => r.state === 'active') || ctx.config.computeHosts.some((h) => !rows.some((r) => r.id === h.name));
    return { down, none: runsServers && !takesNew ? [{ at: null }] : [] };
  };

  const notDelivered = async (): Promise<One[]> => (money ? (await repo.payments.find({ status: 'approved' }, { orderBy: ['updatedAt', 'desc'], limit: 3000 }))
    .filter(undelivered).map((p) => ({ id: p.accountId, at: p.meta.notApplied!.at })) : []);

  const refunds = async (): Promise<One[]> => (money ? (await repo.payments.find({ refundDue: { ne: null } }))
    .flatMap((p) => { const asked = p.meta.refunding; return asked && !p.meta.refund && (asked.refused || now - asked.at >= NO_ANSWER_MS) ? [{ id: p.accountId, at: asked.at }] : []; }) : []);

  const declines = async (): Promise<One[]> => (money ? (await acts.suspects(op)).map((s) => ({ id: s.accountId, at: s.lastAt })) : []);

  // an open ticket waits for us: since the first thing its person wrote that has no answer
  const tickets = async (): Promise<One[]> => {
    if (!mayRead(op.role, 'ticket')) return [];
    const open = await repo.opsRecords.find({ kind: 'ticket', status: 'open' });
    const said = open.length ? await repo.opsEvents.find({ recordId: { in: open.map((r) => r.id) }, kind: { in: ['in', 'out'] } }, { orderBy: ['at', 'asc'] }) : [];
    return open.map((r) => {
      const its = said.filter((e) => e.recordId === r.id), answered = its.findLast((e) => e.kind === 'out');
      // never answered: since it was made. Opened again by hand: since then
      return { id: r.id, at: answered ? its.find((e) => e.kind === 'in' && e.at >= answered.at)?.at ?? r.updatedAt : r.createdAt };
    });
  };

  const noInvoice = async (): Promise<One[]> => (money ? (await reports.missing()).map((m) => ({ at: m.at })) : []);

  const [incident, host, owed, stuck, refused, waiting, unbilled] = await Promise.all([incidents(), servers(), notDelivered(), refunds(), declines(), tickets(), noInvoice()]);
  const line = (key: NowKey, tab: NowLine['tab'], found: One[]): NowLine[] => {
    if (!found.length) return [];
    const times = found.flatMap((x) => (x.at === null ? [] : [x.at])), only = found.length === 1 ? found[0]!.id : undefined;
    return [{ key, count: found.length, since: times.length ? Math.min(...times) : null, tab, ...(only ? { id: only } : {}) }];
  };
  // in the order they hurt customers
  return [
    ...line('incident', 'incident', incident), ...line('serverDown', 'servers', host.down), ...line('noServer', 'servers', host.none),
    ...line('notDelivered', 'payments', owed), ...line('refundStuck', 'payments', stuck), ...line('declines', 'payments', refused),
    ...line('ticket', 'ticket', waiting), ...line('noInvoice', 'invoice', unbilled),
  ];
}

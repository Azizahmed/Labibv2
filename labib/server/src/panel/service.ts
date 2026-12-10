import type { PanelOperator, PanelRole } from '../config';
import type { Ctx } from '../context';
import type { AccountRow, ComputerRow, PanelAuditRow, PanelSessionRow, PaymentRow, SessionRow, SubscriptionOfferRow, SubscriptionRow, TeamRow } from '../db/tables';
import { UniqueViolation } from '../db/table';
import { RateLimiter } from '../http/ratelimit';
import { netOf } from '../plans';
import { dueAmount, offerHolds } from '../services/offer';
import { accountStatus } from '../services/views';
import { DAY, MINUTE, hmacHex, newId, newToken, sha256hex } from '../util';
import { newTotpSecret, openSecret, otpauthUri, sealSecret, totpStep } from './totp';

/**
 * The operator panel's rules and reads (docs: item 81, first version). Who an operator is comes from PANEL_OPERATORS and
 * the account's id, never from anything the browser says; every change goes through `can` and into `panel_audit`.
 *
 * What the panel may show is decided here, by naming fields one by one: accounts, plans, payments, teams and computers'
 * states. It never returns a row whole, so a token, a card token (`recurringToken`), a computer's key (`controlKey`) or
 * its address can't ride along; chats and agent memory aren't in this database at all.
 */
export type PanelAction = 'view' | 'suspend';

/** a refusal the panel's pages say in the operator's language (`pages.ts` has the words for each key) */
export type RefusalKey = 'tooManyCodes' | 'badCode' | 'readOnly' | 'noCustomer' | 'reasonNeeded' | 'confirmMismatch' | 'isOperator' | 'alreadySuspended' | 'notSuspended' | 'badForm';
export class PanelRefusal extends Error {
  constructor(public key: RefusalKey, public status: 400 | 401 | 403 | 404 | 409 | 429 = 400) { super(key); this.name = 'PanelRefusal'; }
}
const CAN: Record<PanelRole, readonly PanelAction[]> = { owner: ['view', 'suspend'], viewer: ['view'] };
export const can = (role: PanelRole, action: PanelAction): boolean => CAN[role].includes(action);

export const PANEL_SESSION_MS = 12 * 60 * MINUTE;
export const PANEL_IDLE_MS = 30 * MINUTE;
/** how long a host may take to answer before it is shown as unreachable */
const HOST_TIMEOUT_MS = 5_000;
const LIST_LIMIT = 100;
/** how many accounts a search looks through (the newest): the table has no text search, and the first version doesn't need one */
const SEARCH_SPAN = 5_000;

export interface Operator { email: string; role: PanelRole; account: AccountRow; webSession: SessionRow }

export interface PlanCell { plan: SubscriptionRow['plan']; interval: SubscriptionRow['interval']; seats: number | null; status: SubscriptionRow['status']; periodEnd: number; cancelling: boolean; trial: boolean; /** what it is charged a month (a yearly plan: a twelfth), at its offer's price while one holds */ monthlyHalalas: number; /** charged an offer's price for now */ offer: boolean }
export interface ComputerCell { id: string; state: ComputerRow['state']; cpu: number; memoryGb: number; diskGb: number; region: string; host: string | null; lastActiveAt: number; createdAt: number }
export interface CustomerLine { id: string; email: string; name: string | null; createdAt: number; suspended: boolean; deleted: boolean; plan: PlanCell | null; status: ReturnType<typeof accountStatus> | 'suspended' }
export interface TeamLine { id: string; name: string; createdAt: number; members: number; plan: PlanCell | null; archived: boolean }
export interface PaymentLine { id: string; at: number; email: string | null; accountId: string; purpose: PaymentRow['purpose']; amount: number; currency: string; status: PaymentRow['status']; refundedHalalas: number; notApplied: boolean; plan: string | null }
export interface HostLine { name: string; reachable: boolean; computers: number | null; running: number | null; maxComputers: number | null; memAvailableMb: number | null; image: string | null; imagePresent: boolean | null; placed: number }
export interface Overview {
  customers: number; newCustomers30: number; suspended: number; payingCustomers: number; trials: number; pastDue: number; teams: number;
  /** what the paying plans bring in a month, VAT included (a yearly plan counts a twelfth), and the same without VAT */
  monthlyHalalas: number; monthlyNetHalalas: number;
  /** approved payments of the last 30 days, less what was refunded */
  received30Halalas: number;
  computers: number; computersRunning: number;
}

type Offers = Map<string, SubscriptionOfferRow>;
/** `offers`: the offer rows by subscription (`offersFor`), so the money shown is what the plan is really charged */
const planCell = (s: SubscriptionRow | undefined, now: number, offers?: Offers): PlanCell | null => {
  if (!s) return null;
  const offer = offerHolds(s, offers?.get(s.id));
  return {
    plan: s.plan, interval: s.interval, seats: s.seats, status: s.status, periodEnd: s.periodEnd, cancelling: s.cancelAtPeriodEnd, trial: !!s.trialEndsAt && s.trialEndsAt > now,
    monthlyHalalas: Math.round(dueAmount(s, offer) / (s.interval === 'yearly' ? 12 : 1)), offer: !!offer,
  };
};
/** `host1:abc` is on host1 (adapters/compute/host.ts); anything else has no host of ours */
const hostOf = (providerId: string | null): string | null => { const i = providerId?.indexOf(':') ?? -1; return i > 0 ? providerId!.slice(0, i) : null; };
const computerCell = (c: ComputerRow | undefined): ComputerCell | null => (c && c.state !== 'deleted' ? {
  id: c.id, state: c.suspended ? 'suspended' : c.state, cpu: c.shape.cpu, memoryGb: c.shape.memory, diskGb: c.shape.disk, region: c.region, host: hostOf(c.providerId), lastActiveAt: c.lastActiveAt, createdAt: c.createdAt,
} : null);
const paying = (s: SubscriptionRow, now: number): boolean => s.status === 'active' && !(s.trialEndsAt && s.trialEndsAt > now);

export class PanelService {
  /** wrong codes: five in ten minutes per operator, wherever they come from */
  private codeLimit: RateLimiter;
  constructor(private ctx: Ctx) { this.codeLimit = new RateLimiter(5, 10 * MINUTE, ctx.clock); }

  get enabled(): boolean { return this.ctx.config.panelOperators.length > 0; }
  private listed(email: string): PanelOperator | undefined { return this.ctx.config.panelOperators.find((o) => o.email === email.toLowerCase()); }

  /** the operator behind a signed-in account, or null: the allow-list in the environment decides */
  operatorOf(account: AccountRow, webSession: SessionRow): Operator | null {
    const o = this.listed(account.email);
    return o && !account.deletedAt && !account.suspended ? { email: o.email, role: o.role, account, webSession } : null;
  }
  /** the value every panel form carries back: bound to the account session, so another site can't post for the operator */
  csrf(op: Operator): string { return hmacHex(this.ctx.config.serverSecret, `panel-csrf:${op.webSession.id}`).slice(0, 40); }

  async audit(operator: string, action: string, o: { targetKind?: PanelAuditRow['targetKind']; targetId?: string | null; detail?: Record<string, unknown>; ip?: string | null } = {}): Promise<void> {
    await this.ctx.repo.panelAudit.insert({ id: newId('aud'), at: this.ctx.clock(), operator, action, targetKind: o.targetKind ?? null, targetId: o.targetId ?? null, detail: o.detail ?? null, ip: o.ip ?? null });
  }

  /* ------------------------------------------------------------ the second step */

  /** has this operator an authenticator enrolled (and readable under today's SERVER_SECRET)? */
  async enrolled(email: string): Promise<boolean> {
    const row = await this.ctx.repo.panelOperators.one({ email });
    return !!row && openSecret(this.ctx.config.serverSecret, row.secret) !== null;
  }

  /**
   * Enrol an operator's authenticator: the server's own command (`admin/panelEnrol.ts`), never an HTTP route, so only
   * someone with the server's settings can make a second step. The secret is returned once, to be typed or scanned.
   */
  async enrol(email: string, o: { replace?: boolean } = {}): Promise<{ secret: string; uri: string }> {
    const op = this.listed(email.trim());
    if (!op) throw new Error(`${email} is not in PANEL_OPERATORS: add it to the server's settings first`);
    const had = await this.ctx.repo.panelOperators.one({ email: op.email });
    if (had && !o.replace) throw new Error(`${op.email} already has an authenticator. To replace it (the old one stops working): --replace`);
    const secret = newTotpSecret();
    const sealed = sealSecret(this.ctx.config.serverSecret, secret);
    if (had) {
      await this.ctx.repo.panelOperators.update(had.id, { secret: sealed, lastStep: -1, enrolledAt: this.ctx.clock() });
      // whoever held the old authenticator is signed out of the panel
      for (const s of await this.ctx.repo.panelSessions.find({ email: op.email, revokedAt: null })) await this.ctx.repo.panelSessions.update(s.id, { revokedAt: this.ctx.clock() });
    } else {
      try { await this.ctx.repo.panelOperators.insert({ id: newId('pop'), email: op.email, secret: sealed, lastStep: -1, enrolledAt: this.ctx.clock() }); } catch (e) {
        if (e instanceof UniqueViolation) throw new Error(`${op.email} was enrolled a moment ago by another run`);
        throw e;
      }
    }
    await this.audit('cli', had ? 'operator.reenrol' : 'operator.enrol', { targetKind: 'operator', targetId: op.email });
    return { secret, uri: otpauthUri(op.email, secret) };
  }

  /** check the code and open a panel session; a wrong code, a used one and an operator with no authenticator all answer the same */
  async verify(op: Operator, code: string, ip: string): Promise<{ token: string }> {
    const gate = this.codeLimit.hit(op.email);
    if (!gate.ok) throw new PanelRefusal('tooManyCodes', 429);
    const row = await this.ctx.repo.panelOperators.one({ email: op.email });
    const secret = row ? openSecret(this.ctx.config.serverSecret, row.secret) : null;
    const step = row && secret ? totpStep(secret, code.trim(), this.ctx.clock(), row.lastStep) : null;
    if (!row || step === null) {
      await this.audit(op.email, 'sign_in.refused', { targetKind: 'operator', targetId: op.email, ip });
      throw new PanelRefusal('badCode', 401);
    }
    await this.ctx.repo.panelOperators.update(row.id, { lastStep: step });
    const token = newToken('ps');
    const now = this.ctx.clock();
    await this.ctx.repo.panelSessions.insert({ id: sha256hex(token), email: op.email, accountId: op.account.id, webSessionId: op.webSession.id, createdAt: now, expiresAt: now + PANEL_SESSION_MS, lastSeenAt: now, revokedAt: null });
    await this.audit(op.email, 'sign_in', { targetKind: 'operator', targetId: op.email, ip });
    return { token };
  }

  /** the panel session a cookie names, if it is this operator's, on this account session, not ended and not idle too long */
  async session(op: Operator, token: string | undefined): Promise<PanelSessionRow | null> {
    if (!token?.startsWith('ps_')) return null;
    const s = await this.ctx.repo.panelSessions.get(sha256hex(token));
    const now = this.ctx.clock();
    if (!s || s.revokedAt || s.expiresAt <= now || now - s.lastSeenAt > PANEL_IDLE_MS) return null;
    if (s.accountId !== op.account.id || s.email !== op.email || s.webSessionId !== op.webSession.id) return null;
    if (now - s.lastSeenAt > MINUTE) await this.ctx.repo.panelSessions.update(s.id, { lastSeenAt: now });
    return s;
  }
  async signOut(op: Operator, s: PanelSessionRow, ip: string): Promise<void> {
    await this.ctx.repo.panelSessions.update(s.id, { revokedAt: this.ctx.clock() });
    await this.audit(op.email, 'sign_out', { targetKind: 'operator', targetId: op.email, ip });
  }

  /* ------------------------------------------------------------ reads */

  async overview(): Promise<Overview> {
    const now = this.ctx.clock();
    const r = this.ctx.repo;
    const subs = await r.subscriptions.find({ status: { in: ['active', 'past_due'] } });
    const pay = subs.filter((s) => paying(s, now));
    // at what each plan is really charged: an offer's price while it holds, never the list price in its place
    const offers = await this.offersFor(pay);
    const monthlyHalalas = pay.reduce((sum, s) => sum + planCell(s, now, offers)!.monthlyHalalas, 0);
    const recent = await r.payments.find({ status: 'approved', createdAt: { gte: now - 30 * DAY } });
    const computers = await r.computers.find({ deletedAt: null });
    return {
      customers: await r.accounts.count({ deletedAt: null }), newCustomers30: await r.accounts.count({ deletedAt: null, createdAt: { gte: now - 30 * DAY } }),
      suspended: await r.accounts.count({ deletedAt: null, suspended: true }),
      payingCustomers: pay.length, trials: subs.filter((s) => s.status === 'active' && !paying(s, now)).length, pastDue: subs.filter((s) => s.status === 'past_due').length,
      teams: await r.teams.count({ deletedAt: null }),
      monthlyHalalas, monthlyNetHalalas: netOf(monthlyHalalas),
      received30Halalas: recent.reduce((sum, p) => sum + p.amount - (p.meta.refund?.amountHalalas ?? 0), 0),
      computers: computers.filter((c) => c.state !== 'deleted').length, computersRunning: computers.filter((c) => c.state === 'running').length,
    };
  }

  /** the offer rows of these subscriptions, by subscription */
  private async offersFor(subs: (SubscriptionRow | undefined)[]): Promise<Offers> {
    const ids = subs.filter((s): s is SubscriptionRow => !!s).map((s) => s.id);
    return new Map((ids.length ? await this.ctx.repo.subscriptionOffers.find({ id: { in: ids } }) : []).map((o) => [o.id, o]));
  }

  private async subsOf(kind: 'account' | 'team', ids: string[]): Promise<Map<string, SubscriptionRow>> {
    const subs = ids.length ? await this.ctx.repo.subscriptions.find({ ownerKind: kind, ownerId: { in: ids } }) : [];
    return new Map(subs.map((s) => [s.ownerId, s]));
  }

  /** the newest customers, or the ones whose email, name or id holds `q` */
  async customers(q = ''): Promise<{ rows: CustomerLine[]; more: boolean }> {
    const now = this.ctx.clock();
    const needle = q.trim().toLowerCase().slice(0, 120);
    let all = await this.ctx.repo.accounts.find({}, { orderBy: ['createdAt', 'desc'], limit: needle ? SEARCH_SPAN : LIST_LIMIT + 1 });
    if (needle) all = all.filter((a) => a.email.toLowerCase().includes(needle) || (a.name ?? '').toLowerCase().includes(needle) || a.id === q.trim());
    const page = all.slice(0, LIST_LIMIT);
    const subs = await this.subsOf('account', page.map((a) => a.id));
    const offers = await this.offersFor([...subs.values()]);
    return {
      more: all.length > LIST_LIMIT,
      rows: page.map((a) => {
        const s = subs.get(a.id);
        return { id: a.id, email: a.email, name: a.name, createdAt: a.createdAt, suspended: a.suspended, deleted: !!a.deletedAt, plan: planCell(s, now, offers), status: a.suspended ? 'suspended' : accountStatus(s, undefined, a) };
      }),
    };
  }

  async customer(id: string): Promise<{
    line: CustomerLine; phone: string | null; locale: string | null; timeZone: string | null; emailVerified: boolean; devices: number;
    computer: ComputerCell | null; teams: { id: string; name: string; role: 'admin' | 'member' }[]; payments: PaymentLine[]; history: PanelAuditRow[]; isOperator: boolean;
  } | null> {
    const r = this.ctx.repo;
    const a = await r.accounts.get(id);
    if (!a) return null;
    const now = this.ctx.clock();
    const s = await r.subscriptions.one({ ownerKind: 'account', ownerId: a.id });
    const teams: { id: string; name: string; role: 'admin' | 'member' }[] = [];
    for (const m of await r.teamMembers.find({ accountId: a.id })) {
      const t = await r.teams.get(m.teamId);
      if (t && !t.deletedAt) teams.push({ id: t.id, name: t.name, role: m.role });
    }
    return {
      line: { id: a.id, email: a.email, name: a.name, createdAt: a.createdAt, suspended: a.suspended, deleted: !!a.deletedAt, plan: planCell(s, now, await this.offersFor([s])), status: a.suspended ? 'suspended' : accountStatus(s, undefined, a) },
      phone: a.phone, locale: a.locale, timeZone: a.timeZone, emailVerified: a.emailVerified,
      devices: await r.sessions.count({ accountId: a.id, revokedAt: null, expiresAt: { gt: now } }),
      computer: computerCell(await r.computers.one({ ownerKind: 'account', ownerId: a.id })),
      teams,
      payments: await this.paymentLines(await r.payments.find({ accountId: a.id }, { orderBy: ['createdAt', 'desc'], limit: 50 })),
      history: await r.panelAudit.find({ targetId: a.id }, { orderBy: ['at', 'desc'], limit: 50 }),
      isOperator: !!this.listed(a.email),
    };
  }

  async teams(): Promise<TeamLine[]> {
    const r = this.ctx.repo;
    const now = this.ctx.clock();
    const all = await r.teams.find({ deletedAt: null }, { orderBy: ['createdAt', 'desc'], limit: LIST_LIMIT });
    const ids = all.map((t) => t.id);
    const subs = await this.subsOf('team', ids);
    const members = ids.length ? await r.teamMembers.find({ teamId: { in: ids } }) : [];
    const spaces = new Map((ids.length ? await r.teamSpaces.find({ id: { in: ids } }) : []).map((x) => [x.id, x]));
    return all.map((t) => ({ id: t.id, name: t.name, createdAt: t.createdAt, members: members.filter((m) => m.teamId === t.id).length, plan: planCell(subs.get(t.id), now), archived: !!spaces.get(t.id)?.archivedAt }));
  }

  async team(id: string): Promise<{ team: TeamLine; logins: TeamRow['logins']; computer: ComputerCell | null; members: { accountId: string; email: string; name: string | null; role: 'admin' | 'member'; since: number; suspended: boolean }[]; openInvites: number } | null> {
    const r = this.ctx.repo;
    const t = await r.teams.get(id);
    if (!t) return null;
    const now = this.ctx.clock();
    const ms = await r.teamMembers.find({ teamId: t.id }, { orderBy: ['since', 'asc'] });
    const accounts = new Map((ms.length ? await r.accounts.find({ id: { in: ms.map((m) => m.accountId) } }) : []).map((a) => [a.id, a]));
    const space = await r.teamSpaces.get(t.id);
    return {
      team: { id: t.id, name: t.name, createdAt: t.createdAt, members: ms.length, plan: planCell(await r.subscriptions.one({ ownerKind: 'team', ownerId: t.id }), now), archived: !!space?.archivedAt },
      logins: t.logins, computer: computerCell(await r.computers.one({ ownerKind: 'team', ownerId: t.id })),
      members: ms.map((m) => ({ accountId: m.accountId, email: accounts.get(m.accountId)?.email ?? '', name: accounts.get(m.accountId)?.name ?? null, role: m.role, since: m.since, suspended: !!accounts.get(m.accountId)?.suspended })),
      openInvites: await r.teamInvites.count({ teamId: t.id, status: 'open', expiresAt: { gt: now } }),
    };
  }

  private async paymentLines(rows: PaymentRow[]): Promise<PaymentLine[]> {
    const ids = [...new Set(rows.map((p) => p.accountId))];
    const emails = new Map((ids.length ? await this.ctx.repo.accounts.find({ id: { in: ids } }) : []).map((a) => [a.id, a.email]));
    return rows.map((p) => ({
      id: p.id, at: p.createdAt, email: emails.get(p.accountId) ?? null, accountId: p.accountId, purpose: p.purpose, amount: p.amount, currency: p.currency, status: p.status,
      refundedHalalas: p.meta.refund?.amountHalalas ?? 0, notApplied: !!p.meta.notApplied, plan: p.meta.change?.plan ?? p.meta.plan ?? null,
    }));
  }
  /** what the backend recorded, newest first; `before` (a time) pages back. Refunds stay on the server's own command. */
  async payments(before?: number): Promise<{ rows: PaymentLine[]; next: number | null }> {
    const rows = await this.ctx.repo.payments.find(before ? { createdAt: { lt: before } } : {}, { orderBy: ['createdAt', 'desc'], limit: LIST_LIMIT + 1 });
    const page = rows.slice(0, LIST_LIMIT);
    return { rows: await this.paymentLines(page), next: rows.length > LIST_LIMIT ? page[page.length - 1]!.createdAt : null };
  }

  /** each host's own word on its health (hostd `GET /v1/info`), beside how many computers this database places on it */
  async hosts(): Promise<HostLine[]> {
    const f = this.ctx.hostFetch ?? ((i, init) => fetch(i, init));
    const computers = await this.ctx.repo.computers.find({ deletedAt: null });
    return Promise.all(this.ctx.config.computeHosts.map(async (h): Promise<HostLine> => {
      const placed = computers.filter((c) => c.state !== 'deleted' && hostOf(c.providerId) === h.name).length;
      const down: HostLine = { name: h.name, reachable: false, computers: null, running: null, maxComputers: null, memAvailableMb: null, image: null, imagePresent: null, placed };
      try {
        const res = await f(`${h.url}/v1/info`, { headers: { authorization: `Bearer ${h.token}`, accept: 'application/json' }, signal: AbortSignal.timeout(HOST_TIMEOUT_MS) });
        if (!res.ok) return down;
        const j = (await res.json()) as Record<string, unknown>;
        const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
        return { name: h.name, reachable: true, computers: num(j.computers), running: num(j.running), maxComputers: num(j.maxComputers), memAvailableMb: num(j.memAvailableMb), image: typeof j.image === 'string' ? j.image.slice(0, 200) : null, imagePresent: typeof j.imagePresent === 'boolean' ? j.imagePresent : null, placed };
      } catch { return down; }
    }));
  }

  auditLog(): Promise<PanelAuditRow[]> { return this.ctx.repo.panelAudit.find({}, { orderBy: ['at', 'desc'], limit: 200 }); }

  /* ------------------------------------------------------------ the one change */

  /**
   * Suspend a customer, or lift it: the account can no longer sign in or use its sessions (`AuthService.authenticate`).
   * Deliberate: the operator types the customer's email and a reason, both checked here. Nothing on a host is touched;
   * a running computer pauses by itself once nobody is connected (IDLE_MINUTES). An operator's own account is refused,
   * so nobody locks the panel's door from inside.
   */
  async setSuspended(op: Operator, accountId: string, suspended: boolean, o: { reason: string; confirm: string; ip: string }): Promise<void> {
    if (!can(op.role, 'suspend')) throw new PanelRefusal('readOnly', 403);
    const a = await this.ctx.repo.accounts.get(accountId);
    if (!a || a.deletedAt) throw new PanelRefusal('noCustomer', 404);
    const reason = o.reason.trim();
    if (reason.length < 3 || reason.length > 500) throw new PanelRefusal('reasonNeeded');
    if (o.confirm.trim().toLowerCase() !== a.email.toLowerCase()) throw new PanelRefusal('confirmMismatch');
    if (suspended && this.listed(a.email)) throw new PanelRefusal('isOperator', 409);
    if (a.suspended === suspended) throw new PanelRefusal(suspended ? 'alreadySuspended' : 'notSuspended', 409);
    await this.ctx.repo.accounts.update(a.id, { suspended });
    await this.audit(op.email, suspended ? 'customer.suspend' : 'customer.unsuspend', { targetKind: 'account', targetId: a.id, detail: { reason }, ip: o.ip });
    this.ctx.log(`panel: ${op.email} ${suspended ? 'suspended' : 'unsuspended'} ${a.id}`);
  }
}

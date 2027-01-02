import type { CloudPlanId, CloudShape } from '@appubot/protocol';
import { PANEL_ROLES, type PanelOperator, type PanelRole } from '../config';
import type { Ctx } from '../context';
import type { AccountRow, ComputeHostRow, ComputerRow, PanelAuditRow, PanelSessionRow, PaymentRow, SessionRow, SubscriptionOfferRow, SubscriptionRow, TeamRow } from '../db/tables';
import { UniqueViolation } from '../db/table';
import { RateLimiter } from '../http/ratelimit';
import { isKind, KINDS, mayWrite, type Kind } from '../ops/kinds';
import { PERSONAL_ORDER, PLANS, netOf } from '../plans';
import type { OffsiteService } from '../services/offsite';
import type { AuthService } from '../services/auth';
import type { BillingService } from '../services/billing';
import { dueAmount, offerHolds } from '../services/offer';
import { accountStatus, computerOf, subOf, type Owner } from '../services/views';
import { DAY, MINUTE, newId, newToken, sha256hex } from '../util';
import { newTotpSecret, openSecret, otpauthUri, sealSecret, totpStep } from './totp';

/**
 * The operator panel's rules and reads (docs: item 81, first version). Who an operator is comes from PANEL_OPERATORS and
 * the account's id, never from anything the browser says; every change goes through `can` and into `panel_audit`.
 *
 * What the panel may show is decided here, by naming fields one by one: accounts, plans, payments, teams and computers'
 * states. It never returns a row whole, so a token, a card token (`recurringToken`), a computer's key (`controlKey`) or
 * its address can't ride along; chats and agent memory aren't in this database at all.
 */
/**
 * `money`: the payments, the reports and every amount. `audit`: what every operator did. `servers` tests, stops, starts
 * again and moves. `refund`, `email` (a customer's address), `staff`, `hosts`, `compensate` (days given for nothing) and
 * `teams` (who runs a team) are the owner's. The records the panel keeps have
 * their own rules (src/ops/kinds.ts).
 */
export type PanelAction = 'view' | 'money' | 'audit' | 'suspend' | 'servers' | /** add a server, or take one away for good */ 'hosts' | 'free' | 'models' | 'delete' | 'refund' | 'email' | 'staff' | 'compensate' | 'teams';

/** why a free plan can't be given as asked: the website says each in the operator's language by `code`, `message` is the plain English */
export type FreeRefusalCode = 'readOnly' | 'noCustomer' | 'closed' | 'unverified' | 'suspended' | 'badPlan' | 'badDate' | 'paysAlready' | 'settingUp' | 'setupFailed' | 'elsewhere' | 'pickServer' | 'noServer' | 'serverDraining' | 'serverDown' | 'serverNoImage' | 'serverFull' | 'tooBig' | 'notFree';
export class FreeRefusal extends Error {
  constructor(public code: FreeRefusalCode, message: string, public status: 400 | 403 | 404 | 409 = 409) { super(message); this.name = 'FreeRefusal'; }
}
/** a plan given for nothing: to whom (an account, or an email that may have none yet), which plan, on which server, until when */
export interface GiveFree { accountId?: string; email?: string; name?: string; plan: string; server?: string; until?: number | null; /** they pay for a plan now: stop charging them */ replacePaid?: boolean; ip?: string }
/** the furthest end date a free plan takes: a mistyped year is refused, not kept */
const FREE_MAX_MS = 3 * 366 * DAY;

/** a refusal in plain English; the website says each in the operator's language by its key (labib/site/lib/adminWords.ts) */
const REFUSALS = {
  notEnrolled: 'This account has no authenticator yet, so it can’t sign in here. Run this on the server first: pnpm --filter @labib/server panel-enrol {email}',
  tooManyCodes: 'Too many tries. Wait a few minutes, then try again.',
  badCode: 'That code isn’t right. Type the one your authenticator app shows now.',
  readOnly: 'Your role can’t do this.',
  noCustomer: 'There is no such customer.',
  reasonNeeded: 'Write the reason (3 to 500 characters).',
  confirmMismatch: 'What you typed doesn’t match.',
  isOperator: 'This is an operator’s account. It can’t be suspended from here.',
  alreadySuspended: 'This account is suspended already.',
  notSuspended: 'This account isn’t suspended.',
  modelNotFree: 'OpenCode doesn’t offer that model for free right now. Pick one from the list.',
  modelTwice: 'Pick two different models.',
  modelListDown: 'OpenCode’s list can’t be read right now, so nothing was changed. Try again in a few minutes.',
  noRecord: 'There is no such record.',
  badField: 'Something in the form is missing or isn’t right. Check it, then save again.',
  noAccountEmail: 'No customer has that email.',
  noAddress: 'This record has no email to write to. Add one first.',
  noMail: 'This server can’t send email.',
  mailFailed: 'The email didn’t go out. Try again in a minute.',
  emailTaken: 'That email belongs to another account.',
  emailSame: 'That is their email already.',
  operatorEmail: 'This is an operator’s account. Its email isn’t changed from here.',
  noPayment: 'There is no such payment.',
  refundNot: 'That payment can’t be refunded: it wasn’t paid, or it was refunded already.',
  refundAsked: 'A refund of this payment was asked for and never confirmed. Look it up at the payment service, then finish it on the server.',
  refundFailed: 'The payment service didn’t confirm the refund. Look the payment up there before you try again.',
  refundAmount: 'The amount must be more than zero and no more than what was paid.',
  notPaying: 'They have no paid plan to add days to.',
  chargeOpen: 'A charge on this plan is under way. Try again in an hour.',
  badDays: 'Pick 1 to 90 days.',
  noMember: 'That person isn’t on this team.',
  staffListed: 'That person is in the server’s own list. Change them there.',
  staffTwice: 'That person is on the panel already.',
  staffNoAccount: 'They need a Labib account with a confirmed email first.',
  staffNone: 'That person isn’t on the panel.',
  noticeSent: 'This notice was sent already, or is going out now.',
  noticeEarly: 'A price change needs a start date at least 30 days from today.',
  noticeNobody: 'Nobody matches who this notice is for.',
  codeTaken: 'Another code has that name.',
  hostOwner: 'Only an owner adds or removes a server.',
  hostName: 'A server’s name is 1 to 30 small letters, digits or hyphens, like host2.',
  hostHttps: 'The server’s address must start with https://',
  hostToken: 'The server’s token is 32 characters or more.',
  hostTwice: 'A server has that name already.',
  hostNone: 'There is no such server.',
  hostSilent: 'The server doesn’t answer, so it can’t take new computers. Check its address, token and HTTPS certificate.',
  hostBusy: 'There are computers on this server. Move them to another one first.',
  hostMoving: 'Computers are being moved from or to this server. Wait until that ends.',
  hostCopies: 'This server still keeps old copies of moved computers. Delete them under Moves, or wait until their day.',
  hostLast: 'This is the last server that takes new computers. Add another before you remove it.',
  refundOnce: 'The payment service allows one refund per payment. Confirm that you know the rest can’t go back after it.',
  nothingToSettle: 'Nothing about this payment is waiting to be done.',
  invoiceNumber: 'An issued invoice needs its number and its amount.',
  invoiceTwice: 'Another record has that invoice number.',
  costAmount: 'Write what it costs.',
  assigneeCannot: 'That person’s role can’t work on this section. Pick someone else.',
} as const;
export type RefusalKey = keyof typeof REFUSALS;
export class PanelRefusal extends Error {
  constructor(public key: RefusalKey, public status: 400 | 401 | 403 | 404 | 409 | 429 | 502 = 400, v: { email?: string } = {}) { super(REFUSALS[key].replace('{email}', v.email ?? '')); this.name = 'PanelRefusal'; }
}
/** the panel's page on the website (WEB_URL), in one language */
export const adminPage = (webUrl: string, lang: 'ar' | 'en'): string => `${webUrl}${lang === 'ar' ? '' : '/en'}/admin/`;
const CAN: Record<PanelRole, readonly PanelAction[]> = {
  owner: ['view', 'money', 'audit', 'suspend', 'servers', 'hosts', 'free', 'models', 'delete', 'refund', 'email', 'staff', 'compensate', 'teams'],
  viewer: ['view', 'money', 'audit'], support: ['view'], finance: ['view', 'money'], tech: ['view', 'servers'],
};
export const allowed = (role: PanelRole): readonly PanelAction[] => CAN[role];
export const can = (role: PanelRole, action: PanelAction): boolean => CAN[role].includes(action);

export const PANEL_SESSION_MS = 12 * 60 * MINUTE;
export const PANEL_IDLE_MS = 30 * MINUTE;
/** how long a host may take to answer before it is shown as unreachable */
const HOST_TIMEOUT_MS = 5_000;
const LIST_LIMIT = 100;

export interface Operator { email: string; role: PanelRole; account: AccountRow; webSession: SessionRow }

export interface PlanCell { plan: SubscriptionRow['plan']; interval: SubscriptionRow['interval']; seats: number | null; status: SubscriptionRow['status']; periodEnd: number; cancelling: boolean; trial: boolean; /** what it is charged a month (a yearly plan: a twelfth), at its offer's price while one holds */ monthlyHalalas: number; /** charged an offer's price for now */ offer: boolean; /** given for nothing by the owner, and until when (null: no end date); absent: paid for */ free?: { until: number | null } }
export interface ComputerCell { id: string; state: ComputerRow['state']; cpu: number; memoryGb: number; diskGb: number; region: string; host: string | null; lastActiveAt: number; createdAt: number }
export interface CustomerLine { id: string; email: string; name: string | null; createdAt: number; suspended: boolean; deleted: boolean; emailVerified: boolean; plan: PlanCell | null; status: ReturnType<typeof accountStatus> | 'suspended'; /** on the panel: one of Labib's own people */ staff: boolean; /** found by this and by nothing of their own */ via?: FoundBy }
export interface FoundBy { kind: 'order' | 'computer' | 'team'; /** the order's number, the computer's id or the team's name */ text: string }
/** the lists the customers can be cut into */
export const CUSTOMER_SHOWS = ['all', 'paying', 'free', 'trial', 'late', 'cancelling', 'none', 'suspended'] as const;
export type CustomerShow = (typeof CUSTOMER_SHOWS)[number];
export type AuditLine = PanelAuditRow & { /** what was acted on, in words: an email, a team's or a server's name, a record's number */ targetName: string | null };
export interface TeamLine { id: string; name: string; createdAt: number; members: number; plan: PlanCell | null; archived: boolean }
export interface PaymentLine { id: string; at: number; email: string | null; accountId: string; purpose: PaymentRow['purpose']; amount: number; currency: string; status: PaymentRow['status']; refundedHalalas: number; /** it paid for something that wasn't given, and nobody has seen to it yet */ notApplied: boolean; /** an operator did it by hand */ handled: boolean; plan: string | null }
export interface HostLine { name: string; reachable: boolean; computers: number | null; running: number | null; maxComputers: number | null; memAvailableMb: number | null; image: string | null; imagePresent: boolean | null; placed: number }
export interface HostDetailLine extends HostLine { /** the largest computer it gives, as its hostd says (null: it doesn't) */ maxCpus: number | null; maxMemoryMb: number | null; maxDiskGb: number | null; diskFreeMb: number | null; /** the copies of its computers off the server (services/offsite.ts), where a store is set up: how many should be there, how many are and aren't too old, and when the oldest was made */ offsite?: { of: number; good: number; oldest: number | null }; url: string; state: ComputeHostRow['state']; region: string; provider: string; computerDomain: string; createdAt?: number; createdBy?: string }
export interface Overview {
  /** the panel's own people are in none of the customer, plan and income figures: `staffAccounts` says how many they are */
  customers: number; newCustomers30: number; staffAccounts: number; suspended: number; payingCustomers: number; /** plans the owner gave for nothing: in no money figure */ freePlans: number; trials: number; pastDue: number; teams: number;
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
    ...(s.free ? { free: { until: s.free.until } } : {}),
  };
};
/** `host1:abc` is on host1 (adapters/compute/host.ts); anything else has no host of ours */
const hostOf = (providerId: string | null): string | null => { const i = providerId?.indexOf(':') ?? -1; return i > 0 ? providerId!.slice(0, i) : null; };
const computerCell = (c: ComputerRow | undefined): ComputerCell | null => (c && c.state !== 'deleted' ? {
  id: c.id, state: c.suspended ? 'suspended' : c.state, cpu: c.shape.cpu, memoryGb: c.shape.memory, diskGb: c.shape.disk, region: c.region, host: hostOf(c.providerId), lastActiveAt: c.lastActiveAt, createdAt: c.createdAt,
} : null);
const paying = (s: SubscriptionRow, now: number): boolean => s.status === 'active' && !s.free && !(s.trialEndsAt && s.trialEndsAt > now);

/** the lists one account is on; a closed one is on `all` alone, as there is nothing left to do for it */
const showsOf = (a: AccountRow, s: SubscriptionRow | undefined, now: number): CustomerShow[] => {
  if (a.deletedAt) return ['all'];
  const plan = s?.status === 'past_due' || s?.status === 'on_hold' ? 'late' : s?.status !== 'active' ? 'none' : s.free ? 'free' : paying(s, now) ? 'paying' : 'trial';
  // (a free plan with an end date is marked as cancelling too, and it is nobody leaving)
  const leaving = plan !== 'none' && !s!.free && s!.cancelAtPeriodEnd;
  return ['all', plan, ...(leaving ? ['cancelling' as const] : []), ...(a.suspended ? ['suspended' as const] : [])];
};
/** newest first, the id settling those made in one millisecond */
const newestFirst = (a: { createdAt: number; id: string }, b: { createdAt: number; id: string }): number => b.createdAt - a.createdAt || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
/** where a page of customers ended: the time alone would skip or repeat people of the same millisecond */
const cursorOf = (a: AccountRow): string => `${a.createdAt}.${a.id}`;

/** a server is spoken to over https, as its token goes with every call; outside production one on this computer may use http */
const serverUrlOk = (url: string, production: boolean): boolean => {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  return !/\s/.test(url) && (u.protocol === 'https:' || (!production && u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)));
};
/** what a server is saved with. The domain goes into a command that is typed into a root shell, so it is a domain and nothing else */
const serverFields = (input: { name: string; region?: string | undefined; provider?: string | undefined; computerDomain?: string | undefined }): { name: string; region: string; provider: string; computerDomain: string } => {
  const name = input.name.trim().toLowerCase();
  if (!/^[a-z0-9-]{1,30}$/.test(name)) throw new PanelRefusal('hostName');
  const computerDomain = input.computerDomain?.trim().toLowerCase() || `${name}.c.labib.bot`;
  if (!/^[a-z0-9.-]{1,120}$/.test(computerDomain)) throw new PanelRefusal('badField');
  return { name, region: input.region?.trim().slice(0, 40) || 'riyadh-1', provider: input.provider?.trim().slice(0, 40) || 'vps', computerDomain };
};
/** the operators hear of every server that comes or goes, or stops taking computers */
const SERVER_NEWS = {
  add: ['A server was added from the admin panel', 'added the server'],
  enrol_token: ['The command for a new server was taken from the admin panel', 'took the command that sets up the server'],
  enrol: ['A server joined with the command from the admin panel', 'set up, with the command, the server'],
  draining: ['A server was stopped from taking new computers', 'stopped new computers going to the server'],
  removed: ['A server was removed from the admin panel', 'removed the server'],
} as const;

/** why this server can't take a new computer of this size now; null: it can */
export function serverRefusal(h: HostDetailLine, shape: CloudShape): FreeRefusal | null {
  if (h.state !== 'active') return new FreeRefusal('serverDraining', `${h.name} isn't taking new computers. Activate it first, or pick another server.`);
  if (!h.reachable) return new FreeRefusal('serverDown', `${h.name} isn't answering. Test it on the servers page, or pick another server.`);
  if (h.imagePresent === false) return new FreeRefusal('serverNoImage', `${h.name} doesn't have the Labib computer's image yet.`);
  if (!fitsServer(h, shape)) return tooBig(h.name, shape);
  if (h.computers !== null && h.maxComputers !== null && h.computers >= h.maxComputers) return new FreeRefusal('serverFull', `${h.name} is full (${h.computers} of ${h.maxComputers}). Pick another server.`);
  return null;
}
/** within the largest computer the server gives; what it doesn't say isn't held against it */
const fitsServer = (h: HostDetailLine, s: CloudShape): boolean => s.cpu <= (h.maxCpus ?? Infinity) && s.memory * 1024 <= (h.maxMemoryMb ?? Infinity) && s.disk <= (h.maxDiskGb ?? Infinity);
const tooBig = (name: string, s: CloudShape): FreeRefusal => new FreeRefusal('tooBig', `${name} doesn't give a computer as large as this plan's (${s.cpu} CPU, ${s.memory} GB memory, ${s.disk} GB disk). Pick a smaller plan or another server.`);

export class PanelService {
  /** wrong codes: five in ten minutes per operator, wherever they come from */
  private codeLimit: RateLimiter;
  constructor(private ctx: Ctx, private billing: BillingService, private auth: AuthService, private offsite?: OffsiteService) { this.codeLimit = new RateLimiter(5, 10 * MINUTE, ctx.clock); }

  get enabled(): boolean { return this.ctx.config.panelOperators.length > 0; }
  /** the server's own list first (PANEL_OPERATORS), then the staff an owner let in from the panel, who are never owners */
  private async listed(email: string): Promise<PanelOperator | undefined> {
    const id = email.trim().toLowerCase();
    const own = this.ctx.config.panelOperators.find((o) => o.email === id);
    if (own || !this.enabled) return own;
    const m = await this.ctx.repo.panelMembers.get(id);
    const role = PANEL_ROLES.find((r) => r === m?.role);
    return m && !m.removedAt && role && role !== 'owner' ? { email: m.id, role } : undefined;
  }
  /** this account runs the panel: it isn't suspended, deleted or given another email from there */
  async isOperator(a: Pick<AccountRow, 'email' | 'emailVerified'>): Promise<boolean> { return a.emailVerified && !!(await this.listed(a.email)); }

  /**
   * The operator behind a signed-in account, or null: the allow-list in the environment decides, with the staff an owner added. The list is of emails, so
   * the account must have proved its own: anyone can register a listed address that has no account yet.
   */
  async operatorOf(account: AccountRow, webSession: SessionRow): Promise<Operator | null> {
    const o = await this.mayEnter(account);
    return o && { email: o.email, role: o.role, account, webSession };
  }
  /** the same before there is a session: its password was right, and the authenticator comes next */
  async mayEnter(account: AccountRow): Promise<PanelOperator | null> {
    const o = await this.listed(account.email);
    if (o && !account.emailVerified) { this.ctx.log(`panel: account ${account.id} is listed as an operator but its email isn't confirmed: not let in`); return null; }
    return o && !account.deletedAt && !account.suspended ? o : null;
  }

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
    const op = await this.listed(email);
    if (!op) throw new Error(`${email} is not in PANEL_OPERATORS: add it to the server's settings first`);
    return this.makeAuthenticator(op.email, 'cli', !!o.replace);
  }
  /** the same for someone `listed` says is an operator; `by`: who asked for it */
  private async makeAuthenticator(email: string, by: string, replace: boolean, ip?: string): Promise<{ secret: string; uri: string }> {
    const op = { email };
    const had = await this.ctx.repo.panelOperators.one({ email: op.email });
    if (had && !replace) throw new Error(`${op.email} already has an authenticator. To replace it (the old one stops working): --replace`);
    const secret = newTotpSecret();
    const sealed = sealSecret(this.ctx.config.serverSecret, secret);
    // whoever held the old authenticator, or got in before there was one, is signed out of the panel
    await this.endPanelSessions(op.email);
    if (had) await this.ctx.repo.panelOperators.update(had.id, { secret: sealed, lastStep: -1, enrolledAt: this.ctx.clock() });
    else {
      try { await this.ctx.repo.panelOperators.insert({ id: newId('pop'), email: op.email, secret: sealed, lastStep: -1, enrolledAt: this.ctx.clock() }); } catch (e) {
        if (e instanceof UniqueViolation) throw new Error(`${op.email} was enrolled a moment ago by another run`);
        throw e;
      }
    }
    await this.audit(by, had ? 'operator.reenrol' : 'operator.enrol', { targetKind: 'operator', targetId: op.email, ip: ip ?? null });
    return { secret, uri: otpauthUri(op.email, secret) };
  }

  /**
   * A code the authenticator shows now, used up: at sign-in, and again before what can't be taken back (a refund, someone's
   * email, a place on the panel), so an unlocked computer isn't enough. A wrong code, a used one and an operator with no
   * authenticator all answer the same.
   */
  async takeCode(op: { email: string }, code: string, ip: string): Promise<void> {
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
    // only wrong codes count: a busy day's refunds never lock an operator out
    this.codeLimit.forget(op.email);
  }

  /* ------------------------------------------------------------ staff */

  async staff(): Promise<{ email: string; role: PanelRole; fixed: boolean; enrolled: boolean; password: boolean; addedBy: string | null; addedAt: number | null; lastSeenAt: number | null; /** the kinds of record their role can change: who a record can be given to */ writes: Kind[] }[]> {
    const members = (await this.ctx.repo.panelMembers.find({ removedAt: null })).filter((m) => !this.ctx.config.panelOperators.some((o) => o.email === m.id));
    const all = [...this.ctx.config.panelOperators.map((o) => ({ ...o, fixed: true, addedBy: null as string | null, addedAt: null as number | null })), ...members.map((m) => ({ email: m.id, role: m.role as PanelRole, fixed: false, addedBy: m.addedBy, addedAt: m.addedAt }))];
    return Promise.all(all.map(async (o) => {
      const account = await this.ctx.repo.accounts.one({ email: o.email });
      const last = (await this.ctx.repo.panelSessions.find({ email: o.email }, { orderBy: ['lastSeenAt', 'desc'], limit: 1 }))[0];
      return { ...o, writes: Object.keys(KINDS).filter(isKind).filter((k) => mayWrite(o.role, k)), enrolled: await this.enrolled(o.email), password: !!account && !!(await this.ctx.repo.passwords.get(account.id)), lastSeenAt: last?.lastSeenAt ?? null };
    }));
  }
  /** the addresses of the panel's own people, lower case: their accounts aren't customers' */
  private async staffEmails(): Promise<Set<string>> {
    const added = this.enabled ? await this.ctx.repo.panelMembers.find({ removedAt: null }) : [];
    return new Set([...this.ctx.config.panelOperators.map((o) => o.email), ...added.map((m) => m.id)].map((e) => e.toLowerCase()));
  }
  private async endPanelSessions(email: string): Promise<void> {
    for (const s of await this.ctx.repo.panelSessions.find({ email, revokedAt: null })) await this.ctx.repo.panelSessions.update(s.id, { revokedAt: this.ctx.clock() });
  }
  /**
   * Let a member of staff into the panel, or change what they may do. They need a Labib account with a confirmed email; the
   * key of their authenticator is given back once, for the owner to hand over. Nobody becomes an owner this way.
   */
  async addStaff(op: Operator, o: { email: string; role: Exclude<PanelRole, 'owner'>; code: string; ip: string }): Promise<{ email: string; role: PanelRole; secret?: string; uri?: string }> {
    if (!can(op.role, 'staff')) throw new PanelRefusal('readOnly', 403);
    const email = o.email.trim().toLowerCase();
    if (this.ctx.config.panelOperators.some((x) => x.email === email)) throw new PanelRefusal('staffListed', 409);
    const account = await this.ctx.repo.accounts.one({ email });
    if (!account || account.deletedAt || account.suspended || !account.emailVerified) throw new PanelRefusal('staffNoAccount', 409);
    const had = await this.ctx.repo.panelMembers.get(email);
    if (had && !had.removedAt && had.role === o.role) throw new PanelRefusal('staffTwice', 409);
    await this.takeCode(op, o.code, o.ip);
    const now = this.ctx.clock(), row = { role: o.role, addedBy: op.email, addedAt: now, removedAt: null };
    const change = had && !had.removedAt;
    if (had) await this.ctx.repo.panelMembers.update(email, row); else await this.ctx.repo.panelMembers.insert({ id: email, ...row });
    // what their new role can't change is nobody's now, so it shows as such
    for (const r of await this.ctx.repo.opsRecords.find({ assignee: email, closedAt: null })) if (isKind(r.kind) && !mayWrite(o.role, r.kind)) await this.ctx.repo.opsRecords.update(r.id, { assignee: null });
    await this.audit(op.email, change ? 'staff.role' : 'staff.add', { targetKind: 'operator', targetId: email, detail: { role: o.role, ...(change ? { from: had.role } : {}) }, ip: o.ip });
    this.ctx.log(`panel: ${op.email} ${change ? 'changed the role of' : 'added'} a member of staff (${o.role})`);
    if (change) return { email, role: o.role };
    // someone who was here before starts with a new authenticator: the old one may be on a phone they gave back
    return { email, role: o.role, ...(await this.makeAuthenticator(email, op.email, true, o.ip)) };
  }
  async removeStaff(op: Operator, rawEmail: string, o: { code: string; ip: string }): Promise<void> {
    if (!can(op.role, 'staff')) throw new PanelRefusal('readOnly', 403);
    const email = rawEmail.trim().toLowerCase();
    if (this.ctx.config.panelOperators.some((x) => x.email === email)) throw new PanelRefusal('staffListed', 409);
    const m = await this.ctx.repo.panelMembers.get(email);
    if (!m || m.removedAt) throw new PanelRefusal('staffNone', 404);
    await this.takeCode(op, o.code, o.ip);
    await this.ctx.repo.panelMembers.update(email, { removedAt: this.ctx.clock() });
    await this.endPanelSessions(email);
    await this.ctx.repo.panelOperators.deleteWhere({ email });
    // what was theirs to do is nobody's now, so it shows as such
    for (const r of await this.ctx.repo.opsRecords.find({ assignee: email, closedAt: null })) await this.ctx.repo.opsRecords.update(r.id, { assignee: null });
    await this.audit(op.email, 'staff.remove', { targetKind: 'operator', targetId: email, ip: o.ip });
  }
  /** a new authenticator for a member of staff who lost theirs */
  async renewStaff(op: Operator, rawEmail: string, o: { code: string; ip: string }): Promise<{ email: string; secret: string; uri: string }> {
    if (!can(op.role, 'staff')) throw new PanelRefusal('readOnly', 403);
    const email = rawEmail.trim().toLowerCase();
    if (this.ctx.config.panelOperators.some((x) => x.email === email)) throw new PanelRefusal('staffListed', 409);
    if (!(await this.listed(email))) throw new PanelRefusal('staffNone', 404);
    await this.takeCode(op, o.code, o.ip);
    return { email, ...(await this.makeAuthenticator(email, op.email, true, o.ip)) };
  }

  /** check the code and open a panel session */
  async verify(op: Operator, code: string, ip: string): Promise<{ token: string }> {
    await this.takeCode(op, code, ip);
    const token = newToken('ps');
    const now = this.ctx.clock();
    await this.ctx.repo.panelSessions.insert({ id: sha256hex(token), email: op.email, accountId: op.account.id, webSessionId: op.webSession.id, createdAt: now, expiresAt: now + PANEL_SESSION_MS, lastSeenAt: now, revokedAt: null });
    await this.audit(op.email, 'sign_in', { targetKind: 'operator', targetId: op.email, ip });
    return { token };
  }

  /** the panel session a token names, if it is this operator's, on this account session, not ended, not idle too long, and they have an authenticator */
  async session(op: Operator, token: string | undefined): Promise<PanelSessionRow | null> {
    if (!token?.startsWith('ps_')) return null;
    const s = await this.ctx.repo.panelSessions.get(sha256hex(token));
    const now = this.ctx.clock();
    if (!s || s.revokedAt || s.expiresAt <= now || now - s.lastSeenAt > PANEL_IDLE_MS) return null;
    if (s.accountId !== op.account.id || s.email !== op.email || s.webSessionId !== op.webSession.id) return null;
    if (!(await this.enrolled(op.email))) return null;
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
    const emails = [...await this.staffEmails()];
    const staff = emails.length ? await r.accounts.find({ email: { in: emails }, deletedAt: null }) : [];
    const own = new Set(staff.map((a) => a.id));
    const subs = (await r.subscriptions.find({ status: { in: ['active', 'past_due'] } })).filter((s) => !(s.ownerKind === 'account' && own.has(s.ownerId)));
    const pay = subs.filter((s) => paying(s, now));
    // at what each plan is really charged: an offer's price while it holds, never the list price in its place
    const offers = await this.offersFor(pay);
    const monthlyHalalas = pay.reduce((sum, s) => sum + planCell(s, now, offers)!.monthlyHalalas, 0);
    const recent = await r.payments.find({ status: 'approved', createdAt: { gte: now - 30 * DAY } });
    const computers = await r.computers.find({ deletedAt: null });
    return {
      customers: await r.accounts.count({ deletedAt: null }) - staff.length, newCustomers30: await r.accounts.count({ deletedAt: null, createdAt: { gte: now - 30 * DAY } }) - staff.filter((a) => a.createdAt >= now - 30 * DAY).length,
      staffAccounts: staff.length,
      suspended: await r.accounts.count({ deletedAt: null, suspended: true }),
      payingCustomers: pay.length, freePlans: subs.filter((s) => s.status === 'active' && !!s.free).length, trials: subs.filter((s) => s.status === 'active' && !s.free && !paying(s, now)).length, pastDue: subs.filter((s) => s.status === 'past_due').length,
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

  /**
   * The customers, newest first, a page at a time: all of them, or one list (`show`), of those `q` means. It means the ones
   * whose email, name or id holds it, whose order or computer it names, and the people of a team it names. `counts`: how
   * many of those each list has. One pass over the accounts: the table has no text search, and doesn't need one yet.
   */
  async customers(q = '', o: { show?: CustomerShow; before?: string | undefined } = {}): Promise<{ rows: CustomerLine[]; more: boolean; next: string | null; counts: Record<CustomerShow, number> }> {
    const now = this.ctx.clock();
    const text = q.trim().slice(0, 120);
    const needle = text.toLowerCase();
    const theirOwn = (a: AccountRow): boolean => !text || a.id === text || a.email.toLowerCase().includes(needle) || (a.name ?? '').toLowerCase().includes(needle);
    const [accounts, subRows, staff, via] = await Promise.all([this.ctx.repo.accounts.find({}), this.ctx.repo.subscriptions.find({ ownerKind: 'account' }), this.staffEmails(), this.foundBy(text)]);
    const subs = new Map(subRows.map((s) => [s.ownerId, s]));
    const counts = Object.fromEntries(CUSTOMER_SHOWS.map((k) => [k, 0])) as Record<CustomerShow, number>;
    const show = o.show ?? 'all';
    const listed = accounts.filter((a) => {
      if (!theirOwn(a) && !via.has(a.id)) return false;
      const on = showsOf(a, subs.get(a.id), now);
      for (const k of on) counts[k] += 1;
      return on.includes(show);
    }).sort(newestFirst);
    const end = /^(\d+)\.(.+)$/.exec(o.before ?? '');
    const rest = end ? listed.filter((a) => newestFirst({ createdAt: Number(end[1]), id: end[2]! }, a) < 0) : listed;
    const page = rest.slice(0, LIST_LIMIT);
    const offers = await this.offersFor(page.map((a) => subs.get(a.id)));
    const more = rest.length > LIST_LIMIT;
    return {
      more, next: more ? cursorOf(page[page.length - 1]!) : null, counts,
      rows: page.map((a) => ({ ...this.line(a, subs.get(a.id), now, offers, staff), ...(theirOwn(a) ? {} : { via: via.get(a.id)! }) })),
    };
  }

  private line(a: AccountRow, s: SubscriptionRow | undefined, now: number, offers: Offers, staff: Set<string>): CustomerLine {
    return { id: a.id, email: a.email, name: a.name, createdAt: a.createdAt, suspended: a.suspended, deleted: !!a.deletedAt, emailVerified: a.emailVerified, plan: planCell(s, now, offers), status: a.suspended ? 'suspended' : accountStatus(s, undefined, a), staff: staff.has(a.email.toLowerCase()) };
  }

  /** the accounts a search means without naming them: whose order it is, whose computer, who is on a team */
  private async foundBy(q: string): Promise<Map<string, FoundBy>> {
    const out = new Map<string, FoundBy>();
    if (!q) return out;
    const r = this.ctx.repo;
    const membersOf = async (ids: string[]) => (ids.length ? r.teamMembers.find({ teamId: { in: ids } }) : []);
    const order = await r.payments.get(q);
    if (order) out.set(order.accountId, { kind: 'order', text: order.id });
    const c = await r.computers.get(q);
    if (c) for (const id of c.ownerKind === 'account' ? [c.ownerId] : (await membersOf([c.ownerId])).map((m) => m.accountId)) out.set(id, { kind: 'computer', text: c.id });
    const needle = q.toLowerCase();
    const names = new Map((await r.teams.find({ deletedAt: null })).filter((t) => t.id === q || t.name.toLowerCase().includes(needle)).map((t) => [t.id, t.name]));
    for (const m of await membersOf([...names.keys()])) if (!out.has(m.accountId)) out.set(m.accountId, { kind: 'team', text: names.get(m.teamId)! });
    return out;
  }

  async customer(id: string): Promise<{
    line: CustomerLine; phone: string | null; locale: string | null; timeZone: string | null; emailVerified: boolean; devices: number;
    computer: ComputerCell | null; teams: { id: string; name: string; role: 'admin' | 'member' }[]; payments: PaymentLine[]; history: AuditLine[]; isOperator: boolean; staff: boolean;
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
    const line = this.line(a, s, now, await this.offersFor([s]), await this.staffEmails());
    return {
      line, staff: line.staff,
      phone: a.phone, locale: a.locale, timeZone: a.timeZone, emailVerified: a.emailVerified,
      devices: await r.sessions.count({ accountId: a.id, revokedAt: null, expiresAt: { gt: now } }),
      computer: computerCell(await r.computers.one({ ownerKind: 'account', ownerId: a.id })),
      teams,
      payments: await this.paymentLines(await r.payments.find({ accountId: a.id }, { orderBy: ['createdAt', 'desc'], limit: 50 })),
      history: await this.named(await r.panelAudit.find({ targetId: a.id }, { orderBy: ['at', 'desc'], limit: 50 })),
      isOperator: await this.isOperator(a),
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
      refundedHalalas: p.meta.refund?.amountHalalas ?? 0, notApplied: !!p.meta.notApplied && !p.meta.notApplied.handled && !p.meta.refund, handled: !!p.meta.notApplied?.handled, plan: p.meta.change?.plan ?? p.meta.plan ?? null,
    }));
  }
  /** what the backend recorded, newest first; `before` (a time) pages back */
  async payments(before?: number): Promise<{ rows: PaymentLine[]; next: number | null }> {
    const rows = await this.ctx.repo.payments.find(before ? { createdAt: { lt: before } } : {}, { orderBy: ['createdAt', 'desc'], limit: LIST_LIMIT + 1 });
    const page = rows.slice(0, LIST_LIMIT);
    return { rows: await this.paymentLines(page), next: rows.length > LIST_LIMIT ? page[page.length - 1]!.createdAt : null };
  }

  /** Probe a hostd `/v1/info` endpoint with a Bearer token; returns parsed telemetry or `{ reachable: false, error }`. */
  async probeHost(url: string, token: string): Promise<{
    reachable: boolean; computers: number | null; running: number | null; maxComputers: number | null; memAvailableMb: number | null; image: string | null; imagePresent: boolean | null; maxCpus: number | null; maxMemoryMb: number | null; maxDiskGb: number | null; /** null: an older hostd, which doesn't say */ diskFreeMb: number | null; /** a system update waits for a restart; null: it doesn't say */ rebootRequired: boolean | null; /** the computers there that ran out of memory and were started again */ memoryRestarts: { id: string; at: number }[]; error?: string;
  }> {
    const f = this.ctx.hostFetch ?? ((i, init) => fetch(i, init));
    const base = url.replace(/\/+$/, '');
    const down = (error: string) => ({ reachable: false, computers: null, running: null, maxComputers: null, memAvailableMb: null, image: null, imagePresent: null, maxCpus: null, maxMemoryMb: null, maxDiskGb: null, diskFreeMb: null, rebootRequired: null, memoryRestarts: [], error });
    try {
      const res = await f(`${base}/v1/info`, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' }, signal: AbortSignal.timeout(HOST_TIMEOUT_MS) });
      if (!res.ok) return down(`HTTP ${res.status}`);
      const j = (await res.json()) as Record<string, unknown>;
      const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
      return {
        reachable: true, computers: num(j.computers), running: num(j.running), maxComputers: num(j.maxComputers), memAvailableMb: num(j.memAvailableMb),
        image: typeof j.image === 'string' ? j.image.slice(0, 200) : null, imagePresent: typeof j.imagePresent === 'boolean' ? j.imagePresent : null,
        maxCpus: num(j.maxCpus), maxMemoryMb: num(j.maxMemoryMb), maxDiskGb: num(j.maxDiskGb), diskFreeMb: num(j.diskFreeMb),
        rebootRequired: typeof j.rebootRequired === 'boolean' ? j.rebootRequired : null,
        memoryRestarts: (Array.isArray(j.memoryRestarts) ? j.memoryRestarts.slice(0, 200) as unknown[] : []).flatMap((x) => {
          const r = x as { id?: unknown; at?: unknown } | null, at = num(r?.at);
          return typeof r?.id === 'string' && /^[a-z0-9]{1,40}$/.test(r.id) && at !== null && at > 0 ? [{ id: r.id, at }] : [];
        }),
      };
    } catch (e) {
      return down(e instanceof Error ? e.message : String(e));
    }
  }

  /** All known compute hosts (Postgres rows + any COMPUTE_HOSTS env entries not yet seeded). */
  private async listComputeHosts(): Promise<Array<{ name: string; url: string; token: string; state: ComputeHostRow['state']; region: string; provider: string; computerDomain: string; createdAt?: number; createdBy?: string }>> {
    const rows = await this.ctx.repo.computeHosts.find({}, { orderBy: ['createdAt', 'asc'] });
    const out: Array<{ name: string; url: string; token: string; state: ComputeHostRow['state']; region: string; provider: string; computerDomain: string; createdAt?: number; createdBy?: string }> = [];
    const seen = new Set<string>();
    for (const r of rows) {
      if (r.state === 'removed') continue;
      seen.add(r.id);
      const tok = openSecret(this.ctx.config.serverSecret, r.token);
      if (!tok) continue;
      out.push({ name: r.id, url: r.url, token: tok, state: r.state, region: r.region, provider: r.provider, computerDomain: r.computerDomain, createdAt: r.createdAt, createdBy: r.createdBy });
    }
    for (const h of this.ctx.config.computeHosts) {
      if (seen.has(h.name) || rows.some((r) => r.id === h.name)) continue;
      out.push({ name: h.name, url: h.url, token: h.token, state: 'active', region: 'riyadh-1', provider: 'vps', computerDomain: h.name === 'host1' ? 'c.labib.bot' : `${h.name}.c.labib.bot`, createdBy: 'env' });
    }
    return out;
  }

  /** what a server's line says of its computers' copies off it; nothing where no store is set up */
  private async copies(): Promise<(host: string) => Pick<HostDetailLine, 'offsite'>> {
    if (!this.offsite?.on) return () => ({});
    const all = await this.offsite.states();
    return (host) => {
      const there = all.filter((x) => x.host === host);
      const made = there.flatMap((x) => (x.backupAt === null ? [] : [x.backupAt]));
      return { offsite: { of: there.length, good: there.filter((x) => x.backupAt !== null && !x.late).length, oldest: made.length ? Math.min(...made) : null } };
    };
  }

  /** Detailed server records for the web Technical Admin Console (`/v1/admin/servers`). */
  async hostDetails(): Promise<HostDetailLine[]> {
    const computers = await this.ctx.repo.computers.find({ deletedAt: null });
    const list = await this.listComputeHosts();
    const copies = await this.copies();
    return Promise.all(list.map(async (h): Promise<HostDetailLine> => {
      const placed = computers.filter((c) => c.state !== 'deleted' && hostOf(c.providerId) === h.name).length;
      const p = await this.probeHost(h.url, h.token);
      return {
        name: h.name, url: h.url, state: h.state, region: h.region, provider: h.provider, computerDomain: h.computerDomain,
        reachable: p.reachable, computers: p.computers, running: p.running, maxComputers: p.maxComputers, memAvailableMb: p.memAvailableMb,
        image: p.image, imagePresent: p.imagePresent, maxCpus: p.maxCpus, maxMemoryMb: p.maxMemoryMb, maxDiskGb: p.maxDiskGb, diskFreeMb: p.diskFreeMb, ...copies(h.name), placed, ...(h.createdAt ? { createdAt: h.createdAt } : {}), ...(h.createdBy ? { createdBy: h.createdBy } : {}),
      };
    }));
  }

  /** each host's own word on its health (hostd `GET /v1/info`), beside how many computers this database places on it */
  async hosts(): Promise<HostLine[]> {
    return (await this.hostDetails()).map(({ name, reachable, computers, running, maxComputers, memAvailableMb, image, imagePresent, placed }) => ({
      name, reachable, computers, running, maxComputers, memAvailableMb, image, imagePresent, placed,
    }));
  }

  /**
   * The server of this name as it stands: its row, or one COMPUTE_HOSTS names that has no row yet (`stored` false). A
   * removed one is none: only adding it again, which is the owner's, brings it back.
   */
  private async server(name: string): Promise<{ row: ComputeHostRow; stored: boolean } | null> {
    const row = await this.ctx.repo.computeHosts.get(name);
    if (row) return row.state === 'removed' ? null : { row, stored: true };
    const h = this.ctx.config.computeHosts.find((x) => x.name === name);
    return h ? {
      stored: false,
      row: { id: h.name, url: h.url, token: sealSecret(this.ctx.config.serverSecret, h.token), state: 'active', region: 'riyadh-1', provider: 'vps', computerDomain: h.name === 'host1' ? 'c.labib.bot' : `${h.name}.c.labib.bot`, createdAt: this.ctx.clock(), createdBy: 'env' },
    } : null;
  }

  /** write a server that joins, over the row of a removed one of its name */
  private async saveServer(row: ComputeHostRow): Promise<void> {
    const { id, ...rest } = row;
    if (await this.ctx.repo.computeHosts.get(id)) await this.ctx.repo.computeHosts.update(id, rest);
    else await this.ctx.repo.computeHosts.insert(row);
  }

  /** an alert carries no address (alerts.ts), so who is the part before the @; the panel's log has it whole */
  private tellServer(what: keyof typeof SERVER_NEWS, name: string, by: string): void {
    const [title, did] = SERVER_NEWS[what];
    void this.ctx.alerts.event(`server.${what}:${name}`, title, { key: String(this.ctx.clock()), text: `${by.split('@')[0]} ${did} ${name}` });
  }

  /**
   * Add a server that runs labib-hostd. It takes new computers only if it answers now: one saved without an answer
   * (`skipProbe`) waits until somebody activates it. The authenticator's code is taken last.
   */
  async addServer(op: Operator, input: {
    name: string; url: string; token: string; region?: string | undefined; provider?: string | undefined; computerDomain?: string | undefined; skipProbe?: boolean | undefined; code: string; ip: string;
  }): Promise<{ host: HostDetailLine; probeError?: string }> {
    if (!can(op.role, 'hosts')) throw new PanelRefusal('hostOwner', 403);
    const { name, region, provider, computerDomain } = serverFields(input);
    const url = input.url.trim().replace(/\/+$/, '');
    if (!serverUrlOk(url, this.ctx.config.production)) throw new PanelRefusal('hostHttps');
    const token = input.token.trim();
    if (token.length < 32) throw new PanelRefusal('hostToken');
    if (await this.server(name)) throw new PanelRefusal('hostTwice', 409);
    const probe = await this.probeHost(url, token);
    if (!probe.reachable && !input.skipProbe) throw new PanelRefusal('hostSilent', 409);
    await this.takeCode(op, input.code, input.ip);

    const now = this.ctx.clock();
    const state = probe.reachable ? 'active' : 'draining';
    await this.saveServer({ id: name, url, token: sealSecret(this.ctx.config.serverSecret, token), state, region, provider, computerDomain, createdAt: now, createdBy: op.email });
    await this.audit(op.email, 'server.add', { targetKind: 'operator', targetId: name, detail: { url, region, provider, computerDomain, reachable: probe.reachable, state }, ip: input.ip });
    this.ctx.log(`panel: ${op.email} added server ${name} (${url}, reachable=${probe.reachable})`);
    this.tellServer('add', name, op.email);
    return {
      host: {
        name, url, state, region, provider, computerDomain,
        reachable: probe.reachable, computers: probe.computers, running: probe.running, maxComputers: probe.maxComputers, memAvailableMb: probe.memAvailableMb,
        image: probe.image, imagePresent: probe.imagePresent, maxCpus: probe.maxCpus, maxMemoryMb: probe.maxMemoryMb, maxDiskGb: probe.maxDiskGb, diskFreeMb: probe.diskFreeMb, placed: 0, createdAt: now, createdBy: op.email,
      },
      ...(probe.error ? { probeError: probe.error } : {}),
    };
  }

  /**
   * Stop a server taking new computers, let it take them again (it must answer now), or remove it for good, which is the
   * owner's, says why and takes a code. `confirm`: the server's name, typed, always.
   */
  async setServerState(op: Operator, name: string, state: ComputeHostRow['state'], o: { confirm: string; reason?: string | undefined; code?: string; ip: string }): Promise<void> {
    if (!can(op.role, 'servers')) throw new PanelRefusal('readOnly', 403);
    const removing = state === 'removed';
    if (removing && !can(op.role, 'hosts')) throw new PanelRefusal('hostOwner', 403);
    const id = name.trim().toLowerCase();
    const found = await this.server(id);
    if (!found) throw new PanelRefusal('hostNone', 404);
    const answers = async (): Promise<boolean> => {
      const token = openSecret(this.ctx.config.serverSecret, found.row.token);
      return !!token && (await this.probeHost(found.row.url, token)).reachable;
    };
    if (state === 'active' && !(await answers())) throw new PanelRefusal('hostSilent', 409);
    if (removing) await this.mayRemove(id, answers);
    const reason = removing ? (o.reason ?? '').trim() : '';
    if (removing && (reason.length < 3 || reason.length > 500)) throw new PanelRefusal('reasonNeeded');
    if (o.confirm.trim().toLowerCase() !== id) throw new PanelRefusal('confirmMismatch');
    if (removing) await this.takeCode(op, o.code ?? '', o.ip);

    if (!found.stored) await this.ctx.repo.computeHosts.insert(found.row);
    await this.ctx.repo.computeHosts.update(id, { state });
    await this.audit(op.email, `server.${state}`, { targetKind: 'operator', targetId: id, detail: { from: found.row.state, to: state, ...(removing ? { reason } : {}) }, ip: o.ip });
    this.ctx.log(`panel: ${op.email} set server ${id} to ${state}`);
    if (removing || (state === 'draining' && found.row.state === 'active')) this.tellServer(removing ? 'removed' : 'draining', id, op.email);
  }

  /** nothing of anyone's is on it or on its way, and another server still takes new computers */
  private async mayRemove(id: string, answers: () => Promise<boolean>): Promise<void> {
    const computers = await this.ctx.repo.computers.find({ deletedAt: null });
    if (computers.some((c) => c.state !== 'deleted' && hostOf(c.providerId) === id)) throw new PanelRefusal('hostBusy', 409);
    // a move under way there needs it, and so does a copy that is still kept; one that no longer answers may go all the same
    const moves = await this.ctx.repo.moves.find({});
    if (moves.some((m) => m.live && (m.fromHost === id || m.toHost === id))) throw new PanelRefusal('hostMoving', 409);
    if (moves.some((m) => m.copy === 'kept' && hostOf(m.leftId) === id) && (await answers())) throw new PanelRefusal('hostCopies', 409);
    if (!(await this.listComputeHosts()).some((h) => h.name !== id && h.state === 'active')) throw new PanelRefusal('hostLast', 409);
  }

  /** Test connectivity to an existing server by name. */
  async testServer(op: Operator, name: string): Promise<HostDetailLine> {
    if (!can(op.role, 'servers')) throw new PanelRefusal('readOnly', 403);
    const id = name.trim().toLowerCase();
    const list = await this.listComputeHosts();
    const h = list.find((x) => x.name === id);
    if (!h) throw new PanelRefusal('hostNone', 404);
    const computers = await this.ctx.repo.computers.find({ deletedAt: null });
    const copies = await this.copies();
    const placed = computers.filter((c) => c.state !== 'deleted' && hostOf(c.providerId) === h.name).length;
    const p = await this.probeHost(h.url, h.token);
    return {
      name: h.name, url: h.url, state: h.state, region: h.region, provider: h.provider, computerDomain: h.computerDomain,
      reachable: p.reachable, computers: p.computers, running: p.running, maxComputers: p.maxComputers, memAvailableMb: p.memAvailableMb,
      image: p.image, imagePresent: p.imagePresent, maxCpus: p.maxCpus, maxMemoryMb: p.maxMemoryMb, maxDiskGb: p.maxDiskGb, diskFreeMb: p.diskFreeMb, ...copies(h.name), placed, ...(h.createdAt ? { createdAt: h.createdAt } : {}), ...(h.createdBy ? { createdBy: h.createdBy } : {}),
    };
  }

  /** Issue a 15-minute single-use enrollment token for one-command VPS setup (`enrol.sh`). The code is taken last. */
  async createEnrolToken(op: Operator, input: { name: string; region?: string | undefined; provider?: string | undefined; computerDomain?: string | undefined; code: string; ip: string }): Promise<{
    token: string; hostName: string; computerDomain: string; expiresAt: number; command: string;
  }> {
    if (!can(op.role, 'hosts')) throw new PanelRefusal('hostOwner', 403);
    const { name: hostName, region, provider, computerDomain } = serverFields(input);
    if (await this.server(hostName)) throw new PanelRefusal('hostTwice', 409);
    await this.takeCode(op, input.code, input.ip);
    const token = newToken('enrol');
    const now = this.ctx.clock();
    const expiresAt = now + 15 * MINUTE;
    await this.ctx.repo.hostEnrolTokens.insert({
      id: sha256hex(token), hostName, region, provider, computerDomain, createdAt: now, expiresAt, usedAt: null, createdBy: op.email,
    });
    await this.audit(op.email, 'server.enrol_token', { targetKind: 'operator', targetId: hostName, detail: { region, provider, computerDomain }, ip: input.ip });
    this.tellServer('enrol_token', hostName, op.email);
    const apiBase = this.ctx.config.publicUrl;
    const command = `curl -fsSL ${apiBase}/enrol.sh | sudo LABIB_ENROL=${token} LABIB_HOST_NAME=${hostName} LABIB_COMPUTER_DOMAIN=${computerDomain} bash`;
    return { token, hostName, computerDomain, expiresAt, command };
  }

  /**
   * Complete a VPS self-enrollment started by `enrol.sh` (unauthenticated except by the single-use 15-minute token): https
   * only, even outside production, and it joins only if it answers with the token it sent.
   */
  async completeEnrol(input: { enrolToken: string; url: string; token: string; ip?: string }): Promise<{ host: string; reachable: boolean }> {
    const hash = sha256hex(input.enrolToken.trim());
    const row = await this.ctx.repo.hostEnrolTokens.get(hash);
    const now = this.ctx.clock();
    if (!row || row.usedAt || row.expiresAt <= now) throw new Error('Enrollment token is invalid or expired.');
    const url = input.url.trim().replace(/\/+$/, '');
    if (!serverUrlOk(url, true)) throw new PanelRefusal('hostHttps');
    const hostToken = input.token.trim();
    if (hostToken.length < 32) throw new PanelRefusal('hostToken');
    const probe = await this.probeHost(url, hostToken);
    if (!probe.reachable) throw new PanelRefusal('hostSilent', 409);
    // a server of this name added since the command was taken isn't written over
    if (await this.server(row.hostName)) throw new PanelRefusal('hostTwice', 409);
    await this.ctx.repo.hostEnrolTokens.update(hash, { usedAt: now });
    await this.saveServer({ id: row.hostName, url, token: sealSecret(this.ctx.config.serverSecret, hostToken), state: 'active', region: row.region, provider: row.provider, computerDomain: row.computerDomain, createdAt: now, createdBy: row.createdBy });
    await this.audit(row.createdBy, 'server.enrol', { targetKind: 'operator', targetId: row.hostName, detail: { url, region: row.region, provider: row.provider, computerDomain: row.computerDomain }, ip: input.ip ?? null });
    this.ctx.log(`panel: enrolled server ${row.hostName} (${url}) via enrol token`);
    this.tellServer('enrol', row.hostName, row.createdBy);
    return { host: row.hostName, reachable: true };
  }

  async auditLog(): Promise<AuditLine[]> { return this.named(await this.ctx.repo.panelAudit.find({}, { orderBy: ['at', 'desc'], limit: 200 })); }

  /** the log keeps ids, which tell a reader nothing: each row with its target's name, where it still has one */
  private async named(rows: PanelAuditRow[]): Promise<AuditLine[]> {
    const r = this.ctx.repo;
    const ids = (kind: PanelAuditRow['targetKind']): string[] => [...new Set(rows.flatMap((x) => (x.targetKind === kind && x.targetId ? [x.targetId] : [])))];
    const computers = ids('computer').length ? await r.computers.find({ id: { in: ids('computer') } }) : [];
    const owners = (kind: ComputerRow['ownerKind']): string[] => computers.filter((c) => c.ownerKind === kind).map((c) => c.ownerId);
    const people = [...ids('account'), ...owners('account')], teamIds = [...ids('team'), ...owners('team')];
    // (a closed account's address and a deleted team's name are gone)
    const emails = new Map((people.length ? await r.accounts.find({ id: { in: people }, deletedAt: null }) : []).map((a) => [a.id, a.email]));
    const teams = new Map((teamIds.length ? await r.teams.find({ id: { in: teamIds }, deletedAt: null }) : []).map((t) => [t.id, t.name]));
    const names: Partial<Record<NonNullable<PanelAuditRow['targetKind']>, Map<string, string | undefined>>> = {
      account: emails, team: teams,
      computer: new Map(computers.map((c) => [c.id, (c.ownerKind === 'account' ? emails : teams).get(c.ownerId)])),
      record: new Map((ids('record').length ? await r.opsRecords.find({ id: { in: ids('record') } }) : []).map((x) => [x.id, x.ref])),
      // a member of staff's email, or a server's name: the id is the name
      operator: new Map(ids('operator').map((x) => [x, x])),
    };
    return rows.map((x) => ({ ...x, targetName: (x.targetKind && x.targetId ? names[x.targetKind]?.get(x.targetId) : null) ?? null }));
  }

  /* ------------------------------------------------------------ free plans */

  /**
   * Give someone a cloud computer for nothing, on the server the owner picks: no checkout, no card, never charged. Someone
   * with no account gets one, with the link that sets its password for the owner to pass on. Everything is checked before
   * anything is written, so a refusal leaves no half-made account. A computer already made stays on its server (moving it is
   * its own act: services/moves.ts). An email somebody registered but never proved is refused: it may not be the person the owner
   * means (their customer page still gives it, by account); a person who pays for a plan needs `replacePaid`, since their card stops being charged.
   */
  async giveFree(op: Operator, o: GiveFree): Promise<{ accountId: string; email: string; created: boolean; server: string | null; computerId: string; passwordLink?: { url: string } }> {
    if (!can(op.role, 'free')) throw new FreeRefusal('readOnly', 'Your role is view only.', 403);
    const plan = PERSONAL_ORDER.find((p): p is CloudPlanId => p === o.plan);
    if (!plan) throw new FreeRefusal('badPlan', `Pick one of the personal plans: ${PERSONAL_ORDER.join(', ')}.`, 400);
    const now = this.ctx.clock();
    const until = o.until ?? null;
    if (until !== null && (until <= now || until > now + FREE_MAX_MS)) throw new FreeRefusal('badDate', 'Pick an end date after today, within three years.', 400);
    const shape = PLANS[plan].shape;
    const found = o.accountId ? await this.ctx.repo.accounts.get(o.accountId) : await this.auth.findByEmail(o.email ?? '');
    if (o.accountId && !found) throw new FreeRefusal('noCustomer', 'No such customer.', 404);
    if (found?.deletedAt) throw new FreeRefusal('closed', 'That account was closed.');
    if (found && !o.accountId && !found.emailVerified && (await this.ctx.repo.passwords.get(found.id))) throw new FreeRefusal('unverified', 'Someone made an account with this email but never confirmed it, so it may not be them. Ask them to confirm their email first, or give it from their customer page if you are sure.');
    if (found?.suspended) throw new FreeRefusal('suspended', 'That account is suspended. Lift the suspension first.');

    const owner: Owner | null = found ? { kind: 'account', id: found.id } : null;
    const had = owner ? await subOf(this.ctx, owner) : undefined;
    const pays = !!had && !had.free && ['active', 'past_due', 'on_hold'].includes(had.status);
    if (pays && !o.replacePaid) throw new FreeRefusal('paysAlready', 'They pay for a plan now. Confirm that it becomes free: their card stops being charged, and what they paid isn’t refunded.');

    const c = owner ? await computerOf(this.ctx, owner) : undefined;
    // one that never got a machine is made afresh, wherever the owner says now
    const kept = c && c.state !== 'deleted' && !(c.state === 'failed' && !c.providerId) ? c : undefined;
    const want = o.server?.trim().toLowerCase() || null;
    const hosts = await this.hostDetails();
    let server: string | null;
    if (kept) {
      if (kept.state === 'provisioning') throw new FreeRefusal('settingUp', 'Their computer is being set up right now. Try again in a few minutes.');
      if (kept.state === 'failed') throw new FreeRefusal('setupFailed', 'Setting up their computer didn’t finish, and part of it is still on its server. That needs fixing first.');
      server = hostOf(kept.providerId);
      if (want && want !== server) throw new FreeRefusal('elsewhere', `Their computer is on ${server ?? 'another provider'}, and a plan doesn’t move it. Move it under Servers first, or pick that server.`);
      const h = hosts.find((x) => x.name === server);
      if (h && !fitsServer(h, shape)) throw tooBig(h.name, shape);
    } else {
      if (!want) throw new FreeRefusal('pickServer', 'Pick the server for their computer.', 400);
      const h = hosts.find((x) => x.name === want);
      if (!h) throw new FreeRefusal('noServer', `There is no server called ${want}.`, 404);
      const no = serverRefusal(h, shape);
      if (no) throw no;
      server = h.name;
    }

    const account = found ?? await this.auth.makeAccount(o.email ?? '', o.name);
    const r = await this.billing.giveFree(account.id, { plan, until, by: op.email, host: server });
    await this.audit(op.email, 'customer.free', { targetKind: 'account', targetId: account.id, detail: { plan, server, until, ...(found ? {} : { newAccount: true }), ...(pays ? { replacedPaid: had!.plan } : {}) }, ip: o.ip ?? null });
    this.ctx.log(`panel: ${op.email} gave ${account.id} a free ${plan} plan on ${server ?? 'its own server'}`);
    return { accountId: account.id, email: account.email, created: !found, server, computerId: r.computer.id, /* where its person signs in, with a code sent to that email */ ...(found ? {} : { passwordLink: { url: `${this.ctx.config.publicUrl}/sign-in` } }) };
  }

  /** end a free plan now: the computer stops, its files are kept as after any plan's end, and giving it again brings it back */
  async endFree(op: Operator, accountId: string, ip?: string): Promise<{ keptDays: number }> {
    if (!can(op.role, 'free')) throw new FreeRefusal('readOnly', 'Your role is view only.', 403);
    if (!(await this.billing.endFree(accountId))) throw new FreeRefusal('notFree', 'They have no free plan to end.');
    await this.audit(op.email, 'customer.free_end', { targetKind: 'account', targetId: accountId, ip: ip ?? null });
    this.ctx.log(`panel: ${op.email} ended the free plan of ${accountId}`);
    return { keptDays: this.ctx.config.KEEP_DAYS_AFTER_END };
  }

  /* ------------------------------------------------------------ suspending */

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
    if (suspended && (await this.isOperator(a))) throw new PanelRefusal('isOperator', 409);
    if (a.suspended === suspended) throw new PanelRefusal(suspended ? 'alreadySuspended' : 'notSuspended', 409);
    await this.ctx.repo.accounts.update(a.id, { suspended });
    await this.audit(op.email, suspended ? 'customer.suspend' : 'customer.unsuspend', { targetKind: 'account', targetId: a.id, detail: { reason }, ip: o.ip });
    this.ctx.log(`panel: ${op.email} ${suspended ? 'suspended' : 'unsuspended'} ${a.id}`);
  }
}

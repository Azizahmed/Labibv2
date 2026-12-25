import type {
  CloudAccount, CloudAccountStatus, CloudComputer, CloudHome, CloudInviteForMe, CloudSubscription, CloudTeam, CloudTeamMember, CloudTeamSummary,
} from '@appubot/protocol';
import { CLOUD_TEAM_MEMBERS, cloudTeamHasMemberPanel } from '@appubot/protocol';
import type { Ctx } from '../context';
import type { AccountRow, ComputerRow, RunnerRow, SubscriptionOfferRow, SubscriptionRow, TeamRow } from '../db/tables';
import { PLANS, planIsWork, planPrice, priceOf, per } from '../plans';
import { paysTeam } from './leaving';
import { dueAmount, offerOf } from './offer';
import { OTP_MAX_ATTEMPTS } from './auth';
import { syncOn } from './oneLabib';

export interface Owner { kind: 'account' | 'team'; id: string }

/** a plan that would renew and has no saved card to renew with */
export const cardMissing = (s: SubscriptionRow): boolean => s.status === 'active' && !s.free && !s.cancelAtPeriodEnd && !s.recurringToken;

/** A subscription as the apps read it (protocol `CloudSubscriptionSchema`); `offer`: the offer price it holds (`offerOf`). */
export function subscriptionView(s: SubscriptionRow, offer?: SubscriptionOfferRow): CloudSubscription {
  return {
    status: s.status, plan: s.plan, interval: s.interval, periodStart: s.periodStart, periodEnd: s.periodEnd, cancelAtPeriodEnd: s.cancelAtPeriodEnd,
    ...(s.scheduledChange ? { scheduledChange: { plan: s.scheduledChange.plan, interval: s.scheduledChange.interval, at: s.scheduledChange.at, ...(s.scheduledChange.seats ? { seats: s.scheduledChange.seats } : {}) } } : {}),
    ...(s.seats ? { seats: s.seats } : {}),
    ...(s.pastDueEndsAt ? { pastDueEndsAt: s.pastDueEndsAt } : {}),
    ...(s.trialEndsAt ? { trialEndsAt: s.trialEndsAt } : {}),
    ...(s.free ? { free: true } : {}),
    ...(cardMissing(s) ? { noCard: true } : {}),
    ...(offer ? { offer: { price: priceOf(offer.priceHalalas, 'month'), regular: planPrice(s.plan, s.interval), ...(offer.monthsLeft !== null ? { monthsLeft: offer.monthsLeft } : {}) } } : {}),
  };
}

/** the account status the apps branch on, from the subscription (and the computer being suspended) */
export function accountStatus(s: SubscriptionRow | undefined, c: ComputerRow | undefined, account?: AccountRow): CloudAccountStatus | undefined {
  if (account?.deletedAt) return 'deleted';
  if (!s) return undefined;
  if (c?.suspended || c?.state === 'suspended') return 'suspended';
  switch (s.status) {
    case 'active': return s.cancelAtPeriodEnd ? 'cancelling' : 'active';
    case 'past_due': return 'past_due';
    case 'on_hold': return 'on_hold';
    case 'pending': case 'paused': return 'active';
    default: return 'ended';
  }
}

export const subOf = (ctx: Ctx, o: Owner): Promise<SubscriptionRow | undefined> => ctx.repo.subscriptions.one({ ownerKind: o.kind, ownerId: o.id });
export const computerOf = (ctx: Ctx, o: Owner): Promise<ComputerRow | undefined> => ctx.repo.computers.one({ ownerKind: o.kind, ownerId: o.id });

/**
 * Has this person, or the team they buy for, a plan or had one: what closed sign-ups (`SIGNUPS_OPEN`) don't stop. Being on
 * somebody's team doesn't make a customer.
 */
export async function isCustomer(ctx: Ctx, accountId: string, teamId?: string): Promise<boolean> {
  if ((await subOf(ctx, { kind: 'account', id: accountId })) || (teamId && (await subOf(ctx, { kind: 'team', id: teamId })))) return true;
  return (await ctx.repo.payments.count({ accountId, purpose: 'checkout', status: 'approved' })) > 0;
}

/** teams a person is on, with their role there */
export async function teamsOf(ctx: Ctx, accountId: string): Promise<{ team: TeamRow; role: 'admin' | 'member' }[]> {
  const ms = await ctx.repo.teamMembers.find({ accountId });
  const out: { team: TeamRow; role: 'admin' | 'member' }[] = [];
  for (const m of ms) {
    const team = await ctx.repo.teams.get(m.teamId);
    if (team && !team.deletedAt) out.push({ team, role: m.role });
  }
  return out;
}

/** a team's owner: its first admin (who pays for it, `BillingService.payerOf`, and the only one who deletes it) */
export async function teamOwnerId(ctx: Ctx, teamId: string): Promise<string | null> {
  const first = (await ctx.repo.teamMembers.find({ teamId, role: 'admin' }, { orderBy: ['since', 'asc'], limit: 1 }))[0];
  return first?.accountId ?? null;
}

/** may a team's plan be started again as it was: it ended, and the team wasn't deleted by its owner (they bring it back otherwise) nor its computer suspended by us. Who may ask: its acting admins */
export const canStartAgain = (sub: SubscriptionRow | undefined, space: { archivedAt: number | null } | undefined, comp: ComputerRow | undefined): boolean =>
  sub?.status === 'expired' && !sub.free && planIsWork(sub.plan) && !space?.archivedAt && accountStatus(sub, comp) === 'ended';

export async function teamSummary(ctx: Ctx, team: TeamRow, role: 'admin' | 'member', viewerId?: string): Promise<CloudTeamSummary> {
  const suspended = viewerId ? !!(await ctx.repo.teamMemberStates.get(`${team.id}:${viewerId}`))?.suspendedAt : false;
  const sub = await subOf(ctx, { kind: 'team', id: team.id });
  const comp = await computerOf(ctx, { kind: 'team', id: team.id });
  const members = await ctx.repo.teamMembers.count({ teamId: team.id });
  const status = accountStatus(sub, comp);
  // as a workspace: its mark, its archive, and whether the person asking owns it
  const space = await ctx.repo.teamSpaces.get(team.id);
  const owner = viewerId && role === 'admin' ? (await teamOwnerId(ctx, team.id)) === viewerId : false;
  return {
    id: team.id, name: team.name, role, logins: teamLogins(team), members,
    ...(suspended ? { suspended: true } : {}),
    ...(viewerId && (await paysTeam(ctx, sub, viewerId)) ? { yourCard: true } : {}),
    ...(sub && planIsWork(sub.plan) ? { plan: sub.plan, interval: sub.interval } : {}),
    ...(status ? { status } : {}),
    ...(sub?.seats ? { seats: sub.seats } : {}),
    ...(viewerId ? { owner } : {}),
    ...(viewerId && role === 'admin' && !suspended && canStartAgain(sub, space, comp) ? { startAgain: true } : {}),
    ...(space?.mark ? { mark: space.mark } : {}),
    ...(space?.archivedAt ? { archivedAt: space.archivedAt, ...(space.purgeAt ? { purgeAt: space.purgeAt } : {}) } : {}),
  };
}

/** the invites waiting for this person's email, once it is proved to be theirs: anyone can register an address with a password */
export async function invitesForMe(ctx: Ctx, account: AccountRow): Promise<CloudInviteForMe[]> {
  if (!account.emailVerified) return [];
  const now = ctx.clock();
  const open = await ctx.repo.teamInvites.find({ email: account.email, status: 'open', expiresAt: { gt: now } });
  const out: CloudInviteForMe[] = [];
  for (const i of open) {
    const team = await ctx.repo.teams.get(i.teamId);
    if (!team || team.deletedAt) continue;
    out.push({ id: i.id, teamId: team.id, teamName: team.name, role: i.role, ...(i.invitedBy ? { invitedBy: i.invitedBy } : {}), expiresAt: i.expiresAt });
  }
  return out;
}

/** where the account's home is, as the apps read it; undefined: it never moved */
export function homeOf(r: RunnerRow | undefined): CloudHome | undefined {
  if (!r?.home) return undefined;
  return { where: r.home, since: r.homeSince ?? r.updatedAt, ...(r.homeCopy ? { copy: r.homeCopy } : {}), ...(r.homeName ? { name: r.homeName } : {}) };
}

/**
 * How the signed-in person can confirm the account's email from an app: nothing when it is confirmed, or when no code can
 * be sent from here (the apps then show nothing). `codeUntil`: a code is on its way there already.
 */
export async function confirmEmailOf(ctx: Ctx, account: AccountRow): Promise<CloudAccount['confirmEmail']> {
  if (account.emailVerified || !ctx.config.verifyByCode) return undefined;
  const [code] = await ctx.repo.otps.find({ identifier: account.email, consumedAt: null, expiresAt: { gt: ctx.clock() } }, { orderBy: ['createdAt', 'desc'], limit: 1 });
  return { password: !!(await ctx.repo.passwords.get(account.id)), ...(code && code.attempts < OTP_MAX_ATTEMPTS ? { codeUntil: code.expiresAt } : {}) };
}

export async function accountView(ctx: Ctx, account: AccountRow): Promise<CloudAccount> {
  const sub = await subOf(ctx, { kind: 'account', id: account.id });
  const comp = await computerOf(ctx, { kind: 'account', id: account.id });
  const teams = await Promise.all((await teamsOf(ctx, account.id)).map((t) => teamSummary(ctx, t.team, t.role, account.id)));
  const invites = await invitesForMe(ctx, account);
  const status = accountStatus(sub, comp, account);
  const ended = status === 'ended' || status === 'on_hold';
  const trial = ctx.config.TRIAL_DAYS;
  const home = homeOf(await ctx.repo.runners.get(account.id));
  const confirmEmail = await confirmEmailOf(ctx, account);
  return {
    id: account.id, email: account.email, createdAt: account.createdAt, signupsOpen: ctx.config.SIGNUPS_OPEN || (await isCustomer(ctx, account.id)), emailVerified: account.emailVerified,
    ...(account.name ? { name: account.name } : {}),
    ...(status ? { status } : {}),
    ...(sub ? { plan: sub.plan, interval: sub.interval, region: sub.region, subscription: subscriptionView(sub, await offerOf(ctx, sub)) } : {}),
    ...(ended && comp?.exportUntil ? { exportUntil: comp.exportUntil } : {}),
    // a first plan starts with the trial: not for someone who has had a plan, or is on a team
    trialDays: !sub && !teams.length ? trial : 0,
    teams, invites,
    ...((await syncOn(ctx, account)) ? { sync: true } : {}),
    ...(home ? { home } : {}),
    ...(confirmEmail ? { confirmEmail } : {}),
  };
}

/** the computer of an owner as `GET /v1/computer` answers it; never wakes it */
/**
 * The computer's size as the apps read it: memory in whole GB, rounded down. The row keeps the machine's exact memory
 * (a host can report 2458 MB as 2.4 GB) for resizes and the operator panel, but the apps released up to 2026.1215.1 and
 * the phone accept only a whole number and refused the whole overview over one 2.4. Down, never up or to the nearest:
 * a person is never told the computer has memory it doesn't (2.4 shows 2 GB, never 3); a plan's own size is whole GB, so
 * a computer that has what its plan says shows exactly that. Never below 1, which the apps require.
 */
export function wholeGb<S extends { memory: number }>(shape: S): S {
  return Number.isInteger(shape.memory) ? shape : { ...shape, memory: Math.max(1, Math.floor(shape.memory)) };
}

/** on hold or after the plan ended, and still kept: its owner may have it opened for copying */
export const canOpen = (c: ComputerRow, now: number): boolean => (c.state === 'export-only' || c.state === 'on-hold') && !!c.providerId && !c.moving && (c.exportUntil ?? 0) > now;

export async function computerView(ctx: Ctx, o: Owner): Promise<CloudComputer> {
  const c = await computerOf(ctx, o);
  const sub = await subOf(ctx, o);
  const team = o.kind === 'team' ? await ctx.repo.teams.get(o.id) : undefined;
  const out: CloudComputer = { state: c?.state ?? 'none', noticeSeq: c?.noticeSeq ?? 0 };
  if (team) out.team = { id: team.id, name: team.name };
  if (sub) {
    const p = PLANS[sub.plan];
    out.plan = {
      id: sub.plan, name: p.name, interval: sub.interval, region: sub.region, shape: p.shape,
      // what the next period is charged: the offer's price while it holds
      price: priceOf(dueAmount(sub, await offerOf(ctx, sub)), per(sub.interval)),
      ...(sub.seats ? { seats: sub.seats } : {}), kind: planIsWork(sub.plan) ? 'work' : 'personal',
    };
  }
  if (!c) return out;
  if (c.state === 'on-hold' && sub?.pastDueEndsAt) out.resetsAt = sub.pastDueEndsAt;
  if (c.exportUntil && (c.state === 'export-only' || c.state === 'on-hold')) out.exportUntil = c.exportUntil;
  if (canOpen(c, ctx.clock())) out.copy = { state: c.openState ?? 'closed', ...(c.openState === 'ready' && c.openUntil ? { until: c.openUntil } : {}) };
  if (c.progress) out.progress = c.progress;
  if (c.message) out.message = c.message;
  if (c.publicUrl && !['provisioning', 'failed', 'deleted'].includes(c.state)) {
    out.computer = {
      id: c.id, region: c.region, shape: wholeGb(c.shape), publicUrl: c.publicUrl, hostName: c.hostName, recentWakes: [],
      ...(c.movedFrom?.length ? { movedFrom: c.movedFrom } : {}),
      ...(c.version !== null ? { version: c.version } : {}),
      ...(c.resizing ? { resizing: true } : {}),
      ...(c.nextWakeAt && c.state === 'asleep' ? { nextWakeAt: c.nextWakeAt } : {}),
      ...(c.lastHeartbeatAt ? { lastHeartbeatAt: c.lastHeartbeatAt } : {}),
    };
    out.fix = { latestVersion: ctx.config.COMPUTER_IMAGE_REVISION, upToDate: (c.version ?? 0) >= ctx.config.COMPUTER_IMAGE_REVISION };
  }
  if (c.repair) out.repair = c.repair;
  return out;
}

/** `GET /v1/teams/:id` for `viewer` (members see the list read-only) */
export async function teamView(ctx: Ctx, team: TeamRow, viewerId: string): Promise<CloudTeam> {
  const now = ctx.clock();
  const members = await ctx.repo.teamMembers.find({ teamId: team.id }, { orderBy: ['since', 'asc'] });
  const me = members.find((m) => m.accountId === viewerId);
  const sub = await subOf(ctx, { kind: 'team', id: team.id });
  const summary = await teamSummary(ctx, team, me?.role ?? 'member', viewerId);
  // the members panel: who is suspended (everyone on the team sees it); for an admin who can act, also who owns the team
  // and, on a plan with the panel, each member's last use of the team's computer
  const states = new Map((await ctx.repo.teamMemberStates.find({ teamId: team.id })).map((r) => [r.accountId, r]));
  const canManage = me?.role === 'admin' && !states.get(viewerId)?.suspendedAt;
  const ownerId = canManage ? await teamOwnerId(ctx, team.id) : null;
  const comp = canManage && cloudTeamHasMemberPanel(sub?.plan) ? await computerOf(ctx, { kind: 'team', id: team.id }) : undefined;
  const seen = new Map<string, number>();
  if (comp) for (const p of await ctx.repo.pairings.find({ computerId: comp.id })) if (p.memberId) seen.set(p.memberId, Math.max(seen.get(p.memberId) ?? 0, p.lastSeenAt));
  const panel = canManage && cloudTeamHasMemberPanel(sub?.plan);
  const people: CloudTeamMember[] = [];
  for (const m of members) {
    const a = await ctx.repo.accounts.get(m.accountId);
    if (!a) continue;
    const st = states.get(a.id);
    const lastActiveAt = panel ? Math.max(st?.lastActiveAt ?? 0, seen.get(a.id) ?? 0) : 0;
    people.push({
      id: a.id, email: a.email, role: m.role, status: 'active', since: m.since, ...(a.id === viewerId ? { you: true } : {}),
      ...(ownerId === a.id ? { owner: true } : {}),
      ...(st?.suspendedAt ? { suspendedAt: st.suspendedAt } : {}),
      ...(lastActiveAt ? { lastActiveAt } : {}),
    });
  }
  const invites = await ctx.repo.teamInvites.find({ teamId: team.id, status: 'open', expiresAt: { gt: now } }, { orderBy: ['since', 'asc'] });
  for (const i of invites) people.push({ id: i.id, email: i.email, role: i.role, status: 'invited', since: i.since, expiresAt: i.expiresAt, invitedBy: i.invitedBy, ...(canManage && i.mail === 'failed' ? { mailFailed: true } : {}) });
  const sched = sub?.scheduledChange;
  for (const p of people) if (p.invitedBy === '') delete p.invitedBy; // their account is deleted
  return {
    ...summary,
    ...(sub ? { subscription: subscriptionView(sub) } : {}),
    used: members.length + invites.length,
    minMembers: CLOUD_TEAM_MEMBERS.min, maxMembers: sub && planIsWork(sub.plan) ? (PLANS[sub.plan].maxMembers ?? CLOUD_TEAM_MEMBERS.max) : CLOUD_TEAM_MEMBERS.max,
    ...(sched?.seats && sched.seats !== sub?.seats ? { scheduledSeats: sched.seats } : {}),
    people, canManage, accountUrl: `${ctx.config.publicUrl}/account/teams/${encodeURIComponent(team.id)}`,
  };
}

/** A team's logins as everyone reads them: always each person's own (a row saved as `shared` before it was retired too) */
export const teamLogins = (_team: Pick<TeamRow, 'logins'>): 'own' => 'own';

import type {
  CloudAccount, CloudAccountStatus, CloudComputer, CloudInviteForMe, CloudSubscription, CloudTeam, CloudTeamMember, CloudTeamSummary,
} from '@appubot/protocol';
import { CLOUD_TEAM_MEMBERS } from '@appubot/protocol';
import type { Ctx } from '../context';
import type { AccountRow, ComputerRow, SubscriptionRow, TeamRow } from '../db/tables';
import { PLANS, periodAmount, planIsWork, priceOf, per } from '../plans';

export interface Owner { kind: 'account' | 'team'; id: string }

/** A subscription as the apps read it (protocol `CloudSubscriptionSchema`). */
export function subscriptionView(s: SubscriptionRow): CloudSubscription {
  return {
    status: s.status, plan: s.plan, interval: s.interval, periodStart: s.periodStart, periodEnd: s.periodEnd, cancelAtPeriodEnd: s.cancelAtPeriodEnd,
    ...(s.scheduledChange ? { scheduledChange: { plan: s.scheduledChange.plan, interval: s.scheduledChange.interval, at: s.scheduledChange.at, ...(s.scheduledChange.seats ? { seats: s.scheduledChange.seats } : {}) } } : {}),
    ...(s.seats ? { seats: s.seats } : {}),
    ...(s.pastDueEndsAt ? { pastDueEndsAt: s.pastDueEndsAt } : {}),
    ...(s.trialEndsAt ? { trialEndsAt: s.trialEndsAt } : {}),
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

export async function teamSummary(ctx: Ctx, team: TeamRow, role: 'admin' | 'member', viewerId?: string): Promise<CloudTeamSummary> {
  const sub = await subOf(ctx, { kind: 'team', id: team.id });
  const comp = await computerOf(ctx, { kind: 'team', id: team.id });
  const members = await ctx.repo.teamMembers.count({ teamId: team.id });
  const status = accountStatus(sub, comp);
  // as a workspace: its mark, its archive, and whether the person asking owns it
  const space = await ctx.repo.teamSpaces.get(team.id);
  const owner = viewerId && role === 'admin' ? (await teamOwnerId(ctx, team.id)) === viewerId : false;
  return {
    id: team.id, name: team.name, role, logins: teamLogins(team), members,
    ...(sub && planIsWork(sub.plan) ? { plan: sub.plan, interval: sub.interval } : {}),
    ...(status ? { status } : {}),
    ...(sub?.seats ? { seats: sub.seats } : {}),
    ...(viewerId ? { owner } : {}),
    ...(space?.mark ? { mark: space.mark } : {}),
    ...(space?.archivedAt ? { archivedAt: space.archivedAt, ...(space.purgeAt ? { purgeAt: space.purgeAt } : {}) } : {}),
  };
}

export async function invitesForMe(ctx: Ctx, account: AccountRow): Promise<CloudInviteForMe[]> {
  const now = ctx.clock();
  const open = await ctx.repo.teamInvites.find({ email: account.email, status: 'open', expiresAt: { gt: now } });
  const out: CloudInviteForMe[] = [];
  for (const i of open) {
    const team = await ctx.repo.teams.get(i.teamId);
    if (!team || team.deletedAt) continue;
    out.push({ id: i.id, teamId: team.id, teamName: team.name, role: i.role, invitedBy: i.invitedBy, expiresAt: i.expiresAt });
  }
  return out;
}

export async function accountView(ctx: Ctx, account: AccountRow): Promise<CloudAccount> {
  const sub = await subOf(ctx, { kind: 'account', id: account.id });
  const comp = await computerOf(ctx, { kind: 'account', id: account.id });
  const teams = await Promise.all((await teamsOf(ctx, account.id)).map((t) => teamSummary(ctx, t.team, t.role, account.id)));
  const invites = await invitesForMe(ctx, account);
  const status = accountStatus(sub, comp, account);
  const ended = status === 'ended' || status === 'on_hold';
  const trial = ctx.config.TRIAL_DAYS;
  return {
    id: account.id, email: account.email, createdAt: account.createdAt, signupsOpen: ctx.config.SIGNUPS_OPEN, emailVerified: account.emailVerified,
    ...(account.name ? { name: account.name } : {}),
    ...(status ? { status } : {}),
    ...(sub ? { plan: sub.plan, interval: sub.interval, region: sub.region, subscription: subscriptionView(sub) } : {}),
    ...(ended && comp?.exportUntil ? { exportUntil: comp.exportUntil } : {}),
    // a first plan starts with the trial: not for someone who has had a plan, or is on a team
    trialDays: !sub && !teams.length ? trial : 0,
    teams, invites,
  };
}

/** the computer of an owner as `GET /v1/computer` answers it; never wakes it */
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
      price: priceOf(periodAmount(sub.plan, sub.interval, sub.seats ?? undefined), per(sub.interval)),
      ...(sub.seats ? { seats: sub.seats } : {}), kind: planIsWork(sub.plan) ? 'work' : 'personal',
    };
  }
  if (!c) return out;
  if (c.state === 'on-hold' && sub?.pastDueEndsAt) out.resetsAt = sub.pastDueEndsAt;
  if (c.exportUntil && (c.state === 'export-only' || c.state === 'on-hold')) out.exportUntil = c.exportUntil;
  if (c.progress) out.progress = c.progress;
  if (c.message) out.message = c.message;
  if (c.publicUrl && !['provisioning', 'failed', 'deleted'].includes(c.state)) {
    out.computer = {
      id: c.id, region: c.region, shape: c.shape, publicUrl: c.publicUrl, hostName: c.hostName, recentWakes: [],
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
  const people: CloudTeamMember[] = [];
  for (const m of members) {
    const a = await ctx.repo.accounts.get(m.accountId);
    if (!a) continue;
    people.push({ id: a.id, email: a.email, role: m.role, status: 'active', since: m.since, ...(a.id === viewerId ? { you: true } : {}) });
  }
  const invites = await ctx.repo.teamInvites.find({ teamId: team.id, status: 'open', expiresAt: { gt: now } }, { orderBy: ['since', 'asc'] });
  for (const i of invites) people.push({ id: i.id, email: i.email, role: i.role, status: 'invited', since: i.since, expiresAt: i.expiresAt, invitedBy: i.invitedBy });
  const sched = sub?.scheduledChange;
  return {
    ...summary,
    ...(sub ? { subscription: subscriptionView(sub) } : {}),
    used: members.length + invites.length,
    minMembers: CLOUD_TEAM_MEMBERS.min, maxMembers: sub && planIsWork(sub.plan) ? (PLANS[sub.plan].maxMembers ?? CLOUD_TEAM_MEMBERS.max) : CLOUD_TEAM_MEMBERS.max,
    ...(sched?.seats && sched.seats !== sub?.seats ? { scheduledSeats: sched.seats } : {}),
    people, canManage: me?.role === 'admin', accountUrl: `${ctx.config.publicUrl}/account/teams/${encodeURIComponent(team.id)}`,
  };
}

/** A team's logins as everyone reads them: always each person's own (a row saved as `shared` before it was retired too) */
export const teamLogins = (_team: Pick<TeamRow, 'logins'>): 'own' => 'own';

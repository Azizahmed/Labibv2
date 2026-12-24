import { randomBytes } from 'node:crypto';
import {
  CLOUD_TEAM_MEMBERS, isWorkPlan, JOIN_CODE_ALPHABET, JOIN_CODE_TTL_DAYS, parseJoinCode,
  type CloudJoinCode, type CloudJoinRequests, type CloudJoinResponse, type CloudTeamMark, type CloudTeamWorkspaceRequest, type CloudTeamWorkspaceResponse,
} from '@appubot/protocol';
import { enqueue, type Ctx } from '../context';
import { UniqueViolation } from '../db/table';
import type { AccountRow, JoinCodeRow, TeamRow } from '../db/tables';
import { E } from '../errors';
import { DAY, newId } from '../util';
import type { BillingService } from './billing';
import type { ComputerService } from './computers';
import type { TeamService } from './teams';
import { subOf, teamOwnerId, teamSummary } from './views';

/**
 * Team workspaces (labib/packages/workspaces; docs/contracts/backend-api.md "Team workspaces"). A team is the
 * workspace: its people, seats, plan and computer are the team's as they always were (`TeamService`,
 * `BillingService`). What this adds:
 *  - **a join code**, `XXXX-XXXX` in an alphabet without look-alikes, one active per team, for JOIN_CODE_TTL_DAYS, with
 *    its link `<JOIN_URL>/j/<code>` (this server's own address unless JOIN_URL says otherwise);
 *  - **a request to join** made with the code, which the team's owner or an admin accepts (a member, on a free seat or
 *    one seat more at 75 SAR, by the billing's seat rules) or declines; nothing is sent either way, and an unanswered
 *    one lapses with its JOIN_CODE_TTL_DAYS;
 *  - **a team made as a workspace**: a Work plan's checkout (`BillingService.workCheckout`) carrying the mark;
 *  - **its owner deleting it**: the plan ends at once, the computer stops and is kept (`ComputerService.stopFor`, with
 *    six months in place of KEEP_DAYS_AFTER_END's 60 days), the team is archived; bought again within the six months it
 *    comes back as it was, otherwise it is purged.
 */

export const JOIN_TTL_MS = JOIN_CODE_TTL_DAYS * DAY;

/** a uniform code from JOIN_CODE_ALPHABET (rejection sampling: no letter more likely than another) */
export function newJoinCode(): string {
  const n = JOIN_CODE_ALPHABET.length;
  const limit = 256 - (256 % n);
  const out: string[] = [];
  while (out.length < 8) {
    for (const b of randomBytes(16)) {
      if (b >= limit) continue;
      out.push(JOIN_CODE_ALPHABET[b % n]!);
      if (out.length === 8) break;
    }
  }
  return `${out.slice(0, 4).join('')}-${out.slice(4).join('')}`;
}

/** six calendar months after `t` (31 August gives the last day of February), as the computer's own archive counts */
export function sixMonthsAfter(t: number): number {
  const d = new Date(t);
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + 6);
  if (d.getUTCDate() !== day) d.setUTCDate(0);
  return d.getTime();
}

/** a Work plan landed for a team workspace: its mark is kept, and an archive (a team bought again) is called off */
export async function activateSpace(ctx: Ctx, teamId: string, mark?: CloudTeamMark): Promise<void> {
  const space = await ctx.repo.teamSpaces.get(teamId);
  const patch = { ...(mark ? { mark } : {}), archivedAt: null, purgeAt: null, archivedBy: null };
  if (space) await ctx.repo.teamSpaces.update(teamId, patch);
  else await ctx.repo.teamSpaces.insert({ id: teamId, mark: mark ?? null, archivedAt: null, purgeAt: null, archivedBy: null });
  await ctx.repo.jobs.deleteWhere({ key: `purge:${teamId}`, status: 'queued' });
}

export class TeamWorkspaceService {
  constructor(private ctx: Ctx, private teams: TeamService, private billing: BillingService, private computers: ComputerService) {}

  private async archived(teamId: string): Promise<boolean> {
    return !!(await this.ctx.repo.teamSpaces.get(teamId))?.archivedAt;
  }

  /** an admin of a team that isn't archived */
  private async liveAdmin(account: AccountRow, teamId: string): Promise<TeamRow> {
    const { team } = await this.teams.admin(account, teamId);
    if (await this.archived(team.id)) throw E.conflict('This workspace is archived. Its owner can bring it back from Settings › Workspace.');
    return team;
  }

  /** the team's owner (its first admin) */
  private async owner(account: AccountRow, teamId: string): Promise<TeamRow> {
    const { team } = await this.teams.admin(account, teamId);
    if ((await teamOwnerId(this.ctx, team.id)) !== account.id) throw E.notAdmin('Only the workspace’s owner can do that.');
    return team;
  }

  private codeView(row: JoinCodeRow): CloudJoinCode {
    return { code: row.code, link: `${this.ctx.config.joinUrl}/j/${row.code}`, expiresAt: row.expiresAt };
  }

  /* -------------------------------------------------------------- join codes */

  /** `POST /v1/teams/:id/join-code` (admins): the active code, or a new one when there is none, it ran out or `rotate` */
  async joinCode(account: AccountRow, teamId: string, rotate = false): Promise<CloudJoinCode> {
    const team = await this.liveAdmin(account, teamId);
    const now = this.ctx.clock();
    const active = await this.ctx.repo.joinCodes.one({ teamId: team.id, status: 'active' });
    if (active && active.expiresAt > now && !rotate) return this.codeView(active);
    if (active) await this.ctx.repo.joinCodes.update(active.id, { status: 'replaced' });
    for (let i = 0; ; i++) {
      try {
        const row = await this.ctx.repo.joinCodes.insert({ id: newId('jc'), teamId: team.id, code: newJoinCode(), createdBy: account.id, since: now, expiresAt: now + JOIN_TTL_MS, status: 'active' });
        return this.codeView(row);
      } catch (e) {
        // the same code as another team's (one in a trillion): another one
        if (!(e instanceof UniqueViolation) || i >= 4) throw e;
      }
    }
  }

  /**
   * `POST /v1/join`: ask to join by a code or its link. An invite to this person's email already waiting for the team
   * lets them straight in (`joined`, with the team); otherwise the request waits for an admin (`pending`, with nothing
   * about the team); asking again while one waits is the same request. The admin decides by the email they are shown, so
   * it has to be proved first.
   */
  async join(account: AccountRow, input: string): Promise<CloudJoinResponse> {
    const code = parseJoinCode(input);
    if (!code) throw E.invalidCode();
    if (!account.emailVerified) throw E.emailUnverified();
    const row = await this.ctx.repo.joinCodes.one({ code });
    if (!row) throw E.invalidCode();
    const now = this.ctx.clock();
    const team = await this.ctx.repo.teams.get(row.teamId);
    if (!team || team.deletedAt || (await this.archived(team.id))) throw E.invalidCode();
    if (row.status !== 'active' || row.expiresAt <= now) throw E.expired();
    if (await this.ctx.repo.teamMembers.get(`${team.id}:${account.id}`)) throw E.alreadyMember();
    const invite = await this.ctx.repo.teamInvites.one({ teamId: team.id, email: account.email, status: 'open', expiresAt: { gt: now } });
    if (invite) {
      await this.teams.acceptInvite(account, { inviteId: invite.id });
      return { status: 'joined', team: { id: team.id, name: team.name } };
    }
    const waiting = await this.ctx.repo.joinRequests.one({ teamId: team.id, accountId: account.id, status: 'pending', expiresAt: { gt: now } });
    if (!waiting) await this.ctx.repo.joinRequests.insert({ id: newId('jr'), teamId: team.id, accountId: account.id, codeId: row.id, at: now, expiresAt: now + JOIN_TTL_MS, status: 'pending', answeredBy: null, answeredAt: null });
    this.ctx.log(`join request for team ${team.id}`);
    // nothing about the team until an admin lets the person in: a code alone doesn't reveal whose workspace it is
    return { status: 'pending' };
  }

  /** `GET /v1/teams/:id/join-requests` (admins): the requests waiting, oldest first (lapsed ones aren't listed) */
  async requests(account: AccountRow, teamId: string): Promise<CloudJoinRequests> {
    const { team } = await this.teams.admin(account, teamId);
    const rows = await this.ctx.repo.joinRequests.find({ teamId: team.id, status: 'pending', expiresAt: { gt: this.ctx.clock() } }, { orderBy: ['at', 'asc'] });
    const requests: CloudJoinRequests['requests'] = [];
    for (const r of rows) {
      const a = await this.ctx.repo.accounts.get(r.accountId);
      // one made before an email had to be proved waits until it is
      if (!a || a.deletedAt || !a.emailVerified) continue;
      requests.push({ id: r.id, email: a.email, ...(a.name ? { name: a.name } : {}), at: r.at, expiresAt: r.expiresAt });
    }
    return { requests };
  }

  /**
   * `POST /v1/teams/:id/join-requests/:requestId` (admins). Accepting makes the person a member on a free seat; with
   * none free, one seat more is bought first through the plan change the billing already has (75 SAR a month, the time
   * left charged now on the card on file; refused past the plan's most members or when the card is declined, and then
   * nothing changes). Declining marks it so and tells nobody.
   */
  async answer(account: AccountRow, teamId: string, requestId: string, approve: boolean): Promise<void> {
    const team = await this.liveAdmin(account, teamId);
    const now = this.ctx.clock();
    const req = await this.ctx.repo.joinRequests.get(requestId);
    if (!req || req.teamId !== team.id || req.status !== 'pending' || req.expiresAt <= now) throw E.notFound('This request is gone: it was answered or it ran out.');
    const done = { answeredBy: account.id, answeredAt: now };
    if (!approve) { await this.ctx.repo.joinRequests.update(req.id, { status: 'declined', ...done }); return; }
    const person = await this.ctx.repo.accounts.get(req.accountId);
    if (!person || person.deletedAt) { await this.ctx.repo.joinRequests.update(req.id, { status: 'declined', ...done }); throw E.notFound('That person’s account is gone.'); }
    if (!person.emailVerified) throw E.conflict('This person hasn’t confirmed their email yet, so it may not be them.');
    if (!(await this.ctx.repo.teamMembers.get(`${team.id}:${person.id}`))) {
      await this.seatFor(account, team.id);
      try {
        await this.ctx.repo.teamMembers.insert({ id: `${team.id}:${person.id}`, teamId: team.id, accountId: person.id, role: 'member', since: now });
      } catch (e) { if (!(e instanceof UniqueViolation)) throw e; }
    }
    await this.ctx.repo.joinRequests.update(req.id, { status: 'accepted', ...done });
  }

  /** a free seat for one more person: there is one, or one more is bought (the billing's seat rules) */
  private async seatFor(account: AccountRow, teamId: string): Promise<void> {
    const sub = await subOf(this.ctx, { kind: 'team', id: teamId });
    if (!sub) throw E.noSubscription('This workspace has no plan.');
    const used = (await this.ctx.repo.teamMembers.count({ teamId })) + (await this.ctx.repo.teamInvites.count({ teamId, status: 'open', expiresAt: { gt: this.ctx.clock() } }));
    const seats = sub.seats ?? 0;
    const scheduled = sub.scheduledChange?.seats;
    if (used < Math.min(seats, scheduled ?? seats)) return;
    // only a seat drop waiting for the renewal is in the way: buying one more would undo the drop the admin asked for
    if (used < seats) throw E.seatLimit('Fewer seats are scheduled from the next billing date. Call that change off first, then accept.');
    await this.billing.changePlan(account, { kind: 'team', id: teamId }, { plan: sub.plan, interval: sub.interval, seats: seats + 1 });
  }

  /* ---------------------------------------------------------- team workspaces */

  /**
   * `POST /v1/workspaces/team`: a team made as a workspace, on a Work plan (default Team, monthly, the least seats), the
   * buyer its owner. The usual checkout: `checkout` with the payment page's URL, the team appearing once paid; `created`
   * when nothing is due (a free trial with no card charge).
   */
  async create(account: AccountRow, req: CloudTeamWorkspaceRequest): Promise<CloudTeamWorkspaceResponse> {
    const r = await this.billing.workCheckout(account, {
      plan: req.plan ?? 'team', interval: req.interval ?? 'monthly', members: req.members ?? CLOUD_TEAM_MEMBERS.min, teamName: req.name.trim(), ...(req.region ? { region: req.region } : {}),
    }, { mark: req.mark });
    if (r.status === 'checkout') return { status: 'checkout', checkoutUrl: r.checkoutUrl, sessionId: r.sessionId };
    const team = await this.ctx.repo.teams.get(r.teamId);
    return { status: 'created', ...(team ? { team: await teamSummary(this.ctx, team, 'admin', account.id) } : {}) };
  }

  /**
   * `POST /v1/teams/:id/archive` (the owner): the workspace is deleted as the computer's own are: its plan ends now (no
   * renewal), its computer stops and is kept for six months (in place of KEEP_DAYS_AFTER_END), its join code and open
   * invites end, and the team is purged at `purgeAt` unless it is bought again first. Members see it archived.
   */
  async archive(account: AccountRow, teamId: string): Promise<{ archivedAt: number; purgeAt: number }> {
    const team = await this.owner(account, teamId);
    const space = await this.ctx.repo.teamSpaces.get(team.id);
    if (space?.archivedAt && space.purgeAt) return { archivedAt: space.archivedAt, purgeAt: space.purgeAt };
    const now = this.ctx.clock();
    const purgeAt = sixMonthsAfter(now);
    if (space) await this.ctx.repo.teamSpaces.update(team.id, { archivedAt: now, purgeAt, archivedBy: account.id });
    else await this.ctx.repo.teamSpaces.insert({ id: team.id, mark: null, archivedAt: now, purgeAt, archivedBy: account.id });
    const sub = await subOf(this.ctx, { kind: 'team', id: team.id });
    if (sub && !['expired', 'cancelled'].includes(sub.status)) {
      await this.ctx.repo.subscriptions.update(sub.id, { status: 'cancelled', endedAt: now, cancelAtPeriodEnd: false, scheduledChange: null, updatedAt: now });
    }
    await this.computers.stopFor({ kind: 'team', id: team.id }, 'export-only', purgeAt);
    for (const c of await this.ctx.repo.joinCodes.find({ teamId: team.id, status: 'active' })) await this.ctx.repo.joinCodes.update(c.id, { status: 'replaced' });
    for (const i of await this.ctx.repo.teamInvites.find({ teamId: team.id, status: 'open' })) await this.ctx.repo.teamInvites.update(i.id, { status: 'revoked' });
    await enqueue(this.ctx, 'team.purge', { teamId: team.id }, { key: `purge:${team.id}`, runAt: purgeAt });
    this.ctx.log(`team ${team.id} archived by its owner; purged ${new Date(purgeAt).toISOString()} unless bought again`);
    return { archivedAt: now, purgeAt };
  }

  /**
   * `POST /v1/teams/:id/restore` (the owner, before the purge): the team's plan bought again through the usual
   * checkout, for at least the people on it; once paid the archive is called off and the computer comes back as it was.
   */
  async restore(account: AccountRow, teamId: string): Promise<CloudTeamWorkspaceResponse> {
    const team = await this.owner(account, teamId);
    const space = await this.ctx.repo.teamSpaces.get(team.id);
    if (!space?.archivedAt) throw E.conflict('This workspace isn’t archived.');
    const sub = await subOf(this.ctx, { kind: 'team', id: team.id });
    const people = await this.ctx.repo.teamMembers.count({ teamId: team.id });
    const members = Math.max(CLOUD_TEAM_MEMBERS.min, people, sub?.seats ?? 0);
    const plan = sub && isWorkPlan(sub.plan) ? sub.plan : 'team';
    const r = await this.billing.workCheckout(account, { plan, interval: sub?.interval ?? 'monthly', members, teamName: team.name, region: sub?.region ?? 'sa' }, { teamId: team.id });
    if (r.status === 'checkout') return { status: 'checkout', checkoutUrl: r.checkoutUrl, sessionId: r.sessionId };
    return { status: 'created', team: await teamSummary(this.ctx, team, 'admin', account.id) };
  }

  /** the job at an archive's end: unless the team was bought again, its computer is deleted and the team goes */
  async runPurge(teamId: string): Promise<void> {
    const space = await this.ctx.repo.teamSpaces.get(teamId);
    const team = await this.ctx.repo.teams.get(teamId);
    if (!team || team.deletedAt || !space?.archivedAt || !space.purgeAt || space.purgeAt > this.ctx.clock()) return;
    const c = await this.ctx.repo.computers.one({ ownerKind: 'team', ownerId: teamId });
    if (c) await this.computers.runDelete(c.id);
    const now = this.ctx.clock();
    await this.ctx.repo.teamMembers.deleteWhere({ teamId });
    await this.ctx.repo.teamMemberStates.deleteWhere({ teamId });
    await this.ctx.repo.joinRequests.deleteWhere({ teamId });
    await this.ctx.repo.joinCodes.deleteWhere({ teamId });
    await this.ctx.repo.teams.update(teamId, { deletedAt: now });
    this.ctx.log(`team ${teamId} purged: archived ${new Date(space.archivedAt).toISOString()}`);
  }

}

import { CLOUD_INVITE_TTL_DAYS, CLOUD_TEAM_MEMBERS, cloudTeamHasMemberPanel, type CloudTeam, type CloudTeamLogins, type CloudTeamRole } from '@appubot/protocol';
import { controlTokenFor, type Ctx } from '../context';
import type { AccountRow, TeamInviteRow, TeamMemberRow, TeamRow } from '../db/tables';
import { E } from '../errors';
import { RateLimiter } from '../http/ratelimit';
import { DAY, MINUTE, errMessage, newId, newToken, sha256hex } from '../util';
import type { BillingService } from './billing';
import type { ComputerService, Target } from './computers';
import { actingAdmins } from './leaving';
import { subOf, teamOwnerId, teamView } from './views';

export const INVITE_TTL_MS = CLOUD_INVITE_TTL_DAYS * DAY;
/** invite emails, so an invite and "resend" can't fill a stranger's mailbox: to one address from any team, and by one person */
const MAILS_PER_ADDRESS = 5;
const MAILS_PER_SENDER = 60;
const MAIL_WINDOW_MS = 60 * MINUTE;

/** Teams (Work plans): one cloud computer a team shares; the buyer is its first admin (protocol `cloud.ts`, "Teams"). */
export class TeamService {
  private toLimit: RateLimiter;
  private byLimit: RateLimiter;
  constructor(private ctx: Ctx, private computers: ComputerService, private billing: BillingService) {
    this.toLimit = new RateLimiter(MAILS_PER_ADDRESS, MAIL_WINDOW_MS, ctx.clock);
    this.byLimit = new RateLimiter(MAILS_PER_SENDER, MAIL_WINDOW_MS, ctx.clock);
  }

  /** the team and this person's place on it, or 404 (a team a person isn't on doesn't exist for them) */
  async member(account: AccountRow, teamId: string): Promise<{ team: TeamRow; me: TeamMemberRow }> {
    const team = await this.ctx.repo.teams.get(teamId);
    const me = team && !team.deletedAt ? await this.ctx.repo.teamMembers.get(`${teamId}:${account.id}`) : undefined;
    if (!team || !me) throw E.notFound('No such team (or you aren’t on it).');
    return { team, me };
  }
  async admin(account: AccountRow, teamId: string): Promise<{ team: TeamRow; me: TeamMemberRow }> {
    const r = await this.member(account, teamId);
    // a suspended admin manages nothing until another admin lets them back in
    if (r.me.role !== 'admin' || await this.isSuspended(teamId, account.id)) throw E.notAdmin();
    return r;
  }
  /** the members panel: an admin suspended this member (checked by their account's id wherever the team's computer is reached) */
  async isSuspended(teamId: string, accountId: string): Promise<boolean> {
    return !!(await this.ctx.repo.teamMemberStates.get(`${teamId}:${accountId}`))?.suspendedAt;
  }
  /** a computer request for a team: who is asking and as what */
  async target(account: AccountRow, teamId: string, adminOnly = false): Promise<Target> {
    const { team, me } = adminOnly ? await this.admin(account, teamId) : await this.member(account, teamId);
    if (await this.isSuspended(teamId, account.id)) throw E.memberSuspended();
    return { owner: { kind: 'team', id: team.id }, role: me.role === 'admin' ? 'admin' : 'member', team };
  }

  async view(account: AccountRow, teamId: string): Promise<CloudTeam> {
    const { team } = await this.member(account, teamId);
    return teamView(this.ctx, team, account.id);
  }

  private async fresh(account: AccountRow, teamId: string): Promise<CloudTeam> { return this.view(account, teamId); }

  private async used(teamId: string): Promise<number> {
    return (await this.ctx.repo.teamMembers.count({ teamId })) + (await this.ctx.repo.teamInvites.count({ teamId, status: 'open', expiresAt: { gt: this.ctx.clock() } }));
  }
  /** the admins who can act: a suspended one doesn't count, so a team is never left with only suspended admins */
  private async admins(teamId: string): Promise<number> {
    return (await actingAdmins(this.ctx, teamId)).length;
  }

  async rename(account: AccountRow, teamId: string, name: string): Promise<CloudTeam> {
    const { team } = await this.admin(account, teamId);
    await this.ctx.repo.teams.update(team.id, { name: name.trim().slice(0, 60) });
    return this.fresh(account, teamId);
  }

  /**
   * Shared logins are retired (the owner's decision, 2026-12-01): each member's bots use only that member's own AI
   * logins, so `shared` is refused and every team is on `own` (a row saved as shared reads as own: `teamLogins`).
   * `own` still answers and tells the computer, for apps that set it.
   */
  async setLogins(account: AccountRow, teamId: string, logins: CloudTeamLogins): Promise<CloudTeam> {
    const { team } = await this.admin(account, teamId);
    if (logins !== 'own') throw E.invalid('A team’s logins are always each person’s own: shared logins are no longer offered.');
    await this.ctx.repo.teams.update(team.id, { logins });
    const c = await this.ctx.repo.computers.one({ ownerKind: 'team', ownerId: team.id });
    if (c?.state === 'running' && c.publicUrl) {
      await this.ctx.control.state({ computerId: c.id, publicUrl: c.publicUrl, controlToken: controlTokenFor(this.ctx, c.id) }, { state: 'ok', logins }).catch((e) => this.ctx.log(`logins push failed: ${String(e)}`));
    }
    return this.fresh(account, teamId);
  }

  /* ---------------------------------------------------------------- invites */

  /** may this person send an invite email now? Before anything is changed; it names them, so their own address is proved first */
  private mayMail(account: AccountRow, to: string): void {
    if (!account.emailVerified) throw E.emailUnverified();
    for (const g of [this.byLimit.hit(account.id), this.toLimit.hit(to)]) if (!g.ok) throw E.rateLimited(g.retryAfter, 'Too many invites sent. Try again later.');
  }

  /**
   * The invite's email. One that doesn't go out undoes nothing: the invite stands (its person sees it once signed in with
   * a proved email), the admins see `mailFailed` on its row, and "resend" tries again.
   */
  private async mailInvite(account: AccountRow, team: TeamRow, inv: { id: string; email: string }, token: string): Promise<void> {
    let mail: TeamInviteRow['mail'] = 'sent';
    try {
      await this.ctx.messenger.sendInvite({ to: inv.email, teamName: team.name, invitedBy: account.email, link: `${this.ctx.config.joinUrl}/invite?token=${encodeURIComponent(token)}`, ttlDays: CLOUD_INVITE_TTL_DAYS });
    } catch (e) {
      mail = 'failed';
      this.ctx.log(`invite mail failed for ${inv.id}: ${errMessage(e)}`);
    }
    await this.ctx.repo.teamInvites.update(inv.id, { mail });
  }

  async invite(account: AccountRow, teamId: string, emailRaw: string, role: CloudTeamRole = 'member'): Promise<CloudTeam> {
    const { team } = await this.admin(account, teamId);
    const email = emailRaw.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw E.invalid('That isn’t an email address.');
    const now = this.ctx.clock();
    const people = await this.ctx.repo.teamMembers.find({ teamId });
    for (const m of people) if ((await this.ctx.repo.accounts.get(m.accountId))?.email === email) throw E.conflict(`${email} is on the team or invited already.`);
    if ((await this.ctx.repo.teamInvites.count({ teamId, email, status: 'open', expiresAt: { gt: now } })) > 0) throw E.conflict(`${email} is on the team or invited already.`);
    const sub = await subOf(this.ctx, { kind: 'team', id: teamId });
    const seats = Math.min(sub?.seats ?? 0, sub?.scheduledChange?.seats ?? sub?.seats ?? 0);
    if (await this.used(teamId) >= seats) throw E.seatLimit(`All ${seats} seats are taken. Add a seat first.`);
    this.mayMail(account, email);
    const token = newToken('invtok');
    const row: TeamInviteRow = { id: newId('inv'), teamId, email, role, tokenHash: sha256hex(token), invitedBy: account.email, since: now, expiresAt: now + INVITE_TTL_MS, status: 'open', mail: null };
    await this.ctx.repo.teamInvites.insert(row);
    await this.mailInvite(account, team, row, token);
    return this.fresh(account, teamId);
  }

  async resendInvite(account: AccountRow, teamId: string, inviteId: string): Promise<CloudTeam> {
    const { team } = await this.admin(account, teamId);
    const inv = await this.ctx.repo.teamInvites.get(inviteId);
    if (!inv || inv.teamId !== teamId || inv.status !== 'open') throw E.notFound('No such invite.');
    this.mayMail(account, inv.email);
    const now = this.ctx.clock();
    const token = newToken('invtok');
    await this.ctx.repo.teamInvites.update(inv.id, { tokenHash: sha256hex(token), since: now, expiresAt: now + INVITE_TTL_MS });
    await this.mailInvite(account, team, inv, token);
    return this.fresh(account, teamId);
  }

  /** removing someone or taking an invite back may drop their seat at the renewal; refused (nothing done) below the least seats or the people left */
  private async seatDrop(teamId: string): Promise<number | null> {
    const sub = await subOf(this.ctx, { kind: 'team', id: teamId });
    if (!sub) return null;
    const from = sub.scheduledChange?.seats ?? sub.seats ?? 0;
    const left = (await this.used(teamId)) - 1;
    if (from - 1 < CLOUD_TEAM_MEMBERS.min) throw E.seatLimit(`Their seat can’t be dropped: a team keeps at least ${CLOUD_TEAM_MEMBERS.min} seats. Remove them without dropping it.`);
    if (from - 1 < left) throw E.seatLimit(`Their seat can’t be dropped: the other ${left} seats are in use. Remove them without dropping it.`);
    return from - 1;
  }

  private async applyDrop(teamId: string, seats: number | null): Promise<void> {
    if (seats === null) return;
    const sub = await subOf(this.ctx, { kind: 'team', id: teamId });
    if (sub) await this.billing.scheduleSeats(sub, seats);
  }

  async revokeInvite(account: AccountRow, teamId: string, inviteId: string, dropSeat = false): Promise<CloudTeam> {
    await this.admin(account, teamId);
    const inv = await this.ctx.repo.teamInvites.get(inviteId);
    // gone already: the same answer, nothing more
    if (!inv || inv.teamId !== teamId || inv.status !== 'open') return this.fresh(account, teamId);
    const drop = dropSeat ? await this.seatDrop(teamId) : null;
    await this.ctx.repo.teamInvites.update(inv.id, { status: 'revoked' });
    await this.applyDrop(teamId, drop);
    return this.fresh(account, teamId);
  }

  async setMemberRole(account: AccountRow, teamId: string, memberId: string, role: CloudTeamRole): Promise<CloudTeam> {
    await this.admin(account, teamId);
    const m = await this.ctx.repo.teamMembers.get(`${teamId}:${memberId}`);
    if (!m) throw E.notFound('No such member.');
    if (m.role === 'admin' && role === 'member' && !(await this.isSuspended(teamId, memberId)) && (await this.admins(teamId)) === 1) throw E.lastAdmin();
    await this.applyRole(teamId, memberId, role);
    return this.fresh(account, teamId);
  }
  /** the same with nobody asked: for an operator, who checked it (src/ops/acts.ts) */
  async applyRole(teamId: string, memberId: string, role: CloudTeamRole): Promise<void> {
    // the card they paid for the team with goes first, so a stop between the two can't leave it behind
    if (role === 'member') await this.billing.dropCard(teamId, memberId);
    await this.ctx.repo.teamMembers.update(`${teamId}:${memberId}`, { role });
    const c = await this.ctx.repo.computers.one({ ownerKind: 'team', ownerId: teamId });
    if (c) await this.computers.memberRole(c.id, memberId, role === 'admin' ? 'owner' : 'full');
  }

  /**
   * The members panel (`CloudMemberSuspendRequestSchema`): an admin suspends a member, or lets them back in. Suspended,
   * the member keeps their place, role and seat; their devices lose the team's computer at once and nothing pairs for
   * them (`target`). Suspending needs a plan with the panel; letting back in never does (a team that moved down a plan
   * can still undo it). Never oneself (so an admin who can act always remains) nor the owner. A card of theirs that pays
   * for the team goes, and doesn't come back when they are let in again.
   */
  async suspendMember(account: AccountRow, teamId: string, memberId: string, suspended: boolean): Promise<CloudTeam> {
    await this.admin(account, teamId);
    const m = await this.ctx.repo.teamMembers.get(`${teamId}:${memberId}`);
    if (!m) throw E.notFound('No such member.');
    const st = await this.ctx.repo.teamMemberStates.get(m.id);
    // as asked already: the same answer, nothing more
    if (!!st?.suspendedAt === suspended) return this.fresh(account, teamId);
    const c = await this.ctx.repo.computers.one({ ownerKind: 'team', ownerId: teamId });
    if (suspended) {
      if (!cloudTeamHasMemberPanel((await subOf(this.ctx, { kind: 'team', id: teamId }))?.plan)) throw E.planFeature('Suspending a member comes with the bigger team plans. Pick a bigger plan, or remove them.');
      if (memberId === account.id) throw E.invalid('You can’t suspend yourself.');
      if ((await teamOwnerId(this.ctx, teamId)) === memberId) throw E.invalid('The team’s owner can’t be suspended.');
      await this.billing.dropCard(teamId, memberId);
      const now = this.ctx.clock();
      // their last use of the computer is kept: the pairings that say it go now
      const seen = c ? await this.computers.memberLastSeen(c.id, memberId) : 0;
      const row = { suspendedAt: now, suspendedBy: account.id, lastActiveAt: Math.max(st?.lastActiveAt ?? 0, seen) || null };
      if (st) await this.ctx.repo.teamMemberStates.update(st.id, row);
      else await this.ctx.repo.teamMemberStates.insert({ id: m.id, teamId, accountId: memberId, ...row });
    } else if (st) {
      await this.ctx.repo.teamMemberStates.update(st.id, { suspendedAt: null, suspendedBy: null });
    }
    if (c) await this.computers.memberSuspended(c.id, memberId, suspended);
    return this.fresh(account, teamId);
  }

  async removeMember(account: AccountRow, teamId: string, memberId: string, dropSeat = false): Promise<CloudTeam> {
    await this.admin(account, teamId);
    const m = await this.ctx.repo.teamMembers.get(`${teamId}:${memberId}`);
    // removed already: the same answer, no second seat dropped
    if (!m) return this.fresh(account, teamId);
    if (m.role === 'admin' && !(await this.isSuspended(teamId, memberId)) && (await this.admins(teamId)) === 1) throw E.lastAdmin();
    const drop = dropSeat ? await this.seatDrop(teamId) : null;
    await this.dropMember(teamId, m);
    await this.applyDrop(teamId, drop);
    // an admin who removed themselves sees the team as a non-member (read-only)
    if (memberId === account.id) return teamView(this.ctx, (await this.ctx.repo.teams.get(teamId))!, account.id);
    return this.fresh(account, teamId);
  }

  private async dropMember(teamId: string, m: TeamMemberRow): Promise<void> {
    const st = await this.ctx.repo.teamMemberStates.get(m.id);
    // the card they paid for the team with goes with them, and first, so a stop between the two can't leave it behind:
    // the others need one of their own by the next renewal, and are told
    await this.billing.dropCard(teamId, m.accountId, 'left');
    await this.ctx.repo.teamMembers.delete(m.id);
    // what the admins set for them goes with them: invited again, they start as any new member
    if (st) await this.ctx.repo.teamMemberStates.delete(st.id);
    const c = await this.ctx.repo.computers.one({ ownerKind: 'team', ownerId: teamId });
    // their devices lose the team's computer at once
    if (c) await this.computers.revokeMember(c.id, m.accountId);
    // and a suspension the computer holds is lifted there, or a later invite could never pair
    if (c && st?.suspendedAt) await this.computers.memberSuspended(c.id, m.accountId, false);
  }

  async leave(account: AccountRow, teamId: string): Promise<void> {
    const { me } = await this.member(account, teamId);
    if (me.role === 'admin' && !(await this.isSuspended(teamId, account.id)) && (await this.admins(teamId)) === 1) throw E.lastAdmin();
    await this.dropMember(teamId, me);
  }

  /* ---------------------------------------------------------- invites for me */

  /**
   * By its id (from the account's own list) for a proved email only. By the secret in the emailed link, an account that
   * hasn't proved it yet gets in too: that is what the link is for, and only its email had it. The link doesn't prove the
   * email for good, though: people pass invites on, and a proved email opens more than this team.
   */
  async acceptInvite(account: AccountRow, by: { inviteId?: string; token?: string }): Promise<CloudTeam> {
    if (by.inviteId && !account.emailVerified) throw E.emailUnverified();
    const now = this.ctx.clock();
    const inv = by.inviteId ? await this.ctx.repo.teamInvites.get(by.inviteId) : by.token ? await this.ctx.repo.teamInvites.one({ tokenHash: sha256hex(by.token) }) : undefined;
    // for another email, gone or lapsed: all one answer
    if (!inv || inv.status !== 'open' || inv.expiresAt < now || inv.email !== account.email) throw E.inviteInvalid();
    const team = await this.ctx.repo.teams.get(inv.teamId);
    if (!team || team.deletedAt) throw E.inviteInvalid();
    if (!(await this.ctx.repo.teamMembers.get(`${team.id}:${account.id}`))) {
      await this.ctx.repo.teamMembers.insert({ id: `${team.id}:${account.id}`, teamId: team.id, accountId: account.id, role: inv.role, since: now });
    }
    await this.ctx.repo.teamInvites.update(inv.id, { status: 'accepted' });
    return teamView(this.ctx, team, account.id);
  }

  /** what the invite page says: an open invite by the emailed link's secret, or nothing */
  async inviteByToken(token: string): Promise<{ team: string; by: string; email: string; admin: boolean; expiresAt: number } | undefined> {
    const inv = await this.ctx.repo.teamInvites.one({ tokenHash: sha256hex(token) });
    if (!inv || inv.status !== 'open' || inv.expiresAt < this.ctx.clock()) return undefined;
    const team = await this.ctx.repo.teams.get(inv.teamId);
    return team && !team.deletedAt ? { team: team.name, by: inv.invitedBy, email: inv.email, admin: inv.role === 'admin', expiresAt: inv.expiresAt } : undefined;
  }

  async declineInvite(account: AccountRow, inviteId: string): Promise<void> {
    if (!account.emailVerified) throw E.emailUnverified();
    const inv = await this.ctx.repo.teamInvites.get(inviteId);
    if (!inv || inv.status !== 'open' || inv.email !== account.email) throw E.inviteInvalid('This invite is gone.');
    await this.ctx.repo.teamInvites.update(inv.id, { status: 'declined' });
  }
}

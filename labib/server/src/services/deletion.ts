/**
 * Deleting an account (README "Deleting an account"). The person asks, proves again who they are and types their email;
 * or an operator does it for someone who wrote to support. Then:
 *  - at once: nothing is charged any more (services/leaving.ts), and nothing new can be bought;
 *  - `DELETE_WAIT_DAYS` days in which everything works as before and it can be called off;
 *  - then the worker deletes it (`run`), in steps that can each be done again: a crash halfway, or a server that doesn't
 *    answer, is taken up where it stopped. The account closes first, the person's details go next, the computer last.
 *
 * Every step names its rows by this account's id, or by its email where the row holds only that, compared whole.
 * What stays: payments (the law), with nothing but the account's id to say whose; the operators' audit; and the account's
 * row, emptied, so those ids point at something. Its email is free again: signing up with it makes a new account.
 */
import type { KeptMessage } from '../adapters/messaging';
import { enqueue, type Ctx } from '../context';
import type { AccountDeletionRow, AccountRow, ComputerRow, SubscriptionRow, TeamRow } from '../db/tables';
import { E } from '../errors';
import { DAY, MINUTE, errMessage } from '../util';
import type { AuthService } from './auth';
import type { ComputerService } from './computers';
import { cardOwner } from './leaving';
import { clearOffer } from './offer';
import { verifyPassword } from './passwords';
import type { TeamService } from './teams';
import { computerOf, subOf } from './views';

/** the days an asked-for deletion waits, and can be called off; the privacy page promises 30 at most, so there is time left when a server is down */
export const DELETE_WAIT_DAYS = 14;
/** later than this after its day, the operators hear that a deletion hasn't finished */
const LATE_MS = 2 * DAY;
/** another job is working on the computer: look again then */
const BUSY_MS = 2 * MINUTE;
/** emails about asking and calling off, for one account in 24 hours: doing both in turn mustn't use up the month's emails */
const MAILS_A_DAY = 4;
/** what a team's access log says in place of the member's email */
export const GONE_MEMBER = 'deleted account';

export type ProofWay = 'password' | 'code' | 'google';
export interface DeletionView { askedAt: number; deleteAt: number; /** it began: it can't be called off */ started: boolean; by: 'person' | 'operator' }
export interface DeletionInfo {
  deletion: DeletionView | null;
  waitDays: number;
  /** how this person can prove who they are; empty: they write to support */
  ways: ProofWay[];
  /** teams whose only admin they are, with other people on them: another admin first, or the team is deleted first */
  blockedBy: { id: string; name: string }[];
  /** teams that go with the account: nobody else is on them */
  teamsDeleted: { id: string; name: string }[];
  /** teams paid with this person's card, that others stay on: the others need a card of their own */
  teamsUnpaid: { id: string; name: string }[];
  /** the person's own paid plan runs to here; what is left when the account goes is not refunded by itself */
  paidUntil: number | null;
}

const tombstone = (id: string): string => `deleted+${id.toLowerCase()}@deleted.invalid`;
const date = (at: number, l: 'ar' | 'en'): string => new Intl.DateTimeFormat(l === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Riyadh' }).format(at);

export class DeletionService {
  constructor(private ctx: Ctx, private auth: AuthService, private computers: ComputerService, private teams: TeamService) {}

  /* ------------------------------------------------------------------ asking */

  async info(account: AccountRow): Promise<DeletionInfo> {
    const row = await this.ctx.repo.accountDeletions.get(account.id);
    const { blocked, alone, stay } = await this.places(account.id);
    const unpaid: TeamRow[] = [];
    for (const t of stay) {
      const sub = await subOf(this.ctx, { kind: 'team', id: t.id });
      if (sub?.recurringToken && !['expired', 'cancelled'].includes(sub.status) && (await cardOwner(this.ctx, sub)) === account.id) unpaid.push(t);
    }
    const own = await subOf(this.ctx, { kind: 'account', id: account.id });
    const pick = (t: TeamRow) => ({ id: t.id, name: t.name });
    return {
      deletion: row && row.status !== 'asking' && row.status !== 'undone' ? { askedAt: row.askedAt, deleteAt: row.deleteAt, started: row.status !== 'waiting', by: row.by } : null,
      waitDays: DELETE_WAIT_DAYS, ways: await this.ways(account),
      blockedBy: blocked.map(pick), teamsDeleted: alone.map(pick), teamsUnpaid: unpaid.map(pick),
      paidUntil: own && !own.free && own.status === 'active' ? own.periodEnd : null,
    };
  }

  /**
   * How this person can prove, now, who they are. A session alone isn't enough, however new: the link the app opens the
   * account page with makes one too, so whoever holds an unlocked phone has it. A code only where the email is known to be
   * theirs: for an address somebody merely typed, its code shows who owns the address, not who made the account.
   */
  async ways(account: AccountRow): Promise<ProofWay[]> {
    return [
      ...((await this.ctx.repo.passwords.get(account.id)) ? ['password' as const] : []),
      ...(this.ctx.config.otpSignIn && account.emailVerified ? ['code' as const] : []),
      ...(this.ctx.google && ((await this.ctx.repo.identities.count({ accountId: account.id })) > 0 || account.emailVerified) ? ['google' as const] : []),
    ];
  }

  /** the password or the emailed code is this account's (the caller counts the tries) */
  async prove(account: AccountRow, p: { password?: string; code?: string }): Promise<void> {
    if (p.password) {
      const pw = await this.ctx.repo.passwords.get(account.id);
      if (pw && (await verifyPassword(p.password, pw.hash))) return;
      throw E.badCredentials();
    }
    if (p.code && this.ctx.config.otpSignIn && account.emailVerified) {
      if ((await this.auth.verifyOtp(account.email, p.code)).id === account.id) return;
    }
    throw E.unauthorized('Prove it’s you: your password, or a code sent to your email.');
  }

  /** Google said who this is (the account page's round trip): is it this account? */
  async provedByGoogle(accountId: string, c: { sub: string; email: string; emailVerified: boolean }): Promise<boolean> {
    const known = await this.ctx.repo.identities.get(`google:${c.sub}`);
    if (known) return known.accountId === accountId;
    const a = await this.ctx.repo.accounts.get(accountId);
    return !!a && !a.deletedAt && a.emailVerified && c.emailVerified && a.email === c.email.toLowerCase();
  }

  /**
   * Ask for the account's deletion; the proof was checked by the caller. `confirm`: the account's email, typed. Asked again
   * it is the same request, with the same day.
   */
  async ask(accountId: string, confirm: string, by: 'person' | 'operator' = 'person'): Promise<DeletionView> {
    const account = await this.ctx.repo.accounts.get(accountId);
    if (!account || account.deletedAt) throw E.notFound('No such account.');
    if (confirm.trim().toLowerCase() !== account.email.toLowerCase()) throw E.invalid('That isn’t this account’s email.');
    if (account.emailVerified && this.ctx.config.panelOperators.some((o) => o.email === account.email.toLowerCase())) throw E.conflict('This account runs Labib’s admin panel. Take it out of PANEL_OPERATORS first.');
    const { blocked } = await this.places(account.id);
    if (blocked.length) throw E.lastAdmin(`You are the only admin of ${blocked.map((t) => t.name).join(', ')}. Make someone else an admin, or delete the team, then ask again.`);
    const now = this.ctx.clock();
    let fresh = false;
    const row = await this.ctx.repo.changeDeletion(
      { id: account.id, askedAt: now, deleteAt: now + DELETE_WAIT_DAYS * DAY, by, unproved: !account.emailVerified, status: 'asking', stopped: [], startedAt: null, doneAt: null },
      (r) => {
        if (r.status !== 'asking' && r.status !== 'undone') return null;
        fresh = true;
        return { status: 'waiting', by, unproved: !account.emailVerified, askedAt: now, deleteAt: now + DELETE_WAIT_DAYS * DAY };
      },
    );
    // (from here nothing is charged: `mayCharge` reads the row)
    await this.stopRenewals(account.id);
    if (fresh) {
      this.ctx.log(`account ${account.id} asked to be deleted (${by}); ${new Date(row.deleteAt).toISOString()}`);
      await this.mail(account, 'asked', row.deleteAt);
    }
    return { askedAt: row.askedAt, deleteAt: row.deleteAt, started: row.status !== 'waiting', by: row.by };
  }

  /** call it off, while it waits: the account goes on as it was, and a plan whose renewal this stopped renews again */
  async undo(accountId: string): Promise<void> {
    let off = false;
    const row = await this.ctx.repo.accountDeletions.get(accountId);
    if (!row) throw E.conflict('This account isn’t set to be deleted.');
    const after = await this.ctx.repo.changeDeletion(row, (r) => { off = r.status === 'waiting' || r.status === 'undone'; return off ? { status: 'undone' } : null; });
    if (!off) throw E.conflict('This account is being deleted: it can’t be called off any more.');
    for (const id of after.stopped) {
      const sub = await this.ctx.repo.subscriptions.get(id);
      if (sub?.status === 'active' && sub.cancelAtPeriodEnd) await this.ctx.repo.subscriptions.update(id, { cancelAtPeriodEnd: false, updatedAt: this.ctx.clock() });
    }
    await this.ctx.repo.accountDeletions.deleteWhere({ id: accountId, status: 'undone' });
    this.ctx.log(`account ${accountId}: its deletion was called off`);
    const account = await this.ctx.repo.accounts.get(accountId);
    if (account) await this.mail(account, 'undone', row.askedAt);
  }

  /**
   * Anyone can make an account with an address that isn't theirs, and ask for its deletion. When the address's owner has
   * come since (Google, a code or a reset link proved the email, and the password of then is gone), the account is theirs
   * and so is the choice. Someone who confirmed their own email meanwhile kept their password, and their request stands.
   */
  private async changedHands(r: AccountDeletionRow): Promise<boolean> {
    if (!r.unproved || r.by !== 'person' || r.status !== 'waiting') return false;
    if (!(await this.ctx.repo.accounts.get(r.id))?.emailVerified) return false;
    const pw = await this.ctx.repo.passwords.get(r.id);
    return !pw || pw.updatedAt > r.askedAt;
  }

  /** the plans that end with this account don't renew: its own, and those of teams nobody else is on. Which ones is kept, for `undo` */
  private async stopRenewals(accountId: string): Promise<void> {
    const { alone } = await this.places(accountId);
    for (const o of [{ kind: 'account' as const, id: accountId }, ...alone.map((t) => ({ kind: 'team' as const, id: t.id }))]) {
      const sub = await subOf(this.ctx, o);
      if (!sub || sub.free || sub.status !== 'active' || sub.cancelAtPeriodEnd) continue;
      const row = (await this.ctx.repo.accountDeletions.get(accountId))!;
      // written down before it is done: a crash between leaves an entry `undo` can act on
      await this.ctx.repo.changeDeletion(row, (r) => ({ stopped: [...new Set([...r.stopped, sub.id])] }));
      await this.ctx.repo.subscriptions.update(sub.id, { cancelAtPeriodEnd: true, updatedAt: this.ctx.clock() });
    }
  }

  /**
   * The teams this person is on, by what their going means: `alone` go with the account; `blocked` have other people and no
   * other admin who can act; on the rest (`stay`) they are one member less. A team its owner deleted already
   * (archived) that no other admin could bring back goes too, whoever is still on it.
   */
  private async places(accountId: string): Promise<{ alone: TeamRow[]; blocked: TeamRow[]; stay: TeamRow[] }> {
    const out = { alone: [] as TeamRow[], blocked: [] as TeamRow[], stay: [] as TeamRow[] };
    for (const m of await this.ctx.repo.teamMembers.find({ accountId })) {
      const team = await this.ctx.repo.teams.get(m.teamId);
      if (!team || team.deletedAt) continue;
      const others = await this.others(team.id, accountId);
      const acting = others.filter((o) => o.admin && !o.suspended).length > 0;
      if (!others.length) out.alone.push(team);
      else if (acting) out.stay.push(team);
      else if ((await this.ctx.repo.teamSpaces.get(team.id))?.archivedAt) out.alone.push(team);
      // someone who isn't an acting admin here leaves as anyone does (and there is one: a team always has)
      else if (m.role !== 'admin' || (await this.teams.isSuspended(team.id, accountId))) out.stay.push(team);
      else out.blocked.push(team);
    }
    return out;
  }
  private async others(teamId: string, accountId: string): Promise<{ accountId: string; admin: boolean; suspended: boolean }[]> {
    const out = [];
    for (const m of await this.ctx.repo.teamMembers.find({ teamId }, { orderBy: ['since', 'asc'] })) {
      if (m.accountId === accountId) continue;
      const a = await this.ctx.repo.accounts.get(m.accountId);
      if (!a || a.deletedAt) continue;
      out.push({ accountId: m.accountId, admin: m.role === 'admin', suspended: await this.teams.isSuspended(teamId, m.accountId) });
    }
    return out;
  }

  /* ---------------------------------------------------------------- deleting */

  /** hourly: a job for each account whose day has come (also one whose job gave up before), and word to the operators of one that is late */
  async sweep(): Promise<void> {
    const now = this.ctx.clock();
    // called off, and the process stopped in between
    for (const r of await this.ctx.repo.accountDeletions.find({ status: 'undone' })) await this.undo(r.id).catch((e) => this.ctx.log(`calling off the deletion of ${r.id} failed: ${errMessage(e)}`));
    for (const r of await this.ctx.repo.accountDeletions.find({ status: 'waiting', unproved: true })) {
      if (await this.changedHands(r)) await this.undo(r.id).catch((e) => this.ctx.log(`calling off the deletion of ${r.id} failed: ${errMessage(e)}`));
    }
    // asked for, and the process stopped before it was taken down: it wasn't
    await this.ctx.repo.accountDeletions.deleteWhere({ status: 'asking', askedAt: { lt: now - DAY } });
    const due = await this.ctx.repo.accountDeletions.find({ status: { in: ['waiting', 'running'] }, deleteAt: { lte: now } });
    for (const r of due) await enqueue(this.ctx, 'account.delete', { accountId: r.id }, { key: `account.delete:${r.id}` });
    await this.ctx.alerts.state('deletion:late', 'An account that should be deleted isn’t yet', due.filter((r) => r.deleteAt < now - LATE_MS)
      .map((r) => ({ key: r.id, text: `account ${r.id}, asked for on ${date(r.askedAt, 'en')}. Promised within 30 days of that; the job account.delete says why in the log` })));
  }

  /**
   * Delete the account, or go on with it. Answers when to look again if its computer is being worked on by another job,
   * null when it is done (or was called off). Throws when a computer can't be deleted now: the job tries again.
   */
  async run(accountId: string): Promise<number | null> {
    const { repo } = this.ctx;
    const now = this.ctx.clock();
    const first = await repo.accountDeletions.get(accountId);
    if (!first) return null;
    if (await this.changedHands(first)) { await this.undo(accountId); return null; }
    // from here it can't be called off; of an undo at the same moment one wins
    const row = await repo.changeDeletion(first, (r) => (r.status === 'waiting' && r.deleteAt <= now ? { status: 'running', startedAt: now } : null));
    if (row.status !== 'running') return null;
    const account = await repo.accounts.get(accountId);
    if (!account) { await repo.accountDeletions.update(accountId, { status: 'done', doneAt: now }); return null; }

    // 1. closed: every way in, and every session, reads this
    if (!account.deletedAt) await repo.accounts.update(accountId, { deletedAt: now });
    // 2. money: the plan is over and no card is kept, on this account's plan or on a team's it paid for
    const own = await subOf(this.ctx, { kind: 'account', id: accountId });
    if (own) await this.endSub(own, now);
    await this.forgetCards(accountId, now);
    // 3. the ways in
    await repo.sessions.deleteWhere({ accountId });
    await repo.panelSessions.deleteWhere({ accountId });
    await repo.grants.deleteWhere({ accountId });
    await repo.appRequests.deleteWhere({ accountId });
    await repo.passwords.delete(accountId);
    await repo.identities.deleteWhere({ accountId });
    // 4. the teams; those that go with the account are deleted below, with its computer
    const going = await this.leaveTeams(account, now);
    // 5. the person's name, email and number, wherever they are; then the account's own row
    if (account.email !== tombstone(accountId)) {
      await this.mail(account, 'deleted', row.askedAt);
      await this.forgetPerson(account);
    }
    // 6. what else is kept by the account's id
    await repo.voiceUsage.delete(accountId);
    await repo.voicePurchases.deleteWhere({ accountId });
    await repo.runners.delete(accountId);
    await repo.sealed.delete(accountId);
    await repo.joinRequests.deleteWhere({ accountId });
    for (const p of await repo.payments.find({ accountId })) {
      const { teamName, returnTo, ...meta } = p.meta;
      if (teamName !== undefined || returnTo !== undefined) await repo.payments.update(p.id, { meta });
    }
    // 7. the computers with their volumes and copies: last, since a server may be down for a while
    let again: number | null = null;
    const mine = await computerOf(this.ctx, { kind: 'account', id: accountId });
    if (mine && !(await this.deleteComputer(mine, now))) again = now + BUSY_MS;
    for (const t of going) if (!(await this.deleteTeam(t, accountId, now))) again = now + BUSY_MS;
    if (again !== null) return again;
    await repo.teamMemberStates.deleteWhere({ accountId });
    await repo.teamMembers.deleteWhere({ accountId });
    await repo.accountDeletions.update(accountId, { status: 'done', doneAt: this.ctx.clock(), stopped: [] });
    this.ctx.log(`account ${accountId} deleted`);
    return null;
  }

  private async endSub(sub: SubscriptionRow, now: number): Promise<void> {
    if (sub.status !== 'expired' || sub.recurringToken) {
      await this.ctx.repo.subscriptions.update(sub.id, { status: 'expired', endedAt: sub.endedAt ?? now, recurringToken: null, scheduledChange: null, cancelAtPeriodEnd: true, free: null, updatedAt: now });
    }
    await clearOffer(this.ctx, sub.id);
  }

  /** the card this person paid a team's plan with, also of a team they left since; a card another admin put there stays */
  private async forgetCards(accountId: string, now: number): Promise<void> {
    const ids = new Set((await this.ctx.repo.payments.find({ accountId, purpose: 'checkout', status: 'approved' })).map((p) => p.subscriptionId).filter((x): x is string => !!x));
    for (const id of ids) {
      const sub = await this.ctx.repo.subscriptions.get(id);
      if (sub?.recurringToken && (await cardOwner(this.ctx, sub)) === accountId) await this.ctx.repo.subscriptions.update(id, { recurringToken: null, updatedAt: now });
    }
  }

  /** off every team; answers those that go with the account */
  private async leaveTeams(account: AccountRow, now: number): Promise<TeamRow[]> {
    const { alone, blocked, stay } = await this.places(account.id);
    // became the only admin while it waited (the other one left): the longest-standing member takes over, and the operators hear of it
    for (const t of blocked) {
      const heir = (await this.others(t.id, account.id)).find((o) => !o.suspended);
      if (heir) {
        await this.teams.setMemberRole(account, t.id, heir.accountId, 'admin');
        void this.ctx.alerts.event('deletion:team', 'A team’s only admin deleted their account', { key: t.id, text: `team ${t.id}: ${heir.accountId}, its longest-standing member, is its admin now` });
        stay.push(t);
      } else alone.push(t); // everyone left on it is suspended, so nobody could open or keep it: it goes too
    }
    for (const t of stay) {
      const c = await computerOf(this.ctx, { kind: 'team', id: t.id });
      if (c) await this.computers.revokeMember(c.id, account.id); // before the place goes: after a crash there is still a place to find
      await this.teams.leave(account, t.id);
    }
    // a team that goes: nobody joins it meanwhile, and its plan is over
    for (const t of alone) {
      const sub = await subOf(this.ctx, { kind: 'team', id: t.id });
      if (sub) await this.endSub(sub, now);
      await this.ctx.repo.joinCodes.deleteWhere({ teamId: t.id });
      await this.ctx.repo.teamInvites.deleteWhere({ teamId: t.id });
    }
    return alone;
  }

  private async forgetPerson(a: AccountRow): Promise<void> {
    const { repo } = this.ctx;
    // codes go whoever asked for them: a sign-up sends one to its address by itself, proved or not (at worst its owner,
    // signing in at this very minute, asks for another)
    await repo.otps.deleteWhere({ identifier: a.phone ? { in: [a.email, a.phone] } : a.email });
    // an invite is this person's only if the address is known to be
    if (a.emailVerified) await repo.teamInvites.deleteWhere({ email: a.email });
    for (const i of await repo.teamInvites.find({ invitedBy: a.email })) await repo.teamInvites.update(i.id, { invitedBy: '' });
    // a team computer's access log names who paired a device by their email: that whole value, never a part of a longer one
    for (const l of await repo.accessLog.find({ reason: a.email })) await repo.accessLog.update(l.id, { reason: GONE_MEMBER });
    await repo.accounts.update(a.id, { email: tombstone(a.id), phone: null, name: null, timeZone: null, locale: null, emailVerified: false });
  }

  /** its machine, volume and copies, and what this server kept of it. False: another job is at work on it, try again */
  private async deleteComputer(c: ComputerRow, now: number): Promise<boolean> {
    const { repo } = this.ctx;
    // on its way to another server: the move sees this deletion, ends or finishes first, and is over soon
    if (c.moving || (await repo.moves.one({ live: c.id }))) return false;
    // what waits for this computer has nothing to do any more; what runs (making it, a copy) is let finish, or the machine it makes would be nobody's
    for (const j of await repo.jobs.find({ status: { in: ['queued', 'running'] } })) {
      if (j.payload.computerId !== c.id) continue;
      if (j.status === 'running' && (j.lockedUntil ?? 0) > now) return false;
      // (taken by another process since it was read: it runs now)
      if (!(await repo.jobs.deleteWhere({ id: j.id, status: j.status, attempts: j.attempts }))) return false;
    }
    const fresh = await repo.computers.get(c.id);
    if (fresh && fresh.state !== 'deleted') {
      await repo.computers.update(c.id, { state: 'export-only', exportUntil: null });
      await this.computers.runDelete(c.id);
    }
    // the copy a move left on the server before goes with it: not done until it has (or its server was given up after a week, and the operators told)
    await this.computers.moves?.dropCopiesOf(c.id);
    if (await repo.moves.one({ computerId: c.id, copy: 'kept' })) return false;
    for (const m of await repo.moves.find({ computerId: c.id })) await repo.jobs.deleteWhere({ key: { in: [`move:${m.id}`, `move-clean:${m.id}`] }, status: 'queued' });
    await repo.moves.deleteWhere({ computerId: c.id });
    await repo.pairings.deleteWhere({ computerId: c.id });
    await repo.notices.deleteWhere({ computerId: c.id });
    await repo.relayRooms.deleteWhere({ computerId: c.id });
    await repo.accessLog.deleteWhere({ computerId: c.id });
    await repo.computers.delete(c.id);
    return true;
  }

  private async deleteTeam(t: TeamRow, accountId: string, now: number): Promise<boolean> {
    const { repo } = this.ctx;
    const c = await computerOf(this.ctx, { kind: 'team', id: t.id });
    if (c && !(await this.deleteComputer(c, now))) return false;
    await repo.voiceUsage.delete(t.id);
    await repo.joinRequests.deleteWhere({ teamId: t.id });
    await repo.teamMemberStates.deleteWhere({ teamId: t.id });
    await repo.teamSpaces.delete(t.id);
    await repo.jobs.deleteWhere({ key: `purge:${t.id}`, status: 'queued' });
    // the person's own place stays until the account is done: it is how a run after a crash finds the team
    for (const m of await repo.teamMembers.find({ teamId: t.id })) if (m.accountId !== accountId) await repo.teamMembers.delete(m.id);
    await repo.teams.update(t.id, { deletedAt: now, name: '' });
    return true;
  }

  /* ------------------------------------------------------------------- mails */

  /** to the person; one that can't be sent stops nothing */
  private async mail(a: AccountRow, what: 'asked' | 'undone' | 'deleted', at: number): Promise<void> {
    if (!this.ctx.keptMailer.configured) return;
    if (what !== 'deleted') {
      const now = this.ctx.clock();
      let place = false;
      for (let i = 0; i < MAILS_A_DAY && !place; i++) place = await this.ctx.repo.beat(`deletion-mail:${a.id}:${i}`, now, DAY);
      if (!place) { this.ctx.log(`the ${what} email of deletion ${a.id} was left out: ${MAILS_A_DAY} went today`); return; }
    }
    const link = `${this.ctx.config.publicUrl}/account/delete`;
    const support = this.ctx.config.SUPPORT_EMAIL;
    const say = {
      asked: {
        en: { subject: `Your Labib account will be deleted on ${date(at, 'en')}`, text: `You asked for your Labib account to be deleted. On ${date(at, 'en')} we delete it with its cloud computer, the files and agents on it, and their copies. It can't be brought back after that.\n\nUntil then everything works as before, and your plan won't renew. What is on your own computer stays there.\n\nChanged your mind, or wasn't it you? Call it off here:\n${link}\n\nIf you can't sign in, write to ${support}.` },
        ar: { subject: `سيُحذف حسابك في لبيب يوم ${date(at, 'ar')}`, text: `طلبت حذف حسابك في لبيب. في ${date(at, 'ar')} نحذفه مع كمبيوتره السحابي وما عليه من ملفات ووكلاء ونسخها، ولا يمكن استرجاعه بعد ذلك.\n\nحتى ذلك اليوم يعمل كل شيء كما كان، ولن تتجدد باقتك. ويبقى ما على كمبيوترك كما هو.\n\nغيّرت رأيك، أو لم تطلب ذلك؟ ألغِ الحذف من هنا:\n${link}\n\nإن لم تستطع تسجيل الدخول فاكتب إلى ${support}.` },
      },
      undone: {
        en: { subject: 'Your Labib account stays', text: 'The deletion of your Labib account was called off. Everything stays as it was, and your plan renews as before.' },
        ar: { subject: 'لم يُحذف حسابك في لبيب', text: 'أُلغي حذف حسابك في لبيب. يبقى كل شيء كما كان، وتتجدد باقتك كالمعتاد.' },
      },
      deleted: {
        en: { subject: 'Your Labib account is deleted', text: `Your Labib account is closed and your data is being deleted. We keep only the records of payments, as the law requires, without your name or email.\n\nThis is the last email about it. Questions: ${support}` },
        ar: { subject: 'حُذف حسابك في لبيب', text: `أُغلق حسابك في لبيب، ونحذف بياناتك الآن. نحتفظ بسجلات المدفوعات وحدها كما يلزمنا النظام، دون اسمك أو بريدك.\n\nهذه آخر رسالة بشأنه. للأسئلة: ${support}` },
      },
    }[what];
    const l = a.locale === 'ar' || a.locale === 'en' ? a.locale : null;
    const m: KeptMessage = {
      key: `deletion:${a.id}:${what}:${at}`, to: a.email, locale: l,
      ...(l ? say[l] : { subject: `${say.ar.subject} | ${say.en.subject}`, text: `${say.ar.text}\n\n---\n\n${say.en.text}` }),
    };
    await this.ctx.keptMailer.sendKept(m).catch((e) => this.ctx.log(`the ${what} email of deletion ${a.id} was not sent: ${errMessage(e)}`));
  }
}


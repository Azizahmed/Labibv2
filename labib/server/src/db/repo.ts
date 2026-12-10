import pg from 'pg';
import { MemoryTable } from './memory';
import { migrate, PgTable } from './pg';
import * as T from './tables';
import type { Table } from './table';

/** All tables, plus the few operations that must be atomic in the database. */
export interface Repo {
  accounts: Table<T.AccountRow>;
  sessions: Table<T.SessionRow>;
  otps: Table<T.OtpRow>;
  grants: Table<T.GrantRow>;
  teams: Table<T.TeamRow>;
  teamMembers: Table<T.TeamMemberRow>;
  teamInvites: Table<T.TeamInviteRow>;
  subscriptions: Table<T.SubscriptionRow>;
  payments: Table<T.PaymentRow>;
  paymentEvents: Table<T.PaymentEventRow>;
  computers: Table<T.ComputerRow>;
  notices: Table<T.NoticeRow>;
  pairings: Table<T.PairingRow>;
  accessLog: Table<T.AccessLogRow>;
  jobs: Table<T.JobRow>;
  relayRooms: Table<T.RelayRoomRow>;
  teamSpaces: Table<T.TeamSpaceRow>;
  joinCodes: Table<T.JoinCodeRow>;
  joinRequests: Table<T.JoinRequestRow>;
  teamMemberStates: Table<T.TeamMemberStateRow>;
  identities: Table<T.IdentityRow>;
  passwords: Table<T.PasswordRow>;
  panelOperators: Table<T.PanelOperatorRow>;
  panelSessions: Table<T.PanelSessionRow>;
  panelAudit: Table<T.PanelAuditRow>;
  /** take the oldest queued job that is due (or whose lock ran out): it is `running` and locked for `lockMs` */
  claimJob(now: number, lockMs: number): Promise<T.JobRow | undefined>;
  /** count one guess at a sign-in code, if it has fewer than `max` and isn't used: the row after, or undefined (atomic) */
  takeOtpAttempt(id: string, max: number): Promise<T.OtpRow | undefined>;
  /** mark a sign-in code used, if it wasn't: true when this call used it (atomic) */
  consumeOtp(id: string, at: number): Promise<boolean>;
  close(): Promise<void>;
}

export function memoryRepo(): Repo {
  const tables = {
    accounts: new MemoryTable(T.accounts), sessions: new MemoryTable(T.sessions), otps: new MemoryTable(T.otps), grants: new MemoryTable(T.grants),
    teams: new MemoryTable(T.teams), teamMembers: new MemoryTable(T.teamMembers), teamInvites: new MemoryTable(T.teamInvites),
    subscriptions: new MemoryTable(T.subscriptions), payments: new MemoryTable(T.payments), paymentEvents: new MemoryTable(T.paymentEvents),
    computers: new MemoryTable(T.computers), notices: new MemoryTable(T.notices), pairings: new MemoryTable(T.pairings), accessLog: new MemoryTable(T.accessLog),
    jobs: new MemoryTable(T.jobs), relayRooms: new MemoryTable(T.relayRooms),
    teamSpaces: new MemoryTable(T.teamSpaces), joinCodes: new MemoryTable(T.joinCodes), joinRequests: new MemoryTable(T.joinRequests), teamMemberStates: new MemoryTable(T.teamMemberStates),
    identities: new MemoryTable(T.identities), passwords: new MemoryTable(T.passwords),
    panelOperators: new MemoryTable(T.panelOperators), panelSessions: new MemoryTable(T.panelSessions), panelAudit: new MemoryTable(T.panelAudit),
  };
  return {
    ...tables,
    async claimJob(now, lockMs) {
      const due = await tables.jobs.find({}, { orderBy: ['runAt', 'asc'] });
      const j = due.find((x) => (x.status === 'queued' && x.runAt <= now) || (x.status === 'running' && (x.lockedUntil ?? 0) <= now));
      if (!j) return undefined;
      return tables.jobs.update(j.id, { status: 'running', lockedUntil: now + lockMs, attempts: j.attempts + 1 });
    },
    // read and write with no await between them: one step, as the SQL's single UPDATE is
    takeOtpAttempt: (id, max) => tables.otps.mutate(id, (r) => (r.consumedAt === null && r.attempts < max ? { attempts: r.attempts + 1 } : null)),
    consumeOtp: async (id, at) => !!(await tables.otps.mutate(id, (r) => (r.consumedAt === null ? { consumedAt: at } : null))),
    async close() { /* nothing to close */ },
  };
}

export async function pgRepo(url: string): Promise<Repo & { pool: pg.Pool }> {
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  await migrate(pool);
  const tables = {
    accounts: new PgTable(pool, T.accounts), sessions: new PgTable(pool, T.sessions), otps: new PgTable(pool, T.otps), grants: new PgTable(pool, T.grants),
    teams: new PgTable(pool, T.teams), teamMembers: new PgTable(pool, T.teamMembers), teamInvites: new PgTable(pool, T.teamInvites),
    subscriptions: new PgTable(pool, T.subscriptions), payments: new PgTable(pool, T.payments), paymentEvents: new PgTable(pool, T.paymentEvents),
    computers: new PgTable(pool, T.computers), notices: new PgTable(pool, T.notices), pairings: new PgTable(pool, T.pairings), accessLog: new PgTable(pool, T.accessLog),
    jobs: new PgTable(pool, T.jobs), relayRooms: new PgTable(pool, T.relayRooms),
    teamSpaces: new PgTable(pool, T.teamSpaces), joinCodes: new PgTable(pool, T.joinCodes), joinRequests: new PgTable(pool, T.joinRequests), teamMemberStates: new PgTable(pool, T.teamMemberStates),
    identities: new PgTable(pool, T.identities), passwords: new PgTable(pool, T.passwords),
    panelOperators: new PgTable(pool, T.panelOperators), panelSessions: new PgTable(pool, T.panelSessions), panelAudit: new PgTable(pool, T.panelAudit),
  };
  return {
    ...tables,
    pool,
    async claimJob(now, lockMs) {
      const r = await pool.query(
        `UPDATE jobs SET status = 'running', locked_until = $1, attempts = attempts + 1
         WHERE id = (SELECT id FROM jobs WHERE (status = 'queued' AND run_at <= $2) OR (status = 'running' AND locked_until <= $2)
                     ORDER BY run_at ASC FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING id`,
        [now + lockMs, now],
      );
      return r.rows[0] ? tables.jobs.get(r.rows[0].id as string) : undefined;
    },
    async takeOtpAttempt(id, max) {
      const r = await pool.query(`UPDATE ${T.otps.name} SET attempts = attempts + 1 WHERE id = $1 AND attempts < $2 AND consumed_at IS NULL RETURNING id`, [id, max]);
      return r.rows[0] ? tables.otps.get(id) : undefined;
    },
    async consumeOtp(id, at) {
      const r = await pool.query(`UPDATE ${T.otps.name} SET consumed_at = $2 WHERE id = $1 AND consumed_at IS NULL`, [id, at]);
      return (r.rowCount ?? 0) > 0;
    },
    async close() { await pool.end(); },
  };
}

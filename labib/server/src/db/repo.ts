import pg from 'pg';
import { MemoryTable } from './memory';
import { migrate, PgTable } from './pg';
import { clone } from '../util';
import * as T from './tables';
import { UniqueViolation, type Table, type Where } from './table';

export interface BillingNow { sub?: T.SubscriptionRow; pay?: T.PaymentRow; open: T.PaymentRow[] }
export interface BillingStep { sub?: Partial<T.SubscriptionRow>; pay?: Partial<T.PaymentRow>; insert?: T.PaymentRow }
const openCharges = (subscriptionId: string): Where<T.PaymentRow> => ({ subscriptionId, status: 'pending', purpose: { in: ['renewal', 'upgrade'] } });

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
  opsRecords: Table<T.OpsRecordRow>;
  opsEvents: Table<T.OpsEventRow>;
  panelMembers: Table<T.PanelMemberRow>;
  panelOperators: Table<T.PanelOperatorRow>;
  panelSessions: Table<T.PanelSessionRow>;
  panelAudit: Table<T.PanelAuditRow>;
  voiceUsage: Table<T.VoiceUsageRow>;
  voicePurchases: Table<T.VoicePurchaseRow>;
  photoUsage: Table<T.PhotoUsageRow>;
  photoPurchases: Table<T.PhotoPurchaseRow>;
  subscriptionOffers: Table<T.SubscriptionOfferRow>;
  computeHosts: Table<T.ComputeHostRow>;
  hostEnrolTokens: Table<T.HostEnrolTokenRow>;
  runners: Table<T.RunnerRow>;
  sealed: Table<T.SealedRow>;
  appRequests: Table<T.AppRequestRow>;
  moves: Table<T.MoveRow>;
  offsiteCopies: Table<T.OffsiteRow>;
  /** change a computer, or a move, by what its row says now: the row after, or undefined when `f` changed nothing (atomic) */
  changeComputer(id: string, f: (row: T.ComputerRow) => Partial<T.ComputerRow> | null): Promise<T.ComputerRow | undefined>;
  /** the same for a computer's copy off its server */
  changeOffsite(id: string, f: (row: T.OffsiteRow) => Partial<T.OffsiteRow> | null): Promise<T.OffsiteRow | undefined>;
  changeMove(id: string, f: (row: T.MoveRow) => Partial<T.MoveRow> | null): Promise<T.MoveRow | undefined>;
  /** the same for an order */
  changePayment(id: string, f: (row: T.PaymentRow) => Partial<T.PaymentRow> | null): Promise<T.PaymentRow | undefined>;
  /**
   * One step of a subscription's money, by what its row, its open charges (renewals and plan changes still `pending`) and,
   * with `orderId`, that order say now: changes to both and a new order, all or nothing, one step at a time for a
   * subscription whoever asks. `f` answers null to change nothing.
   */
  changeBilling(subscriptionId: string, orderId: string | null, f: (now: BillingNow) => BillingStep | null): Promise<BillingNow & { changed: boolean }>;
  alerts: Table<T.AlertRow>;
  accountDeletions: Table<T.AccountDeletionRow>;
  pulses: Table<T.PulseRow>;
  freeModels: Table<T.FreeModelsRow>;
  /**
   * Change an account's runner lease by what it says now (made first as `fresh` when there is none): the row after.
   * Atomic: of two copies that ask at once, the second sees what the first got. `f` answers null to change nothing.
   */
  changeRunner(fresh: T.RunnerRow, f: (row: T.RunnerRow) => Partial<T.RunnerRow> | null): Promise<T.RunnerRow>;
  /** the same for a count of included photos: of two that ask for the last one, one gets it */
  changePhotoUsage(fresh: T.PhotoUsageRow, f: (row: T.PhotoUsageRow) => Partial<T.PhotoUsageRow> | null): Promise<T.PhotoUsageRow>;
  /** the same for an account's asked-for deletion: of calling it off and starting it, one wins */
  changeDeletion(fresh: T.AccountDeletionRow, f: (row: T.AccountDeletionRow) => Partial<T.AccountDeletionRow> | null): Promise<T.AccountDeletionRow>;
  /** the same for one problem the operators are told about */
  changeAlert(fresh: T.AlertRow, f: (row: T.AlertRow) => Partial<T.AlertRow> | null): Promise<T.AlertRow>;
  /** note that `id` happened `at`, unless it did less than `gapMs` before: true for the one call that noted it (atomic) */
  beat(id: string, at: number, gapMs: number): Promise<boolean>;
  /** the same for an account's sealed shelf */
  changeSealed(fresh: T.SealedRow, f: (row: T.SealedRow) => Partial<T.SealedRow> | null): Promise<T.SealedRow>;
  /**
   * Change an account's spoken-replies counters by what they hold now (made at zero the first time): the row after.
   * Atomic: two readings that end together are both counted.
   */
  voiceCharge(accountId: string, now: number, f: (row: T.VoiceUsageRow) => Partial<T.VoiceUsageRow>): Promise<T.VoiceUsageRow>;
  /** take the oldest queued job that is due (or whose lock ran out), optionally filtered by `kind`: it is `running` and locked for `lockMs` */
  claimJob(now: number, lockMs: number, kind?: string): Promise<T.JobRow | undefined>;
  /** count one guess at a sign-in code, if it has fewer than `max` and isn't used: the row after, or undefined (atomic) */
  takeOtpAttempt(id: string, max: number): Promise<T.OtpRow | undefined>;
  /** mark a sign-in code used, if it wasn't: true when this call used it (atomic) */
  consumeOtp(id: string, at: number): Promise<boolean>;
  /** answer or take back a browser's request that still waits: false when it was answered or ran out meanwhile (atomic) */
  settleAppRequest(id: string, patch: { status: T.AppRequestRow['status']; answeredAt: number; sealed?: string | null; expiresAt?: number }, now: number): Promise<boolean>;
  /** take an approved request, once: the row with its sealed pairing, which then leaves the table; undefined when there is none to take (atomic) */
  takeAppRequest(id: string, now: number): Promise<T.AppRequestRow | undefined>;
  close(): Promise<void>;
}

const zeroVoiceUsage = (id: string, now: number): T.VoiceUsageRow => ({ id, freeUsedMs: 0, planUsedMs: 0, planWindowStart: null, boughtUsedMs: 0, updatedAt: now });

export function memoryRepo(): Repo {
  const tables = {
    accounts: new MemoryTable(T.accounts), sessions: new MemoryTable(T.sessions), otps: new MemoryTable(T.otps), grants: new MemoryTable(T.grants),
    teams: new MemoryTable(T.teams), teamMembers: new MemoryTable(T.teamMembers), teamInvites: new MemoryTable(T.teamInvites),
    subscriptions: new MemoryTable(T.subscriptions), payments: new MemoryTable(T.payments), paymentEvents: new MemoryTable(T.paymentEvents),
    computers: new MemoryTable(T.computers), notices: new MemoryTable(T.notices), pairings: new MemoryTable(T.pairings), accessLog: new MemoryTable(T.accessLog),
    jobs: new MemoryTable(T.jobs), relayRooms: new MemoryTable(T.relayRooms),
    teamSpaces: new MemoryTable(T.teamSpaces), joinCodes: new MemoryTable(T.joinCodes), joinRequests: new MemoryTable(T.joinRequests), teamMemberStates: new MemoryTable(T.teamMemberStates),
    identities: new MemoryTable(T.identities), passwords: new MemoryTable(T.passwords),
    opsRecords: new MemoryTable(T.opsRecords), opsEvents: new MemoryTable(T.opsEvents), panelMembers: new MemoryTable(T.panelMembers),
    panelOperators: new MemoryTable(T.panelOperators), panelSessions: new MemoryTable(T.panelSessions), panelAudit: new MemoryTable(T.panelAudit),
    voiceUsage: new MemoryTable(T.voiceUsage), voicePurchases: new MemoryTable(T.voicePurchases), photoUsage: new MemoryTable(T.photoUsage), photoPurchases: new MemoryTable(T.photoPurchases), subscriptionOffers: new MemoryTable(T.subscriptionOffers),
    computeHosts: new MemoryTable(T.computeHosts), hostEnrolTokens: new MemoryTable(T.hostEnrolTokens),
    runners: new MemoryTable(T.runners),
    sealed: new MemoryTable(T.sealed),
    appRequests: new MemoryTable(T.appRequests),
    moves: new MemoryTable(T.moves), offsiteCopies: new MemoryTable(T.offsiteCopies),
    accountDeletions: new MemoryTable(T.accountDeletions), alerts: new MemoryTable(T.alerts), pulses: new MemoryTable(T.pulses), freeModels: new MemoryTable(T.freeModels),
  };
  return {
    ...tables,
    async claimJob(now, lockMs, kind) {
      const due = await tables.jobs.find({}, { orderBy: ['runAt', 'asc'] });
      const j = due.find((x) => (!kind || x.kind === kind) && ((x.status === 'queued' && x.runAt <= now) || (x.status === 'running' && (x.lockedUntil ?? 0) <= now)));
      if (!j) return undefined;
      return tables.jobs.update(j.id, { status: 'running', lockedUntil: now + lockMs, attempts: j.attempts + 1 });
    },
    async voiceCharge(accountId, now, f) {
      try { await tables.voiceUsage.insert(zeroVoiceUsage(accountId, now)); } catch (e) { if (!(e instanceof UniqueViolation)) throw e; }
      return (await tables.voiceUsage.mutate(accountId, (r) => ({ ...f(r), updatedAt: now })))!;
    },
    async changeRunner(fresh, f) {
      try { await tables.runners.insert(fresh); } catch (e) { if (!(e instanceof UniqueViolation)) throw e; }
      return (await tables.runners.mutate(fresh.id, f)) ?? (await tables.runners.get(fresh.id))!;
    },
    async changePhotoUsage(fresh, f) {
      try { await tables.photoUsage.insert(fresh); } catch (e) { if (!(e instanceof UniqueViolation)) throw e; }
      return (await tables.photoUsage.mutate(fresh.id, f)) ?? (await tables.photoUsage.get(fresh.id))!;
    },
    async changeDeletion(fresh, f) {
      try { await tables.accountDeletions.insert(fresh); } catch (e) { if (!(e instanceof UniqueViolation)) throw e; }
      return (await tables.accountDeletions.mutate(fresh.id, f)) ?? (await tables.accountDeletions.get(fresh.id))!;
    },
    async changeAlert(fresh, f) {
      try { await tables.alerts.insert(fresh); } catch (e) { if (!(e instanceof UniqueViolation)) throw e; }
      return (await tables.alerts.mutate(fresh.id, f)) ?? (await tables.alerts.get(fresh.id))!;
    },
    async beat(id, at, gapMs) {
      try { await tables.pulses.insert({ id, at }); return true; } catch (e) { if (!(e instanceof UniqueViolation)) throw e; }
      return !!(await tables.pulses.mutate(id, (r) => (r.at <= at - gapMs ? { at } : null)));
    },
    async changeSealed(fresh, f) {
      try { await tables.sealed.insert(fresh); } catch (e) { if (!(e instanceof UniqueViolation)) throw e; }
      return (await tables.sealed.mutate(fresh.id, f)) ?? (await tables.sealed.get(fresh.id))!;
    },
    changeComputer: (id, f) => tables.computers.mutate(id, f),
    changeMove: (id, f) => tables.moves.mutate(id, f),
    changeOffsite: (id, f) => tables.offsiteCopies.mutate(id, f),
    changePayment: (id, f) => tables.payments.mutate(id, f),
    async changeBilling(subscriptionId, orderId, f) {
      // read and written with no await between them: one step, as the SQL's transaction is
      const now: BillingNow = { sub: tables.subscriptions.now(subscriptionId), pay: orderId ? tables.payments.now(orderId) : undefined, open: tables.payments.allNow(openCharges(subscriptionId)) };
      const step = f(clone(now));
      if (!step) return { ...now, changed: false };
      const [sub, pay] = await Promise.all([
        step.sub ? tables.subscriptions.update(subscriptionId, step.sub) : now.sub, step.pay && orderId ? tables.payments.update(orderId, step.pay) : now.pay,
        step.insert ? tables.payments.insert(step.insert) : undefined,
      ]);
      return { sub, pay, open: now.open, changed: true };
    },
    // read and write with no await between them: one step, as the SQL's single UPDATE is
    takeOtpAttempt: (id, max) => tables.otps.mutate(id, (r) => (r.consumedAt === null && r.attempts < max ? { attempts: r.attempts + 1 } : null)),
    consumeOtp: async (id, at) => !!(await tables.otps.mutate(id, (r) => (r.consumedAt === null ? { consumedAt: at } : null))),
    settleAppRequest: async (id, patch, now) => !!(await tables.appRequests.mutate(id, (r) => (r.status === 'waiting' && r.expiresAt > now ? patch : null))),
    async takeAppRequest(id, now) {
      let was: T.AppRequestRow | undefined;
      await tables.appRequests.mutate(id, (r) => {
        if (r.status !== 'approved' || r.usedAt !== null || r.expiresAt <= now) return null;
        was = { ...r };
        return { usedAt: now, sealed: null };
      });
      return was;
    },
    async close() { /* nothing to close */ },
  };
}

/** a row changed by what it holds now, made from `fresh` the first time: atomic */
async function changeRow<R extends { id: string }>(pool: pg.Pool, def: T.TableDef<R>, fresh: R, f: (row: R) => Partial<R> | null): Promise<R> {
  const table = new PgTable<R>(pool, def);
  if (!(await table.get(fresh.id))) {
    try { await table.insert(fresh); } catch (e) { if (!(e instanceof UniqueViolation)) throw e; }
  }
  return (await changeExisting(pool, def, fresh.id, f)).row!;
}

/** a row changed by what it holds now: the row after (none: undefined) and whether `f` changed it; atomic */
async function changeExisting<R extends { id: string }>(pool: pg.Pool, def: T.TableDef<R>, id: string, f: (row: R) => Partial<R> | null): Promise<{ row: R | undefined; changed: boolean }> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // the row is locked until COMMIT: another copy asking meanwhile waits and then sees this one's change
    await client.query(`SELECT id FROM ${def.name} WHERE id = $1 FOR UPDATE`, [id]);
    const rows = new PgTable<R>(client, def);
    const cur = await rows.get(id);
    const patch = cur ? f(cur) : null;
    const row = patch ? (await rows.update(id, patch))! : cur;
    await client.query('COMMIT');
    return { row, changed: !!patch };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally { client.release(); }
}

/** the subscription's row is locked until COMMIT, so every other step of its money waits for this one and then sees it */
async function billingStep(pool: pg.Pool, subscriptionId: string, orderId: string | null, f: (now: BillingNow) => BillingStep | null): Promise<BillingNow & { changed: boolean }> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT id FROM ${T.subscriptions.name} WHERE id = $1 FOR UPDATE`, [subscriptionId]);
    if (orderId) await client.query(`SELECT id FROM ${T.payments.name} WHERE id = $1 FOR UPDATE`, [orderId]);
    const subs = new PgTable(client, T.subscriptions);
    const pays = new PgTable(client, T.payments);
    const now: BillingNow = { sub: await subs.get(subscriptionId), pay: orderId ? await pays.get(orderId) : undefined, open: await pays.find(openCharges(subscriptionId)) };
    const step = f(clone(now));
    if (step?.insert) await pays.insert(step.insert);
    const sub = step?.sub ? await subs.update(subscriptionId, step.sub) : now.sub;
    const pay = step?.pay && orderId ? await pays.update(orderId, step.pay) : now.pay;
    await client.query('COMMIT');
    return { sub, pay, open: now.open, changed: !!step };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally { client.release(); }
}

export async function pgRepo(url: string): Promise<Repo & { pool: pg.Pool }> {
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  // the database went away under an idle connection: the pool makes a new one. With nobody listening this event ends the process
  pool.on('error', (e) => console.error(`${new Date().toISOString()} a database connection was lost: ${e.message}`));
  await migrate(pool);
  const tables = {
    accounts: new PgTable(pool, T.accounts), sessions: new PgTable(pool, T.sessions), otps: new PgTable(pool, T.otps), grants: new PgTable(pool, T.grants),
    teams: new PgTable(pool, T.teams), teamMembers: new PgTable(pool, T.teamMembers), teamInvites: new PgTable(pool, T.teamInvites),
    subscriptions: new PgTable(pool, T.subscriptions), payments: new PgTable(pool, T.payments), paymentEvents: new PgTable(pool, T.paymentEvents),
    computers: new PgTable(pool, T.computers), notices: new PgTable(pool, T.notices), pairings: new PgTable(pool, T.pairings), accessLog: new PgTable(pool, T.accessLog),
    jobs: new PgTable(pool, T.jobs), relayRooms: new PgTable(pool, T.relayRooms),
    teamSpaces: new PgTable(pool, T.teamSpaces), joinCodes: new PgTable(pool, T.joinCodes), joinRequests: new PgTable(pool, T.joinRequests), teamMemberStates: new PgTable(pool, T.teamMemberStates),
    identities: new PgTable(pool, T.identities), passwords: new PgTable(pool, T.passwords),
    opsRecords: new PgTable(pool, T.opsRecords), opsEvents: new PgTable(pool, T.opsEvents), panelMembers: new PgTable(pool, T.panelMembers),
    panelOperators: new PgTable(pool, T.panelOperators), panelSessions: new PgTable(pool, T.panelSessions), panelAudit: new PgTable(pool, T.panelAudit),
    voiceUsage: new PgTable(pool, T.voiceUsage), voicePurchases: new PgTable(pool, T.voicePurchases), photoUsage: new PgTable(pool, T.photoUsage), photoPurchases: new PgTable(pool, T.photoPurchases), subscriptionOffers: new PgTable(pool, T.subscriptionOffers),
    computeHosts: new PgTable(pool, T.computeHosts), hostEnrolTokens: new PgTable(pool, T.hostEnrolTokens),
    runners: new PgTable(pool, T.runners),
    sealed: new PgTable(pool, T.sealed),
    appRequests: new PgTable(pool, T.appRequests),
    moves: new PgTable(pool, T.moves), offsiteCopies: new PgTable(pool, T.offsiteCopies),
    accountDeletions: new PgTable(pool, T.accountDeletions), alerts: new PgTable(pool, T.alerts), pulses: new PgTable(pool, T.pulses), freeModels: new PgTable(pool, T.freeModels),
  };
  return {
    ...tables,
    pool,
    async claimJob(now, lockMs, kind) {
      const r = kind
        ? await pool.query(
            `UPDATE jobs SET status = 'running', locked_until = $1, attempts = attempts + 1
             WHERE id = (SELECT id FROM jobs WHERE kind = $3 AND ((status = 'queued' AND run_at <= $2) OR (status = 'running' AND locked_until <= $2))
                         ORDER BY run_at ASC FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING id`,
            [now + lockMs, now, kind],
          )
        : await pool.query(
            `UPDATE jobs SET status = 'running', locked_until = $1, attempts = attempts + 1
             WHERE id = (SELECT id FROM jobs WHERE (status = 'queued' AND run_at <= $2) OR (status = 'running' AND locked_until <= $2)
                         ORDER BY run_at ASC FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING id`,
            [now + lockMs, now],
          );
      return r.rows[0] ? tables.jobs.get(r.rows[0].id as string) : undefined;
    },
    async voiceCharge(accountId, now, f) {
      await pool.query('INSERT INTO voice_usage (id, free_used_ms, plan_used_ms, plan_window_start, bought_used_ms, updated_at) VALUES ($1, 0, 0, NULL, 0, $2) ON CONFLICT (id) DO NOTHING', [accountId, now]);
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        // the row is locked until COMMIT: a second reading's charge waits and then sees this one's
        const r = await client.query('SELECT * FROM voice_usage WHERE id = $1 FOR UPDATE', [accountId]);
        const x = r.rows[0] as Record<string, unknown>;
        const cur: T.VoiceUsageRow = {
          id: accountId, freeUsedMs: Number(x.free_used_ms), planUsedMs: Number(x.plan_used_ms),
          planWindowStart: x.plan_window_start === null ? null : Number(x.plan_window_start), boughtUsedMs: Number(x.bought_used_ms), updatedAt: Number(x.updated_at),
        };
        const next = { ...cur, ...f(cur), id: accountId, updatedAt: now };
        await client.query('UPDATE voice_usage SET free_used_ms = $2, plan_used_ms = $3, plan_window_start = $4, bought_used_ms = $5, updated_at = $6 WHERE id = $1',
          [accountId, next.freeUsedMs, next.planUsedMs, next.planWindowStart, next.boughtUsedMs, now]);
        await client.query('COMMIT');
        return next;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw e;
      } finally { client.release(); }
    },
    changeRunner: (fresh, f) => changeRow(pool, T.runners, fresh, f),
    changeSealed: (fresh, f) => changeRow(pool, T.sealed, fresh, f),
    changePhotoUsage: (fresh, f) => changeRow(pool, T.photoUsage, fresh, f),
    changeComputer: async (id, f) => { const r = await changeExisting(pool, T.computers, id, f); return r.changed ? r.row : undefined; },
    changeOffsite: async (id, f) => { const r = await changeExisting(pool, T.offsiteCopies, id, f); return r.changed ? r.row : undefined; },
    changeMove: async (id, f) => { const r = await changeExisting(pool, T.moves, id, f); return r.changed ? r.row : undefined; },
    changePayment: async (id, f) => { const r = await changeExisting(pool, T.payments, id, f); return r.changed ? r.row : undefined; },
    changeBilling: (subscriptionId, orderId, f) => billingStep(pool, subscriptionId, orderId, f),
    changeAlert: (fresh, f) => changeRow(pool, T.alerts, fresh, f),
    changeDeletion: (fresh, f) => changeRow(pool, T.accountDeletions, fresh, f),
    async beat(id, at, gapMs) {
      const r = await pool.query(`INSERT INTO ${T.pulses.name} AS p (id, at) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET at = $2 WHERE p.at <= $3`, [id, at, at - gapMs]);
      return (r.rowCount ?? 0) > 0;
    },
    async takeOtpAttempt(id, max) {
      const r = await pool.query(`UPDATE ${T.otps.name} SET attempts = attempts + 1 WHERE id = $1 AND attempts < $2 AND consumed_at IS NULL RETURNING id`, [id, max]);
      return r.rows[0] ? tables.otps.get(id) : undefined;
    },
    async consumeOtp(id, at) {
      const r = await pool.query(`UPDATE ${T.otps.name} SET consumed_at = $2 WHERE id = $1 AND consumed_at IS NULL`, [id, at]);
      return (r.rowCount ?? 0) > 0;
    },
    async settleAppRequest(id, patch, now) {
      const r = await pool.query(
        `UPDATE ${T.appRequests.name} SET status = $2, answered_at = $3, sealed = $4, expires_at = COALESCE($5, expires_at) WHERE id = $1 AND status = 'waiting' AND expires_at > $6`,
        [id, patch.status, patch.answeredAt, patch.sealed ?? null, patch.expiresAt ?? null, now],
      );
      return (r.rowCount ?? 0) > 0;
    },
    async takeAppRequest(id, now) {
      // of any number of calls, one UPDATE lands; that call then reads the row and clears its pairing
      const r = await pool.query(`UPDATE ${T.appRequests.name} SET used_at = $2 WHERE id = $1 AND status = 'approved' AND used_at IS NULL AND expires_at > $2`, [id, now]);
      if (!r.rowCount) return undefined;
      const row = await tables.appRequests.get(id);
      await tables.appRequests.update(id, { sealed: null });
      return row;
    },
    async close() { await pool.end(); },
  };
}

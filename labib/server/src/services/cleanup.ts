/**
 * Rows nobody needs any more, removed every hour in small batches (README "How long rows are kept"). Each time is a
 * constant below; docs/legal/privacy.md must say the same.
 *
 * Not here: a computer's moves between servers (`computer_moves`). They say where a copy is still kept and which tokens were
 * given out, so they stay as long as the computer's own row and go with it (services/deletion.ts).
 */
import type { Ctx } from '../context';
import type { Table, Where } from '../db/table';
import { DAY, errMessage } from '../util';

/** a session that ran out or was signed out of */
export const ENDED_SESSION_DAYS = 7;
/** a one-time code or a sign-in's one-time grant, after it ran out */
export const CODE_DAYS = 1;
/** an operator's panel session, after it ended (the audit keeps who signed in) */
export const PANEL_SESSION_DAYS = 30;
/** a server's enrol token, after it ran out */
export const ENROL_TOKEN_DAYS = 7;
/** a team's old join code, a request to join and an invite, after they were answered or ran out */
export const JOIN_DAYS = 30;
/** a job that failed for good: long enough to look into it (one that is done goes after 3 days, `ComputerService.sweep`) */
export const FAILED_JOB_DAYS = 30;
/** a webhook's id: EdfaPay sends one again three times at most, soon after; an order already settled is ignored without it too */
export const PAYMENT_EVENT_DAYS = 90;
/** a cloud computer's access log: who opened, paired or repaired it */
export const ACCESS_LOG_DAYS = 365;
/** a problem that is over, when a computer was last copied, and which emails about plans went out (a yearly plan's are each asked for within days) */
export const ALERT_DAYS = 90;

const BATCH = 500;
/** batches of one kind in one round: the rest waits an hour, so a first run over years of rows holds nothing up */
const ROUNDS = 20;

export class CleanupService {
  constructor(private ctx: Ctx, private batch = BATCH, private rounds = ROUNDS) {}

  private async purge<T extends { id: string }>(name: string, table: Table<T>, where: Where<T>): Promise<number> {
    let n = 0;
    try {
      for (let i = 0; i < this.rounds; i++) {
        const ids = (await table.find(where, { limit: this.batch })).map((r) => r.id);
        // the condition again: a row that changed since it was read stays
        if (ids.length) n += await table.deleteWhere({ ...where, id: { in: ids } } as Where<T>);
        if (ids.length < this.batch) break;
      }
    } catch (e) { this.ctx.log(`clean-up of ${name} failed: ${errMessage(e)}`); }
    return n;
  }

  /** one round; answers how many rows of each kind went */
  async run(): Promise<Record<string, number>> {
    const { repo } = this.ctx;
    const now = this.ctx.clock();
    const ago = (days: number) => ({ lt: now - days * DAY });
    const out: Record<string, number> = {};
    const add = async <T extends { id: string }>(name: string, table: Table<T>, ...wheres: Where<T>[]) => {
      for (const w of wheres) { const n = await this.purge(name, table, w); if (n) out[name] = (out[name] ?? 0) + n; }
    };
    await add('sessions', repo.sessions, { expiresAt: ago(ENDED_SESSION_DAYS) }, { revokedAt: ago(ENDED_SESSION_DAYS) });
    await add('codes', repo.otps, { expiresAt: ago(CODE_DAYS) });
    await add('grants', repo.grants, { expiresAt: ago(CODE_DAYS) });
    await add('panelSessions', repo.panelSessions, { expiresAt: ago(PANEL_SESSION_DAYS) }, { revokedAt: ago(PANEL_SESSION_DAYS) });
    await add('enrolTokens', repo.hostEnrolTokens, { expiresAt: ago(ENROL_TOKEN_DAYS) });
    await add('joinCodes', repo.joinCodes, { expiresAt: ago(JOIN_DAYS) });
    await add('joinRequests', repo.joinRequests, { expiresAt: ago(JOIN_DAYS) }, { answeredAt: ago(JOIN_DAYS) });
    await add('invites', repo.teamInvites, { expiresAt: ago(JOIN_DAYS) });
    await add('failedJobs', repo.jobs, { status: 'failed', createdAt: ago(FAILED_JOB_DAYS), runAt: ago(FAILED_JOB_DAYS) });
    await add('paymentEvents', repo.paymentEvents, { receivedAt: ago(PAYMENT_EVENT_DAYS) });
    await add('accessLog', repo.accessLog, { at: ago(ACCESS_LOG_DAYS) });
    await add('alerts', repo.alerts, { closedAt: ago(ALERT_DAYS), outbox: null });
    await add('pulses', repo.pulses, { at: ago(ALERT_DAYS) });
    if (Object.keys(out).length) this.ctx.log(`clean-up: ${Object.entries(out).map(([k, n]) => `${k} ${n}`).join(', ')}`);
    return out;
  }
}

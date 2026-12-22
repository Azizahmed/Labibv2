/**
 * Who has one synced Labib (docs/SYNC-PLAN.md, Phase 6): `SYNC_ACCOUNTS` says for whom it begins, and an account whose
 * cloud computer has begun (or that has a home) keeps it, whatever the setting says later. From then on its computers hold the same agents:
 * switched off, each would run every routine and answer every chat of its own accord, twice over.
 *
 * The person's computers read it with their account (`accountView`), the cloud computer with its heartbeat's answer.
 */
import type { Ctx } from '../context';
import type { AccountRow } from '../db/tables';

/** for whom it begins: everyone, the accounts made from a moment on, and the ones listed by email */
export interface SyncAccounts { all: boolean; since: number | null; emails: string[] }

/** parse SYNC_ACCOUNTS: `all`, or any of `since:2027-01-31` (from the start of that day in Riyadh) and emails, comma separated */
export function parseSyncAccounts(raw: string): SyncAccounts {
  const out: SyncAccounts = { all: false, since: null, emails: [] };
  for (const part of raw.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean)) {
    if (part === 'all') out.all = true;
    else if (part.startsWith('since:')) {
      const day = part.slice(6);
      const at = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(`${day}T00:00:00+03:00`) : NaN;
      if (Number.isNaN(at)) throw new Error(`SYNC_ACCOUNTS: "${part.slice(0, 60)}" is not a day (since:2027-01-31)`);
      if (out.since !== null) throw new Error('SYNC_ACCOUNTS has more than one "since"');
      out.since = at;
    } else if (/^[^\s@=,]+@[^\s@=,]+\.[^\s@=,]+$/.test(part)) out.emails.push(part);
    else throw new Error(`SYNC_ACCOUNTS: "${part.slice(0, 60)}" is not "all", "since:" and a day, or an email`);
  }
  return out;
}

export async function syncOn(ctx: Ctx, account: Pick<AccountRow, 'id' | 'email' | 'createdAt'>): Promise<boolean> {
  const { all, since, emails } = ctx.config.syncAccounts;
  if (all || (since !== null && account.createdAt >= since) || emails.includes(account.email.toLowerCase())) return true;
  // its cloud computer shares the runner lease already, or it has a home: it has begun
  const r = await ctx.repo.runners.get(account.id);
  return (r?.cloudSeenAt ?? null) !== null || !!r?.home;
}

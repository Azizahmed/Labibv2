import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { memoryRepo, pgRepo, type Repo } from '../src/db/repo';
import { UniqueViolation } from '../src/db/table';
import type { AccountRow, JobRow, PaymentRow } from '../src/db/tables';

const account = (n: number, over: Partial<AccountRow> = {}): AccountRow => ({
  id: `acc_${n}`, email: `u${n}@example.com`, phone: null, name: null, createdAt: 1000 + n, emailVerified: true, timeZone: null, locale: null, suspended: false, deletedAt: null, ...over,
});
const job = (id: string, over: Partial<JobRow> = {}): JobRow => ({ id, key: null, kind: 'k', payload: { a: 1 }, runAt: 0, attempts: 0, status: 'queued', lastError: null, createdAt: 0, lockedUntil: null, ...over });

/** the same contract for the in-memory repository (always) and Postgres (when DATABASE_URL is set) */
const url = process.env.DATABASE_URL;
const impls: [string, () => Promise<Repo>][] = [['memory', async () => memoryRepo()]];
if (url) {
  impls.push(['postgres', async () => {
    // a schema of its own, so a run never meets another's rows
    const schema = `t_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
    const admin = new pg.Client({ connectionString: url });
    await admin.connect();
    await admin.query(`CREATE SCHEMA ${schema}`);
    await admin.end();
    const u = new URL(url);
    u.searchParams.set('options', `-c search_path=${schema}`);
    return pgRepo(u.toString());
  }]);
}

describe.each(impls)('the repository layer (%s)', (_name, make) => {
  const open: Repo[] = [];
  const fresh = async () => { const r = await make(); open.push(r); return r; };
  afterAll(async () => { for (const r of open) await r.close(); });

  it('inserts, gets, updates and deletes a row, and keeps nulls and JSON as they are', async () => {
    const r = await fresh();
    await r.accounts.insert(account(1, { name: 'Ada' }));
    expect(await r.accounts.get('acc_1')).toEqual(account(1, { name: 'Ada' }));
    expect(await r.accounts.update('acc_1', { name: null, phone: '+966500000001' })).toMatchObject({ name: null, phone: '+966500000001' });
    expect(await r.accounts.update('nope', { name: 'x' })).toBeUndefined();
    await r.jobs.insert(job('j1', { payload: { shape: { cpu: 4 }, list: [1, 2] } }));
    expect((await r.jobs.get('j1'))!.payload).toEqual({ shape: { cpu: 4 }, list: [1, 2] });
    expect(await r.accounts.delete('acc_1')).toBe(true);
    expect(await r.accounts.get('acc_1')).toBeUndefined();
    expect(await r.accounts.delete('acc_1')).toBe(false);
  });

  it('enforces unique columns, and lets NULLs repeat', async () => {
    const r = await fresh();
    await r.accounts.insert(account(1, { phone: '+966500000001' }));
    await expect(r.accounts.insert(account(2, { email: 'u1@example.com' }))).rejects.toBeInstanceOf(UniqueViolation);
    await expect(r.accounts.insert(account(3, { phone: '+966500000001' }))).rejects.toBeInstanceOf(UniqueViolation);
    await r.accounts.insert(account(4));
    await r.accounts.insert(account(5)); // two accounts with no phone
    await expect(r.accounts.update('acc_5', { email: 'u4@example.com' })).rejects.toBeInstanceOf(UniqueViolation);
    await expect(r.accounts.insert(account(1))).rejects.toBeInstanceOf(UniqueViolation);
  });

  it('finds by equality, null, comparison and in, with order and limit, and counts and deletes by filter', async () => {
    const r = await fresh();
    for (let i = 1; i <= 6; i++) await r.accounts.insert(account(i, { createdAt: i * 10, suspended: i % 2 === 0, deletedAt: i === 6 ? 99 : null }));
    expect((await r.accounts.find({ suspended: true })).map((a) => a.id).sort()).toEqual(['acc_2', 'acc_4', 'acc_6']);
    expect((await r.accounts.find({ deletedAt: null })).length).toBe(5);
    expect((await r.accounts.find({ deletedAt: { ne: null } })).map((a) => a.id)).toEqual(['acc_6']);
    expect((await r.accounts.find({ createdAt: { gt: 20, lte: 50 } }, { orderBy: ['createdAt', 'desc'] })).map((a) => a.id)).toEqual(['acc_5', 'acc_4', 'acc_3']);
    expect((await r.accounts.find({ id: { in: ['acc_1', 'acc_3', 'acc_9'] } }, { orderBy: ['id', 'asc'] })).map((a) => a.id)).toEqual(['acc_1', 'acc_3']);
    expect((await r.accounts.find({}, { orderBy: ['createdAt', 'asc'], limit: 2 })).map((a) => a.id)).toEqual(['acc_1', 'acc_2']);
    expect(await r.accounts.count({ suspended: false })).toBe(3);
    expect((await r.accounts.one({ email: 'u3@example.com' }))!.id).toBe('acc_3');
    expect(await r.accounts.deleteWhere({ createdAt: { lt: 35 } })).toBe(3);
    expect(await r.accounts.count()).toBe(3);
  });

  it('claims one due job at a time, oldest first, and takes a lock over when it ran out', async () => {
    const r = await fresh();
    await r.jobs.insert(job('late', { runAt: 500 }));
    await r.jobs.insert(job('early', { runAt: 100 }));
    await r.jobs.insert(job('future', { runAt: 9_000 }));
    expect(await r.claimJob(50, 1000)).toBeUndefined();
    const a = (await r.claimJob(600, 1000))!;
    expect(a).toMatchObject({ id: 'early', status: 'running', attempts: 1, lockedUntil: 1600 });
    expect((await r.claimJob(600, 1000))!.id).toBe('late');
    expect(await r.claimJob(600, 1000)).toBeUndefined();
    // the lock of `early` ran out (its worker died): it is claimed again
    expect(await r.claimJob(2000, 1000)).toMatchObject({ id: 'early', attempts: 2 });
  });

  it('changes a subscription, its order and its open charges in one step: of many at once, one opens a charge and one settles it', async () => {
    const r = await fresh();
    await r.subscriptions.insert({
      id: 'sub_1', ownerKind: 'account', ownerId: 'acc_1', plan: 'starter', interval: 'monthly', status: 'active', periodStart: 0, periodEnd: 100, seats: null, cancelAtPeriodEnd: false,
      scheduledChange: null, trialEndsAt: null, pastDueEndsAt: null, recurringToken: 'tok', region: 'sa', endedAt: null, createdAt: 0, updatedAt: 0, free: null,
    });
    const order = (n: number): PaymentRow => ({
      id: `ord_${n}`, subscriptionId: 'sub_1', ownerKind: 'account', ownerId: 'acc_1', accountId: 'acc_1', purpose: 'renewal', amount: 100, currency: 'SAR', status: 'pending', providerTxnId: null, meta: {}, createdAt: n, updatedAt: n,
    });
    const claims = await Promise.all([1, 2, 3, 4, 5].map((n) => r.changeBilling('sub_1', null, ({ open }) => (open.length ? null : { insert: order(n) }))));
    expect(claims.filter((c) => c.changed)).toHaveLength(1);
    const [open] = await r.payments.find({});
    expect(claims.filter((c) => !c.changed).map((c) => c.open.map((p) => p.id))).toEqual(Array(4).fill([open!.id]));
    const paid = await Promise.all([1, 2, 3, 4, 5].map(() => r.changeBilling('sub_1', open!.id, ({ sub, pay }) => (pay!.status === 'pending' ? { pay: { status: 'approved' }, sub: { periodEnd: sub!.periodEnd + 100 } } : null))));
    expect(paid.filter((c) => c.changed)).toHaveLength(1);
    for (const p of paid) expect([p.sub!.periodEnd, p.pay!.status]).toEqual([200, 'approved']);
    // nothing of a step stays when it fails, and a subscription that is gone is said to be
    await expect(r.changeBilling('sub_1', open!.id, () => { throw new Error('no'); })).rejects.toThrow('no');
    await expect(r.changeBilling('sub_1', null, () => ({ insert: open! }))).rejects.toBeInstanceOf(UniqueViolation);
    expect((await r.subscriptions.get('sub_1'))!.periodEnd).toBe(200);
    expect((await r.changeBilling('sub_9', null, ({ sub }) => { expect(sub).toBeUndefined(); return null; })).changed).toBe(false);
    await r.changePayment(open!.id, (p) => (p.status === 'pending' ? { status: 'declined' } : null));
    expect((await r.payments.get(open!.id))!.status).toBe('approved');
  });

  it('keeps one live job per key', async () => {
    const r = await fresh();
    await r.jobs.insert(job('a', { key: 'k1' }));
    await expect(r.jobs.insert(job('b', { key: 'k1' }))).rejects.toBeInstanceOf(UniqueViolation);
    await r.jobs.insert(job('c', { key: null }));
    await r.jobs.insert(job('d', { key: null }));
  });
});

import { afterAll, describe, expect, it } from 'vitest';
import { CloudAccountSchema, CloudComputerSchema } from '@appubot/protocol';
import { pgRepo } from '../src/db/repo';
import { DAY } from '../src/util';
import { harness, pgSchemaUrl, subscribe, type Harness } from './helpers';

/** the same server on Postgres: skipped without DATABASE_URL (the in-memory runs of every other test always run) */
const url = await pgSchemaUrl();
const open: Harness[] = [];
afterAll(async () => { for (const h of open) await h.close(); });

describe.skipIf(!url)('the server on Postgres', () => {
  it('runs a subscription end to end: sign-in, checkout, webhook once, computer, pairing, renewal, cancel, stop, delete', async () => {
    const h = await harness({}, await pgRepo(url!));
    open.push(h);
    const { token, orderId } = await subscribe(h, 'pg@example.com', { plan: 'pro', interval: 'monthly' });
    const acc = CloudAccountSchema.parse((await h.call('GET', '/v1/account', { token })).json);
    expect(acc).toMatchObject({ status: 'active', plan: 'pro', subscription: { status: 'active' } });
    expect(CloudComputerSchema.parse((await h.call('GET', '/v1/computer', { token })).json).state).toBe('running');
    // the webhook again: once only
    const w = h.payments.webhookFor(orderId, { transactionId: 'pg-tx' });
    const send = () => Promise.resolve(h.app.request('/v1/webhooks/edfapay', { method: 'POST', headers: w.headers, body: w.body })).then((r) => r.json());
    expect((await send()).status).toBe('ignored'); // the order is approved already
    expect((await send()).status).toBe('duplicate');
    // pairing and the device limit
    for (const id of ['d1', 'd2', 'd3', 'd4']) {
      const r = await h.call('POST', '/v1/computer/pair', { token, body: { device: { name: id, platform: 'ios' }, identity: id } });
      expect(r.status).toBe(200);
    }
    expect((await h.call('GET', '/v1/computer/devices', { token })).json.devices).toHaveLength(3);
    // renewal, then a plan that ends: stopped, then deleted 60 days later
    h.advance(30 * DAY + 1000);
    await h.worker.schedule(); await h.work();
    expect(h.payments.charges).toHaveLength(1);
    const sub = (await h.ctx.repo.subscriptions.find())[0]!;
    await h.services.billing.setCancelAtPeriodEnd({ kind: 'account', id: sub.ownerId }, true);
    h.advance(30 * DAY + 1000);
    await h.worker.schedule(); await h.work();
    expect(CloudComputerSchema.parse((await h.call('GET', '/v1/computer', { token })).json).state).toBe('export-only');
    // opened for a copy meanwhile
    expect((await h.call('POST', '/v1/computer/export-start', { token, body: {} })).json.copy).toMatchObject({ state: 'starting' });
    await h.work();
    expect((await h.call('GET', '/v1/computer', { token })).json.copy).toMatchObject({ state: 'ready', until: expect.any(Number) });
    h.advance(60 * DAY + 1000);
    await h.worker.schedule(); await h.work();
    expect(CloudComputerSchema.parse((await h.call('GET', '/v1/computer', { token: await h.signIn('pg@example.com') })).json).state).toBe('deleted');
    expect(h.compute.boxes.size).toBe(0);
  });

  it('adds what a newer version keeps to a table an older one made, and leaves its rows as they were', async () => {
    const at = (await pgSchemaUrl())!;
    const h = await harness({}, await pgRepo(at));
    open.push(h);
    await subscribe(h);
    const { default: pg } = await import('pg');
    const db = new pg.Client({ connectionString: at });
    await db.connect();
    await db.query('ALTER TABLE computers DROP COLUMN open_state, DROP COLUMN open_until, DROP COLUMN reminded, DROP COLUMN agent_busy');
    await db.query('ALTER TABLE runners DROP COLUMN home, DROP COLUMN home_since, DROP COLUMN home_copy, DROP COLUMN home_name');
    await db.query("INSERT INTO runners (id, epoch, covered_to, from_at, working, updated_at) VALUES ('acc_older', 3, 1, 1, false, 1)");
    const before = (await db.query('SELECT * FROM computers')).rows;
    // two servers that start together
    const again = await Promise.all([pgRepo(at), pgRepo(at)]);
    expect((await db.query('SELECT * FROM computers')).rows).toEqual(before.map((r) => ({ ...r, open_state: null, open_until: null, reminded: null, agent_busy: null })));
    // the home (docs/HOME-DESIGN.md): an account from before it never moved
    expect(await again[0].runners.get('acc_older')).toMatchObject({ epoch: 3, home: null, homeSince: null, homeCopy: null, homeName: null });
    const c = (await again[0].computers.find({}))[0]!;
    expect(await again[1].computers.update(c.id, { openState: 'ready', reminded: 30 })).toMatchObject({ openState: 'ready', reminded: 30 });
    await db.end();
    for (const r of again) await r.close();
  });

  it('lets several workers share the queue without taking a job twice', async () => {
    const h = await harness({}, await pgRepo(url!));
    open.push(h);
    for (let i = 0; i < 20; i++) await h.ctx.repo.jobs.insert({ id: `j${i}`, key: null, kind: 'noop', payload: {}, runAt: 0, attempts: 0, status: 'queued', lastError: null, createdAt: 0, lockedUntil: null });
    const claimed: string[] = [];
    const work = async () => { for (;;) { const j = await h.ctx.repo.claimJob(Date.now(), 60_000); if (!j) return; claimed.push(j.id); } };
    await Promise.all([work(), work(), work()]);
    expect(claimed).toHaveLength(20);
    expect(new Set(claimed).size).toBe(20);
  });
});

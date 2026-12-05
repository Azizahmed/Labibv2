/**
 * A size that doesn't happen: a resize the host refuses (hostd's `409 too_big`) or that never works stops, leaves the
 * computer as it was, says so in the app, and marks the payment that paid for it; a new computer the host refuses stops
 * at once. Over the real labib-hostd (its HTTP app over an in-memory Docker) where the host's answer matters.
 */
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CloudAccessLogSchema, CloudComputerSchema } from '@appubot/protocol';
import { HostProvider } from '../src/adapters/compute/host';
import { E, isRefusal } from '../src/errors';
import { DAY, MINUTE } from '../src/util';
import { loadConfig as hostdConfig } from '../../hostd/src/config';
import { Docker } from '../../hostd/src/docker';
import { Hostd } from '../../hostd/src/hostd';
import { createApp } from '../../hostd/src/http';
import { FakeDocker } from '../../hostd/test/fakeDocker';
import { harness, subscribe, type Harness } from './helpers';

const TOKEN = 't'.repeat(40);
const RESIZE_LINE = 'Your computer couldn’t change to your new plan’s size, so it keeps the size it had. Write to support@labib.bot and we’ll sort it out.';
const CREATE_LINE = 'Your computer couldn’t be set up at your plan’s size. Write to support@labib.bot and we’ll sort it out.';

/** one labib-hostd that gives a computer at most 8 GB of memory (Starter and Pro fit, Max doesn't) */
function hostOf8GB(): HostProvider {
  const dir = mkdtempSync(join(tmpdir(), 'host-too-big-'));
  mkdirSync(join(dir, 'nginx'));
  const c = hostdConfig({
    HOSTD_TOKEN: TOKEN, KNOCK_TOKEN: 'k'.repeat(40), MAP_FILE: join(dir, 'nginx', 'computers.map'), BACKUP_DIR: join(dir, 'b'), MAX_COMPUTERS: '3',
    MAX_MEMORY_MB: '8192', PUBLIC_TIMEOUT_SECONDS: '0', READY_TIMEOUT_SECONDS: '5',
  });
  const docker = new FakeDocker();
  const hostd = new Hostd(c, { docker: new Docker(c.DOCKER_URL, docker.fetch), probe: async () => true, sleep: async () => undefined, memAvailableMb: async () => 16_000, log: () => undefined });
  const app = createApp(hostd, c);
  const f = (async (input: string | URL | Request, init?: RequestInit) => { const u = new URL(String(input)); return app.request(u.pathname + u.search, init); }) as typeof fetch;
  return new HostProvider([{ name: 'host1', url: 'https://host1.labib.bot', token: TOKEN }], { fetch: f });
}

const view = async (h: Harness, token: string) => CloudComputerSchema.parse((await h.call('GET', '/v1/computer', { token })).json);
const accessLog = async (h: Harness, token: string) => CloudAccessLogSchema.parse((await h.call('GET', '/v1/computer/access-log', { token })).json).items;
const jobs = async (h: Harness, kind: string) => h.ctx.repo.jobs.find({ kind });
/** run the queue, moving the clock past each backoff, `n` times */
async function retry(h: Harness, n: number) { for (let i = 0; i < n; i++) { h.advance(10 * MINUTE); await h.work(); } }

describe('hostd’s 409 too_big', () => {
  it('is a refusal for good, not a provider error to try again', async () => {
    const p = hostOf8GB();
    const box = await p.create({ name: 'labib-cmp_1', image: 'x', shape: { cpu: 2, memory: 4, disk: 12 }, port: 7443, idempotencyKey: 'k1',
      env: { LABIB_CLOUD_CONTROL_TOKEN: 'ctl_0123456789abcdef0123', LABIB_CLOUD_BACKEND_URL: 'https://run.labib.bot', LABIB_CLOUD_BACKEND_TOKEN: 'bk_cmp_1.x', LABIB_CLOUD_PORT: '7443' } });
    const e = await p.resize(box.id, { cpu: 4, memory: 16, disk: 40 }).catch((x: unknown) => x);
    expect(isRefusal(e)).toBe(true);
    expect(e).toMatchObject({ code: 'provider_error', message: expect.stringContaining('409 too_big') });
    // a host that is down is still worth another try
    expect(isRefusal(await p.start('host1:cabcdefabcdef').catch((x: unknown) => x))).toBe(false);
    expect(isRefusal(E.providerError('down'))).toBe(false);
  });
});

describe('a resize that doesn’t happen', () => {
  it('stops at once when the host refuses the size: the computer keeps its size and state, the app says so, the payment is marked', async () => {
    const h = await harness({}, undefined, { compute: hostOf8GB() });
    const { token } = await subscribe(h, 'you@example.com', { plan: 'pro', interval: 'monthly' });
    expect(await view(h, token)).toMatchObject({ state: 'running', computer: { shape: { cpu: 4, memory: 8 } } });
    h.advance(10 * DAY);
    const r = await h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'max', interval: 'monthly' } });
    expect(r.status).toBe(200);
    expect(h.payments.charges).toHaveLength(1);
    expect((await view(h, token)).computer!.resizing).toBe(true);
    await h.work();
    // one try only: refused for good
    const [job] = await jobs(h, 'computer.resize');
    expect(job).toMatchObject({ status: 'failed', attempts: 1 });
    const v = await view(h, token);
    expect(v.state).toBe('running');
    expect(v.computer!.resizing).toBeUndefined();
    expect(v.computer!.shape).toMatchObject({ cpu: 4, memory: 8 });
    expect(v.message).toBe(RESIZE_LINE);
    // the plan stays as it was bought: the payment that paid for the size is marked for a refund or a resize by hand
    expect(v.plan!.id).toBe('max');
    const pay = (await h.ctx.repo.payments.find({ purpose: 'upgrade' }))[0]!;
    expect(pay.meta.notApplied).toMatchObject({ what: 'resize', why: 'refused', computerId: expect.stringMatching(/^cmp_/), shape: { cpu: 4, memory: 16, disk: 40 } });
    expect((await accessLog(h, token))[0]).toMatchObject({ action: 'instance.resize_failed', actor: 'system' });
    // the operator's log line: ids and amounts, no email
    const alert = h.logs.find((l) => l.startsWith('ALERT: computer'))!;
    expect(alert).toContain(`order ${pay.id} (upgrade, ${pay.amount} halalas)`);
    expect(alert).toContain(`refund ${pay.id}`);
    expect(h.logs.join('\n')).not.toContain('you@example.com');
    // nothing tries it again later
    await retry(h, 3);
    expect(h.logs.filter((l) => l.startsWith('ALERT: computer'))).toHaveLength(1);
    expect((await view(h, token)).message).toBe(RESIZE_LINE);
  });

  it('gives up after its last try (not "being resized" forever), and the line stays through a sleep until a resize works', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    const orig = h.compute.resize.bind(h.compute);
    let down = true;
    h.compute.resize = async (id, shape) => { if (down) throw E.providerError('host1 is unreachable'); return orig(id, shape); };
    expect((await h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'pro', interval: 'monthly' } })).status).toBe(200);
    await h.work();
    await retry(h, 3);
    // four tries: still trying, still "being resized"
    expect((await view(h, token)).computer!.resizing).toBe(true);
    expect((await jobs(h, 'computer.resize'))[0]).toMatchObject({ status: 'queued', attempts: 4 });
    await retry(h, 1);
    expect((await jobs(h, 'computer.resize'))[0]).toMatchObject({ status: 'failed', attempts: 5 });
    let v = await view(h, token);
    expect(v.computer!.resizing).toBeUndefined();
    expect(v.computer!.shape).toEqual({ cpu: 2, memory: 4, disk: 12 });
    expect(v.message).toBe(RESIZE_LINE);
    const pay = (await h.ctx.repo.payments.find({ purpose: 'upgrade' }))[0]!;
    expect(pay.meta.notApplied).toMatchObject({ what: 'resize', why: 'failed' });
    // it sleeps and wakes: the line stays
    h.advance(60 * MINUTE);
    await h.worker.schedule();
    await h.work();
    expect((await view(h, token)).state).toBe('asleep');
    await h.call('POST', '/v1/computer/start', { token, body: {} });
    await h.work();
    v = await view(h, token);
    expect(v.state).toBe('running');
    expect(v.message).toBe(RESIZE_LINE);
    // support resizes it (or the plan changes again): the line goes
    down = false;
    await h.services.computers.resize({ kind: 'account', id: (await h.ctx.repo.accounts.find())[0]!.id }, { cpu: 4, memory: 8, disk: 20 });
    expect((await view(h, token)).message).toBeUndefined();
    await h.work();
    v = await view(h, token);
    expect(v.computer!.shape).toEqual({ cpu: 4, memory: 8, disk: 20 });
    expect(v.message).toBeUndefined();
  });

  it('marks a renewal that paid for a new plan whose size the host refused', async () => {
    const h = await harness({}, undefined, { compute: hostOf8GB() });
    const { token } = await subscribe(h, 'you@example.com', { plan: 'pro', interval: 'monthly' });
    // the move to Max is scheduled for the renewal (a test of the renewal's own resize: set straight on the subscription)
    const sub = (await h.ctx.repo.subscriptions.find())[0]!;
    await h.ctx.repo.subscriptions.update(sub.id, { scheduledChange: { plan: 'max', interval: 'monthly', at: sub.periodEnd } });
    h.advance(30 * DAY + 1000);
    await h.worker.schedule();
    await h.work();
    const renewal = (await h.ctx.repo.payments.find({ purpose: 'renewal' }))[0]!;
    expect(renewal).toMatchObject({ status: 'approved', amount: 29_900 });
    expect(renewal.meta.notApplied).toMatchObject({ what: 'resize', why: 'refused', shape: { cpu: 4, memory: 16, disk: 40 } });
    const v = await view(h, token);
    expect(v.message).toBe(RESIZE_LINE);
    expect(v.computer!.shape).toMatchObject({ cpu: 4, memory: 8 });
    expect(h.logs.some((l) => l.startsWith('ALERT: computer') && l.includes(`order ${renewal.id} (renewal, 29900 halalas)`))).toBe(true);
  });

  it('marks both payments when a second plan change comes while the first resize still waits', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    h.compute.resize = async () => { throw E.providerRefused('host1 POST /computers/x/resize answered 409 too_big: too big'); };
    expect((await h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'pro', interval: 'monthly' } })).status).toBe(200);
    expect((await h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'max', interval: 'monthly' } })).status).toBe(200);
    const queued = await jobs(h, 'computer.resize');
    expect(queued).toHaveLength(1);
    expect(queued[0]!.payload).toMatchObject({ shape: { cpu: 4, memory: 16, disk: 40 } });
    await h.work();
    const upgrades = await h.ctx.repo.payments.find({ purpose: 'upgrade' });
    expect(upgrades).toHaveLength(2);
    for (const p of upgrades) expect(p.meta.notApplied, p.id).toMatchObject({ what: 'resize', why: 'refused' });
    expect((await view(h, token)).message).toBe(RESIZE_LINE);
  });
});

describe('a new computer the host refuses', () => {
  it('fails at once with a line that says what to do, not after twenty minutes of tries, and marks the checkout', async () => {
    const h = await harness({}, undefined, { compute: hostOf8GB() });
    const token = await h.signIn('big@example.com');
    const co = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'max', interval: 'monthly' } });
    await h.pay(co.json.sessionId);
    await h.work();
    expect((await jobs(h, 'computer.create'))[0]).toMatchObject({ status: 'failed', attempts: 1 });
    expect(await view(h, token)).toMatchObject({ state: 'failed', message: CREATE_LINE });
    const pay = (await h.ctx.repo.payments.get(co.json.sessionId))!;
    expect(pay.meta.notApplied).toMatchObject({ what: 'create', why: 'refused' });
    const alert = h.logs.find((l) => l.startsWith('ALERT: computer'))!;
    expect(alert).toContain(`order ${pay.id} (checkout`);
    expect(h.logs.join('\n')).not.toContain('big@example.com');
  });

  it('still tries eight times when the provider is only down, and marks the checkout when it gives up', async () => {
    const h = await harness();
    const token = await h.signIn('two@example.com');
    const co = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } });
    await h.pay(co.json.sessionId);
    for (let i = 0; i < 7; i++) { h.compute.failNext = 'down'; h.advance(10 * MINUTE); await h.work(); }
    expect((await view(h, token)).state).toBe('provisioning');
    h.compute.failNext = 'down'; h.advance(10 * MINUTE); await h.work();
    expect(await view(h, token)).toMatchObject({ state: 'failed', message: expect.stringContaining('Setting up didn’t finish') });
    expect((await h.ctx.repo.payments.get(co.json.sessionId))!.meta.notApplied).toMatchObject({ what: 'create', why: 'failed' });
  });
});

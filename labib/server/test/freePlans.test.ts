import { afterEach, describe, expect, it } from 'vitest';
import { CloudAccountSchema, CloudComputerSchema } from '@appubot/protocol';
import { HostProvider, type ComputeHost } from '../src/adapters/compute/host';
import { DAY } from '../src/util';
import { harness, subscribe, type Harness } from './helpers';

/** a computer given for nothing from the admin website: anyone, on the server the owner picks, and no billing ever */
const OWNER = 'owner@example.com';
const VIEWER = 'staff@example.com';
const PASSWORD = 'AdminStrongPass#2026';
const TOKEN = 't'.repeat(40);

interface Box { id: string; key: string; host: string; status: string; cpu: number; memoryMb: number; diskGb: number }
/** labib-hostd on a few hosts, as far as this server asks: its info, and a computer's life */
function hostds(names: string[]) {
  const boxes: Box[] = [];
  const info: Record<string, Record<string, unknown>> = {};
  const down = new Set<string>();
  /** a host that is answering but fails to make computers */
  const broken = new Set<string>();
  for (const n of names) info[n] = { maxComputers: 10, maxCpus: 4, maxMemoryMb: 8192, maxDiskGb: 20, memAvailableMb: 30_000, image: 'labib-computer:latest', imagePresent: true };
  const view = (b: Box) => ({ id: b.id, status: b.status, publicUrl: `https://${b.id}.${b.host}.test`, cpu: b.cpu, memoryMb: b.memoryMb, diskGb: b.diskGb });
  const fetchHost = (async (input: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(input));
    const host = u.hostname.split('.')[0]!;
    if (!info[host] || down.has(host)) throw new Error('connect ECONNREFUSED');
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    const path = u.pathname.replace('/v1', '');
    const mine = boxes.filter((b) => b.host === host);
    if (path === '/info') return Response.json({ computers: mine.length, running: mine.filter((b) => b.status === 'running').length, ...info[host] });
    if (path === '/computers/lookup') { const b = mine.find((x) => x.key === body.idempotencyKey); return b ? Response.json(view(b)) : Response.json({ error: { code: 'not_found' } }, { status: 404 }); }
    if (path === '/computers') {
      if (broken.has(host)) return Response.json({ error: { code: 'internal', message: 'docker is down' } }, { status: 500 });
      const b: Box = { id: `c${boxes.length + 1}`, key: String(body.idempotencyKey), host, status: 'running', cpu: Number(body.cpu), memoryMb: Number(body.memoryMb), diskGb: Number(body.diskGb) };
      boxes.push(b);
      return Response.json(view(b));
    }
    const [, , id, action] = path.split('/');
    const b = mine.find((x) => x.id === id);
    if (!b) return Response.json({ error: { code: 'not_found' } }, { status: 404 });
    if (action === 'stop') b.status = 'stopped';
    if (action === 'pause') b.status = 'paused';
    if (action === 'start') b.status = 'running';
    if (action === 'resize') { b.cpu = Number(body.cpu); b.memoryMb = Number(body.memoryMb); b.diskGb = Number(body.diskGb); }
    return Response.json(view(b));
  }) as typeof fetch;
  const list: ComputeHost[] = names.map((name) => ({ name, url: `https://${name}.test`, token: TOKEN }));
  return { boxes, info, down, broken, fetchHost, list };
}

let open: Harness[] = [];
afterEach(async () => { for (const h of open) await h.close(); open = []; });

async function start(names = ['host1', 'oci1']) {
  const d = hostds(names);
  // the servers' states come from the database, as in the real server (build.ts `loadHosts`)
  let h!: Harness;
  const hosts = async (): Promise<ComputeHost[]> => Promise.all(d.list.map(async (x) => ({ ...x, state: (await h.ctx.repo.computeHosts.get(x.name))?.state ?? 'active' })));
  h = await harness({ PANEL_OPERATORS: `${OWNER},${VIEWER}=viewer`, COMPUTE_HOSTS: JSON.stringify(d.list) }, undefined, { hostFetch: d.fetchHost, compute: new HostProvider(hosts, { fetch: d.fetchHost }) as never });
  open.push(h);
  const admin = async (email: string) => {
    const me = await h.services.auth.signUpPassword(email, PASSWORD);
    await h.ctx.repo.accounts.update(me.id, { emailVerified: true });
    const signIn = async () => {
      const r = await h.call('POST', '/v1/admin/login', { body: { email, password: PASSWORD } });
      expect(r.status).toBe(200);
      return r.json as { token: string; panelToken: string };
    };
    let s = await signIn();
    return async (method: string, path: string, body?: unknown) => {
      const ask = () => h.call(method, path, { token: s.token, headers: { 'x-panel-token': s.panelToken }, body });
      const r = await ask();
      // a test that moves the clock outlives the panel session (12 hours, 30 minutes idle)
      if (r.status !== 401) return r;
      s = await signIn();
      return ask();
    };
  };
  return { h, d, admin, owner: await admin(OWNER) };
}
const accountOf = async (h: Harness, email: string) => (await h.ctx.repo.accounts.one({ email }))!;
const subFor = async (h: Harness, email: string) => (await h.ctx.repo.subscriptions.one({ ownerKind: 'account', ownerId: (await accountOf(h, email)).id }))!;
const computerFor = async (h: Harness, email: string) => (await h.ctx.repo.computers.one({ ownerKind: 'account', ownerId: (await accountOf(h, email)).id }))!;

describe('a free computer from the admin website', () => {
  it('goes to the picked server, not the one with the most room, with no order and no payment', async () => {
    const { h, d, owner } = await start();
    const token = await h.signIn('friend@example.com');
    d.info.host1!.maxComputers = 50; // the roomiest: where a paid one would go
    const r = await owner('POST', '/v1/admin/free', { email: 'Friend@Example.com', plan: 'starter', server: 'oci1' });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ email: 'friend@example.com', created: false, server: 'oci1' });
    expect(r.json.passwordLink).toBeUndefined();
    await h.work();
    expect(d.boxes.map((b) => [b.host, b.cpu, b.memoryMb, b.diskGb])).toEqual([['oci1', 2, 4096, 12]]);
    expect((await computerFor(h, 'friend@example.com')).state).toBe('running');
    expect(await h.ctx.repo.payments.count({})).toBe(0);

    // the apps read it as a live plan that costs nothing
    const acc = await h.call('GET', '/v1/account', { token });
    expect(CloudAccountSchema.parse(acc.json).subscription!).toMatchObject({ status: 'active', plan: 'starter', free: true, cancelAtPeriodEnd: false });
    const comp = await h.call('GET', '/v1/computer', { token });
    expect(CloudComputerSchema.parse(comp.json).plan!.price!.amount).toBe(0);
  });

  it('makes an account for someone who has none, with a link that sets their password', async () => {
    const { h, d, owner } = await start();
    const r = await owner('POST', '/v1/admin/free', { email: 'new@example.com', name: 'Sara', plan: 'pro', server: 'oci1' });
    expect(r.status).toBe(200);
    expect(r.json.created).toBe(true);
    const url = new URL(r.json.passwordLink.url as string);
    expect(url.pathname).toBe('/reset-password');
    await h.work();
    expect(d.boxes).toHaveLength(1);
    // nobody gets in before the link is used, whatever password they try
    const signUp = (password: string) => h.call('POST', '/v1/auth/password/sign-up', { body: { email: 'new@example.com', password, device: { name: 'Web', platform: 'web' } } });
    expect((await signUp('Guessed-Pass#2026')).status).toBe(401);
    await h.services.auth.resetPassword(url.searchParams.get('t')!, 'Chosen-Pass#2026');
    const inn = await h.services.auth.signInPassword('new@example.com', 'Chosen-Pass#2026');
    expect(inn).toMatchObject({ name: 'Sara', emailVerified: true });
  });

  it('by an email somebody registered but never confirmed is refused; by that account, it is the owner’s call', async () => {
    const { h, d, owner } = await start();
    const squat = await h.services.auth.signUpPassword('friend@example.com', PASSWORD);
    const r = await owner('POST', '/v1/admin/free', { email: 'friend@example.com', plan: 'starter', server: 'oci1' });
    expect([r.status, r.json.error.code]).toEqual([409, 'unverified']);
    expect(await h.ctx.repo.subscriptions.count({})).toBe(0);
    expect((await owner('POST', '/v1/admin/free', { accountId: squat.id, plan: 'starter', server: 'oci1' })).status).toBe(200);
    await h.work();
    expect(d.boxes).toHaveLength(1);
  });

  it('is never charged: its months roll on, even after a long gap', async () => {
    const { h, owner } = await start();
    await h.signIn('friend@example.com');
    await owner('POST', '/v1/admin/free', { email: 'friend@example.com', plan: 'starter', server: 'oci1' });
    await h.work();
    const first = await subFor(h, 'friend@example.com');
    for (const days of [31, 100]) {
      h.advance(days * DAY);
      await h.services.billing.runRenewals();
      const s = await subFor(h, 'friend@example.com');
      expect(s.status).toBe('active');
      expect(s.periodStart).toBeLessThanOrEqual(h.now());
      expect(s.periodEnd).toBeGreaterThan(h.now());
      expect((s.periodEnd - first.periodEnd) % (30 * DAY)).toBe(0);
    }
    expect(await h.ctx.repo.payments.count({})).toBe(0);
  });

  it('with an end date ends by itself, keeps the files, and comes back on the same server when given again', async () => {
    const { h, d, owner } = await start();
    const token = await h.signIn('friend@example.com');
    const until = h.now() + 10 * DAY;
    await owner('POST', '/v1/admin/free', { email: 'friend@example.com', plan: 'starter', server: 'oci1', until });
    await h.work();
    expect((await h.call('GET', '/v1/account', { token })).json.subscription).toMatchObject({ cancelAtPeriodEnd: true, periodEnd: until, free: true });
    // the person can't turn it into a plan without an end
    expect((await h.call('POST', '/v1/billing/subscription', { token, body: { cancelAtPeriodEnd: false } })).status).toBe(409);
    h.advance(11 * DAY);
    await h.services.billing.runRenewals();
    await h.work();
    expect((await subFor(h, 'friend@example.com')).status).toBe('expired');
    expect((await computerFor(h, 'friend@example.com')).state).toBe('export-only');
    expect(d.boxes.map((b) => b.status)).toEqual(['stopped']);

    const id = (await accountOf(h, 'friend@example.com')).id;
    const elsewhere = await owner('POST', '/v1/admin/free', { accountId: id, plan: 'starter', server: 'host1' });
    expect([elsewhere.status, elsewhere.json.error.code]).toEqual([409, 'elsewhere']);
    expect((await owner('POST', '/v1/admin/free', { accountId: id, plan: 'starter' })).json).toMatchObject({ server: 'oci1' });
    await h.work();
    expect(d.boxes.map((b) => [b.host, b.status])).toEqual([['oci1', 'running']]);
    expect((await computerFor(h, 'friend@example.com')).state).toBe('running');
  });

  it('the owner ends it now, and only a free plan', async () => {
    const { h, d, owner } = await start();
    await h.signIn('friend@example.com');
    const { accountId } = (await owner('POST', '/v1/admin/free', { email: 'friend@example.com', plan: 'starter', server: 'oci1' })).json;
    await h.work();
    expect((await owner('POST', `/v1/admin/customers/${accountId}/free/end`, {})).json).toEqual({ ok: true, keptDays: 60 });
    await h.work();
    expect(d.boxes[0]!.status).toBe('stopped');
    expect((await owner('POST', `/v1/admin/customers/${accountId}/free/end`, {})).json.error.code).toBe('notFree');
    await subscribe(h, 'payer@example.com');
    const payer = (await accountOf(h, 'payer@example.com')).id;
    expect((await owner('POST', `/v1/admin/customers/${payer}/free/end`, {})).json.error.code).toBe('notFree');
    expect((await subFor(h, 'payer@example.com')).status).toBe('active');
  });

  it('given again with a bigger plan, resizes the computer already there', async () => {
    const { h, d, owner } = await start();
    await h.signIn('friend@example.com');
    const { accountId } = (await owner('POST', '/v1/admin/free', { email: 'friend@example.com', plan: 'starter', server: 'oci1' })).json;
    await h.work();
    expect((await owner('POST', '/v1/admin/free', { accountId, plan: 'pro' })).status).toBe(200);
    await h.work();
    expect(d.boxes.map((b) => [b.host, b.cpu, b.memoryMb, b.diskGb])).toEqual([['oci1', 4, 8192, 20]]);
    // and one too large for that server is refused
    expect((await owner('POST', '/v1/admin/free', { accountId, plan: 'max' })).json.error.code).toBe('tooBig');
  });

  it('someone who pays becomes free only when the owner says so, and their card is forgotten', async () => {
    const { h, owner } = await start();
    const { token } = await subscribe(h, 'payer@example.com', { plan: 'pro', interval: 'monthly' });
    const { id } = await accountOf(h, 'payer@example.com');
    expect((await subFor(h, 'payer@example.com')).recurringToken).toBeTruthy();
    const no = await owner('POST', '/v1/admin/free', { accountId: id, plan: 'pro' });
    expect([no.status, no.json.error.code]).toEqual([409, 'paysAlready']);
    expect((await subFor(h, 'payer@example.com')).free ?? null).toBeNull();
    expect((await owner('POST', '/v1/admin/free', { accountId: id, plan: 'pro', replacePaid: true })).status).toBe(200);
    const s = await subFor(h, 'payer@example.com');
    expect([s.recurringToken, s.free?.by]).toEqual([null, OWNER]);
    const paid = await h.ctx.repo.payments.count({});
    h.advance(40 * DAY);
    await h.services.billing.runRenewals();
    expect(await h.ctx.repo.payments.count({})).toBe(paid);
    expect((await subFor(h, 'payer@example.com')).status).toBe('active');
    // their own buttons have nothing to do on it
    expect((await h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'max', interval: 'monthly' } })).status).toBe(409);
  });

  it('someone whose free plan ended can buy one, which is charged like any other', async () => {
    const { h, owner } = await start();
    await h.signIn('friend@example.com');
    const { accountId } = (await owner('POST', '/v1/admin/free', { email: 'friend@example.com', plan: 'starter', server: 'oci1' })).json;
    await h.work();
    await owner('POST', `/v1/admin/customers/${accountId}/free/end`, {});
    await h.work();
    h.advance(DAY);
    await subscribe(h, 'friend@example.com', { plan: 'starter', interval: 'monthly' });
    expect((await subFor(h, 'friend@example.com')).free).toBeNull();
    h.advance(31 * DAY);
    await h.services.billing.runRenewals();
    expect(await h.ctx.repo.payments.count({ purpose: 'renewal', status: 'approved' })).toBe(1);
  });

  it('is refused, with nothing written, when the server can’t take it', async () => {
    const { h, d, owner } = await start();
    const ask = async (over: Record<string, unknown> = {}) => (await owner('POST', '/v1/admin/free', { email: 'new@example.com', plan: 'starter', server: 'oci1', ...over })).json.error?.code;
    expect(await ask({ server: undefined })).toBe('pickServer');
    expect(await ask({ server: 'host9' })).toBe('noServer');
    expect(await ask({ plan: 'max' })).toBe('tooBig');
    expect(await ask({ plan: 'team' })).toBe('badPlan');
    expect(await ask({ until: h.now() - 1 })).toBe('badDate');
    d.info.oci1!.maxComputers = 0;
    expect(await ask()).toBe('serverFull');
    d.info.oci1!.maxComputers = 10;
    d.info.oci1!.imagePresent = false;
    expect(await ask()).toBe('serverNoImage');
    d.info.oci1!.imagePresent = true;
    d.down.add('oci1');
    expect(await ask()).toBe('serverDown');
    d.down.clear();
    await owner('POST', '/v1/admin/servers/oci1/state', { state: 'draining' });
    expect(await ask()).toBe('serverDraining');
    expect(await accountOf(h, 'new@example.com')).toBeUndefined();
    expect(await h.ctx.repo.subscriptions.count({})).toBe(0);
  });

  it('a server that can’t make it is never swapped for another one, and an old payment isn’t blamed', async () => {
    const { h, d, owner } = await start();
    await subscribe(h, 'friend@example.com');
    const { id } = await accountOf(h, 'friend@example.com');
    // their first computer is long gone
    const c = await computerFor(h, 'friend@example.com');
    d.boxes.length = 0;
    await h.ctx.repo.computers.update(c.id, { state: 'deleted', providerId: null, deletedAt: h.now() });
    await h.ctx.repo.subscriptions.update((await subFor(h, 'friend@example.com')).id, { status: 'expired' });
    d.broken.add('oci1');
    expect((await owner('POST', '/v1/admin/free', { accountId: id, plan: 'starter', server: 'oci1' })).status).toBe(200);
    for (let i = 0; i < 10; i++) { await h.work(); h.advance(6 * 60_000); }
    expect(d.boxes).toEqual([]);
    expect((await computerFor(h, 'friend@example.com')).state).toBe('failed');
    expect((await h.ctx.repo.payments.find({})).every((p) => !p.meta.notApplied)).toBe(true);
    // tried again on the other server, it is made there
    expect((await owner('POST', '/v1/admin/free', { accountId: id, plan: 'starter', server: 'host1' })).status).toBe(200);
    await h.work();
    expect(d.boxes.map((b) => b.host)).toEqual(['host1']);
  });

  it('is the owner’s alone, is written down, and counts as nobody paying', async () => {
    const { h, owner, admin } = await start();
    const viewer = await admin(VIEWER);
    const body = { email: 'friend@example.com', plan: 'starter', server: 'oci1' };
    const no = await viewer('POST', '/v1/admin/free', body);
    expect([no.status, no.json.error.code]).toEqual([403, 'readOnly']);
    expect((await h.call('POST', '/v1/admin/free', { token: await h.signIn('friend@example.com'), body })).status).toBe(401);
    const { accountId } = (await owner('POST', '/v1/admin/free', body)).json;
    await h.work();
    expect((await viewer('POST', `/v1/admin/customers/${accountId}/free/end`, {})).status).toBe(403);
    const { overview } = (await owner('GET', '/v1/admin/overview')).json;
    expect(overview).toMatchObject({ payingCustomers: 0, trials: 0, freePlans: 1, monthlyHalalas: 0, received30Halalas: 0 });
    const d = (await owner('GET', `/v1/admin/customers/${accountId}`)).json;
    expect(d.line.plan).toMatchObject({ plan: 'starter', monthlyHalalas: 0, free: { until: null } });
    expect(d.computer.host).toBe('oci1');
    const log = await h.ctx.repo.panelAudit.find({ action: 'customer.free' });
    expect(log).toMatchObject([{ operator: OWNER, targetId: accountId, detail: { plan: 'starter', server: 'oci1', until: null } }]);
  });
});

/**
 * What the servers tell the backend (labib/hostd's `/v1/info`), over the real labib-hostd with an in-memory Docker: a new
 * computer goes where there is memory for it, a server that waits for a restart is told of once, and a computer that ran
 * out of memory tells its owner why it restarted.
 */
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CloudNoticesSchema } from '@appubot/protocol';
import { HostProvider, type ComputeHost } from '../src/adapters/compute/host';
import { DevKeptMailer, type KeptMessage } from '../src/adapters/messaging';
import { backendTokenFor } from '../src/context';
import { isRefusal } from '../src/errors';
import { sealSecret } from '../src/panel/totp';
import { DAY, MINUTE } from '../src/util';
import { loadConfig as hostdConfig } from '../../hostd/src/config';
import { Docker } from '../../hostd/src/docker';
import { Hostd } from '../../hostd/src/hostd';
import { createApp } from '../../hostd/src/http';
import { FakeDocker } from '../../hostd/test/fakeDocker';
import { SECRET, harness, subscribe, type Harness } from './helpers';

const TOKEN = 't'.repeat(40);
const clock = { now: () => Date.now() };

/** one server; `old`: what an older hostd doesn't say or do is taken off */
function server(name: string, o: { max?: number; mem?: number; old?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), `room-${name}-`));
  mkdirSync(join(dir, 'nginx'));
  const c = hostdConfig({ HOSTD_TOKEN: TOKEN, KNOCK_TOKEN: 'k'.repeat(40), MAP_FILE: join(dir, 'nginx', 'computers.map'), BACKUP_DIR: join(dir, 'b'), MAX_COMPUTERS: String(o.max ?? 5), PUBLIC_TIMEOUT_SECONDS: '0', READY_TIMEOUT_SECONDS: '5', RATE_LIMIT_PER_MIN: '100000' });
  const docker = new FakeDocker();
  const is = { mem: o.mem ?? 16_000, reboot: null as boolean | null, /** posted here, and what it says it has free: read before the last computer took it */ posts: 0, says: null as number | null };
  const hostd = new Hostd(c, { docker: new Docker(c.DOCKER_URL, docker.fetch), probe: async () => true, sleep: async () => undefined, now: () => clock.now(), memAvailableMb: async () => is.mem, rebootRequired: async () => is.reboot, room: async () => 500 * 1024 ** 3, log: () => undefined });
  const app = createApp(hostd, c);
  const answer = async (path: string, init?: RequestInit): Promise<Response> => {
    if (init?.method === 'POST' && path === '/v1/computers') is.posts += 1;
    const res = await app.request(path, init);
    if (path !== '/v1/info') return res;
    const j = await res.json() as Record<string, unknown>;
    // not the disk of the computer the tests run on: a full one would be told of too
    j.diskFreeMb = 500 * 1024;
    if (is.says !== null) j.memAvailableMb = is.says;
    if (o.old) for (const k of ['minAvailableMb', 'rebootRequired', 'memoryRestarts']) delete j[k];
    return Response.json(j);
  };
  return { name, docker, hostd, is, answer };
}
type Server = ReturnType<typeof server>;
const router = (servers: Server[]): typeof fetch => (async (input: string | URL | Request, init?: RequestInit) => {
  const u = new URL(String(input));
  const s = servers.find((x) => `${x.name}.labib.bot` === u.host);
  if (!s) throw new TypeError('fetch failed');
  return s.answer(u.pathname + u.search, init);
}) as typeof fetch;
const list = (servers: Server[]): ComputeHost[] => servers.map((s) => ({ name: s.name, url: `https://${s.name}.labib.bot`, token: TOKEN }));
const provider = (...servers: Server[]) => new HostProvider(list(servers), { fetch: router(servers) });
const spec = (key: string, host?: string) => ({
  name: 'labib-cmp_1', image: 'x', shape: { cpu: 2, memory: 4, disk: 12 }, port: 7443, idempotencyKey: key, ...(host ? { host } : {}),
  env: { LABIB_CLOUD_CONTROL_TOKEN: 'ctl_0123456789abcdef0123', LABIB_CLOUD_BACKEND_URL: 'https://run.labib.bot', LABIB_CLOUD_BACKEND_TOKEN: 'bk_cmp_1.x', LABIB_CLOUD_PORT: '7443' },
});
const made = (s: Server) => s.docker.containers.size;

describe('a new computer and the servers’ memory', () => {
  it('goes to a server with the memory for it, though another has more places', async () => {
    const a = server('one', { max: 9, mem: 4800 }), b = server('two', { max: 2, mem: 16_000 });
    expect((await provider(a, b).create(spec('k'))).id).toMatch(/^two:/);
    expect(a.is.posts).toBe(0);
  });

  it('a server that filled up since it was asked says no, and the next one makes it; each is asked once', async () => {
    const a = server('one', { max: 9, mem: 4800 }), b = server('two', { max: 2 });
    a.is.says = 16_000;
    expect((await provider(a, b).create(spec('k'))).id).toMatch(/^two:/);
    expect([a.is.posts, b.is.posts, made(a), made(b)]).toEqual([1, 1, 0, 1]);
    // both full: an error to try again later, nothing made anywhere
    b.is.mem = 4800; b.is.says = 16_000;
    const e = await provider(a, b).create(spec('k2')).catch((x: unknown) => x);
    expect(String(e)).toMatch(/503 low_memory/);
    expect(isRefusal(e)).toBe(false);
    expect([a.is.posts, b.is.posts, made(a), made(b)]).toEqual([2, 2, 0, 1]);
  });

  it('after any other error no second server is tried: the first may have made it', async () => {
    const a = server('one', { max: 9 }), b = server('two');
    a.docker.failNext = { prefix: '/containers/create', status: 500 };
    await expect(provider(a, b).create(spec('k'))).rejects.toThrow(/host one/);
    expect(b.is.posts).toBe(0);
  });

  it('one picked by hand never goes elsewhere', async () => {
    const a = server('one', { mem: 4800 }), b = server('two');
    await expect(provider(a, b).create(spec('k', 'one'))).rejects.toThrow(/no compute host has room \(one: 0\/5, 4800 MB free\)/);
    expect(made(b)).toBe(0);
  });

  it('an older hostd, which doesn’t say what it keeps free, is taken to keep 800 MB', async () => {
    const a = server('one', { old: true, mem: 4895 });
    await expect(provider(a).create(spec('k'))).rejects.toThrow(/4895 MB free/);
    a.is.mem = 4896;
    expect((await provider(a).create(spec('k'))).id).toMatch(/^one:/);
  });

  it('no room anywhere: a set number of tries, then the customer reads the honest line, the one payment is marked and the operator told', async () => {
    const a = server('one', { mem: 3000 });
    const h = await harness({}, undefined, { compute: provider(a) });
    const { token, orderId } = await subscribe(h);
    for (let i = 0; i < 12; i++) { h.advance(10 * MINUTE); await h.work(); }
    const [job] = await h.ctx.repo.jobs.find({ kind: 'computer.create' });
    expect(job).toMatchObject({ status: 'failed', attempts: 8 });
    expect((await h.call('GET', '/v1/computer', { token })).json).toMatchObject({ state: 'failed', message: 'Setting up didn’t finish. We’re on it; write to support if it takes more than a day.' });
    expect(h.payments.charges).toEqual([]);
    expect(await h.ctx.repo.payments.count({})).toBe(1);
    expect((await h.ctx.repo.payments.get(orderId))!.meta.notApplied).toBeTruthy();
    expect(h.logs.some((l) => l.includes('ALERT') && l.includes('gave up after its tries, no server had room for it') && l.includes(orderId))).toBe(true);
    expect([a.is.posts, made(a)]).toEqual([0, 0]);
  });
});

/* ------------------------------------------------------------------ the watch */

class Mailer extends DevKeptMailer {
  readonly configured = true;
  mails: KeptMessage[] = [];
  override async sendKept(m: KeptMessage): Promise<void> { this.mails.push(m); }
  about(title: string): string[] { return this.mails.filter((m) => m.subject.includes(title)).map((m) => m.subject); }
}
async function watched(...servers: Server[]) {
  const mailer = new Mailer();
  const f = router(servers);
  const h: Harness = await harness({ ALERT_EMAILS: 'ops@labib.test' }, undefined, { keptMailer: mailer, hostFetch: f, compute: new HostProvider(list(servers), { fetch: f }) });
  clock.now = h.now;
  for (const s of servers) await h.ctx.repo.computeHosts.insert({ id: s.name, url: `https://${s.name}.labib.bot`, token: sealSecret(SECRET, TOKEN), state: 'active', region: 'riyadh-1', provider: 'vps', computerDomain: `${s.name}.c.labib.bot`, createdAt: h.now(), createdBy: 'test' });
  const minutes = async (count: number, step = 1) => { for (let i = 0; i < count; i += step) { h.advance(step * MINUTE); await h.worker.watch.tick(); await h.ctx.alerts.settled(); } };
  return { h, mailer, minutes };
}

describe('a server that waits for a restart after an update', () => {
  const TITLE = 'The server one needs a restart';

  it('is told once, calmly, with what to do; never again while it waits, and once when it is done', async () => {
    const s = server('one');
    const { mailer, minutes } = await watched(s);
    s.is.reboot = false;
    await minutes(15);
    s.is.reboot = true;
    await minutes(9);
    expect(mailer.mails).toEqual([]);
    await minutes(3);
    expect(mailer.about(TITLE)).toEqual([`[Labib] Problem: ${TITLE}`]);
    const text = mailer.mails[0]!.text;
    for (const says of ['one: a system update is installed', 'stop for a minute or two', 'quiet hour', 'sudo reboot', 'You will hear once more, when it is done.']) expect(text).toContain(says);
    expect(text).not.toMatch(/once a day/);
    await minutes(9 * 24 * 60, 60);
    expect(mailer.about(TITLE)).toHaveLength(1);
    s.is.reboot = false;
    await minutes(15);
    expect(mailer.about(TITLE)).toEqual([`[Labib] Problem: ${TITLE}`, `[Labib] Over: ${TITLE}`]);
  });

  it('a server that doesn’t say (Alpine, an older hostd) raises nothing, and its silence isn’t taken for done', async () => {
    const s = server('one'), old = server('two', { old: true });
    old.is.reboot = true;
    const { mailer, minutes } = await watched(s, old);
    await minutes(60, 5);
    expect(mailer.mails).toEqual([]);
    s.is.reboot = true;
    await minutes(15);
    s.is.reboot = null;
    await minutes(60);
    expect(mailer.about('needs a restart')).toEqual([`[Labib] Problem: ${TITLE}`]);
  });
});

describe('a computer that ran out of memory', () => {
  const setup = async () => {
    const s = server('one');
    const w = await watched(s);
    const { token } = await subscribe(w.h);
    const a = (await w.h.ctx.repo.accounts.one({ email: 'you@example.com' }))!;
    const row = async () => (await w.h.ctx.repo.computers.one({ ownerKind: 'account', ownerId: a.id }))!;
    const box = `lc-${(await row()).providerId!.split(':')[1]}`;
    /** what Docker tells when gVisor's memory limit ends it, and hostd's look at that */
    const runsOut = async () => {
      const at = w.h.now();
      s.docker.tell(box, 'oom', at); s.docker.tell(box, 'die', at + 200); s.docker.tell(box, 'start', at + 400);
      w.h.advance(2000);
      await s.hostd.memoryTick();
    };
    const read = async (q = '&kinds=out_of_memory') => CloudNoticesSchema.parse((await w.h.call('GET', `/v1/computer/notices?after=0${q}`, { token })).json);
    return { ...w, s, token, row, runsOut, read };
  };

  it('tells its owner once a restart, and once an hour at most', async () => {
    const { h, minutes, runsOut, read, row } = await setup();
    await minutes(3);
    expect(await read()).toEqual({ seq: 0, items: [] });
    await runsOut();
    await minutes(30);
    const n = await read();
    expect(n).toEqual({ seq: 1, items: [{ seq: 1, at: expect.any(Number), bot: 'Labib', kind: 'out_of_memory' }] });
    expect(h.now() - n.items[0]!.at).toBeLessThan(32 * MINUTE);
    // again within the hour, and again: said no more; later it is
    await runsOut(); await minutes(5);
    expect((await read()).items).toHaveLength(1);
    await minutes(60);
    await runsOut(); await minutes(5);
    expect((await read()).items.map((i) => i.seq)).toEqual([1, 2]);
    // hostd names it for a day; that is one restart still
    await minutes(DAY / MINUTE + 60, 60);
    expect((await read()).items).toHaveLength(2);
    expect((await row()).state).not.toBe('failed');
  });

  it('an app from before, which can’t read this kind, gets the rest and goes on from there', async () => {
    const { h, minutes, runsOut, read, row } = await setup();
    await runsOut();
    await minutes(2);
    expect(await read('')).toEqual({ seq: 1, items: [] });
    const c = await row();
    // the computer hadn't heard of the backend's 1 and sends its own 1: it goes after
    const hb = await h.call('POST', '/v1/computer/heartbeat', { token: backendTokenFor(h.ctx, c.id), body: { busy: false, clients: 0, takeover: false, noticeSeq: 1, notices: [{ seq: 1, at: h.now(), bot: 'Ada', kind: 'done' }] } });
    expect(hb.json.noticeSeq).toBe(2);
    expect((await read('')).items.map((i) => [i.seq, i.kind])).toEqual([[2, 'done']]);
    expect((await read()).items.map((i) => [i.seq, i.kind])).toEqual([[1, 'out_of_memory'], [2, 'done']]);
  });

  it('one the backend doesn’t have is told to nobody', async () => {
    const { h } = await setup();
    expect(await h.services.computers.ranOutOfMemory('one:cabcdefabcde', h.now())).toBe(false);
    expect(await h.ctx.repo.notices.count({})).toBe(0);
  });
});

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { Docker } from '../src/docker';
import { BACKUP_EXCLUDES, DEFAULT_DNS, EXIT_NOT_MEASURED, EXIT_NO_ROOM, Hostd, HostdError, KNOCK_RETRY_MS, backupScript, computerCaps, computerDns, hostReboot, isGvisor, loggedPath, wakesFor } from '../src/hostd';
import { createApp } from '../src/http';
import { FakeDocker } from './fakeDocker';
import { SH, shPath } from './sh';

const TOKEN = 'h'.repeat(40);
const KNOCK = 'k'.repeat(40);
const ENV = { LABIB_CLOUD_CONTROL_TOKEN: 'ctl_0123456789abcdef', LABIB_CLOUD_BACKEND_URL: 'https://run.labib.bot', LABIB_CLOUD_BACKEND_TOKEN: 'bk_x.y' };

function setup(over: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'hostd-'));
  mkdirSync(join(dir, 'nginx'));
  const config = loadConfig({
    HOSTD_TOKEN: TOKEN, KNOCK_TOKEN: KNOCK, DOCKER_URL: 'http://docker-proxy:2375', MAP_FILE: join(dir, 'nginx', 'computers.map'), BACKUP_DIR: join(dir, 'backups'),
    MAX_COMPUTERS: '2', READY_TIMEOUT_SECONDS: '5', PUBLIC_TIMEOUT_SECONDS: '0', KNOCK_HOLD_SECONDS: '0', ...over,
  });
  const fd = new FakeDocker();
  // a job's tar writes its archive where the script says
  fd.onJob = async (c) => {
    const script = c.spec.Cmd?.[0] ?? '';
    const bind = c.spec.HostConfig.Mounts!.find((m) => m.Type === 'bind')!.Source;
    // what the script measures first: the computer's files, against the most the archive may take
    const most = /-le (\d+) \]/.exec(script)?.[1];
    if (most && files.kb === null) return EXIT_NOT_MEASURED;
    if (most && files.kb! * 1.05 > Number(most)) return EXIT_NO_ROOM;
    const m = /tar -czf \/backups\/(\S+)\.part/.exec(script);
    if (m) writeFileSync(join(bind, m[1]!), 'x'.repeat(100));
    return 0;
  };
  /** the computer's files on the disk (KiB; null: du fails), and the disk's free bytes (an error: it can't be measured) */
  const files: { kb: number | null } = { kb: 1024 };
  const disk: { free: number | Error } = { free: 500 * 1024 ** 3 };
  let mem = 8000;
  let reboot: boolean | null = null;
  const logs: string[] = [];
  let t = Date.UTC(2026, 10, 27, 10, 0, 0);
  const probes: string[] = [];
  const healthy = new Set<string>();
  const hostd = new Hostd(config, {
    docker: new Docker(config.DOCKER_URL, fd.fetch),
    // the gateway is asked on the computer's 127.0.0.1 port (hostd is on the host's network, not the computers')
    probe: async (url) => {
      probes.push(url);
      const port = /^http:\/\/127\.0\.0\.1:(\d+)\//.exec(url)?.[1];
      const c = port ? [...fd.containers.values()].find((x) => x.spec.Labels?.['labib.port'] === port) : undefined;
      return !port || c?.status === 'running' || healthy.has(url);
    },
    sleep: async () => { t += 1000; },
    now: () => t,
    memAvailableMb: async () => mem,
    rebootRequired: async () => reboot,
    room: async () => { if (disk.free instanceof Error) throw disk.free; return disk.free; },
    log: (line: string) => { logs.push(line); },
  });
  const app = createApp(hostd, config, { now: () => t });
  return {
    dir, config, fd, hostd, app, probes, logs, files, disk,
    setMem: (v: number) => { mem = v; }, setReboot: (v: boolean | null) => { reboot = v; }, now: () => t, advance: (ms: number) => { t += ms; },
    req: (method: string, path: string, body?: unknown, token = TOKEN) => app.request(path, {
      method, headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}), 'x-real-ip': '10.0.0.1' }, ...(body ? { body: JSON.stringify(body) } : {}),
    }),
  };
}
type S = ReturnType<typeof setup>;
// a Starter computer (labib/server/src/plans.ts: 2 vCPU, 4 GB, 12 GB)
const create = (s: S, key = 'create-cmp_1', o: Partial<{ cpu: number; memoryMb: number; diskGb: number }> = {}) =>
  s.hostd.create({ idempotencyKey: key, cpu: o.cpu ?? 2, memoryMb: o.memoryMb ?? 4096, diskGb: o.diskGb ?? 12, port: 7443, env: ENV });

describe('labib-hostd', () => {
  let s: S;
  beforeEach(() => { s = setup(); });

  it('creates a computer of exactly its plan\'s size, on 127.0.0.1 only, with its volume and address', async () => {
    const v = await create(s);
    expect(v.id).toMatch(/^c[a-z0-9]{11}$/);
    expect(v).toMatchObject({ status: 'running', publicUrl: `https://${v.id}.c.labib.bot`, cpu: 2, memoryMb: 4096, diskGb: 12 });
    const c = s.fd.containers.get(`lc-${v.id}`)!;
    expect(c.spec.Image).toBe('labib-computer:latest');
    expect(c.spec.HostConfig.PortBindings).toEqual({ '7443/tcp': [{ HostIp: '127.0.0.1', HostPort: '32100' }] });
    expect(c.spec.HostConfig.Mounts).toEqual([{ Type: 'volume', Source: `labib-c-${v.id}`, Target: '/data' }]);
    expect(c.spec.HostConfig).toMatchObject({ NanoCpus: 2e9, Memory: 4096 * 1048576, MemorySwap: 4096 * 1048576, PidsLimit: 2048, NetworkMode: 'labib-computers-isolated', SecurityOpt: ['no-new-privileges:true'] });
    expect(c.spec.Env).toEqual(expect.arrayContaining(['LABIB_CLOUD_PORT=7443', `LABIB_CLOUD_PUBLIC_URL=https://${v.id}.c.labib.bot`, 'LABIB_CLOUD_CONTROL_TOKEN=ctl_0123456789abcdef']));
    expect(s.fd.volumes.has(`labib-c-${v.id}`)).toBe(true);
    // the disk: an XFS project quota on its volume
    expect(s.fd.volumeOpts.get(`labib-c-${v.id}`)).toEqual({ size: '12G' });
    expect(readFileSync(s.config.MAP_FILE, 'utf8')).toContain(`${v.id} 127.0.0.1:32100;`);
  });

  it('gives every plan its size up to the largest (4 vCPU, 32 GB, 80 GB), and refuses past the host\'s caps instead of shrinking', async () => {
    const big = setup({ MAX_COMPUTERS: '5' });
    big.setMem(40_000);
    expect(await create(big, 'k-ultra', { cpu: 4, memoryMb: 32_768, diskGb: 80 })).toMatchObject({ cpu: 4, memoryMb: 32_768, diskGb: 80 });
    const small = setup({ MAX_CPUS: '1', MAX_MEMORY_MB: '2500', MAX_DISK_GB: '10' });
    await expect(create(small)).rejects.toMatchObject({ status: 409, code: 'too_big' });
    await expect(create(small, 'k2', { cpu: 1, memoryMb: 2048, diskGb: 12 })).rejects.toMatchObject({ status: 409, code: 'too_big', message: expect.stringContaining('MAX_DISK_GB') });
    expect(small.fd.containers.size).toBe(0);
    expect(small.fd.volumes.size).toBe(0);
  });

  it('a Docker that can\'t hold a disk quota refuses with a clear error; DISK_LIMIT=none makes an unlimited one that says so', async () => {
    s.fd.quotaSupport = false;
    await expect(create(s)).rejects.toMatchObject({ status: 503, code: 'no_disk_quota', message: expect.stringContaining('XFS') });
    expect(s.fd.containers.size).toBe(0);
    const none = setup({ DISK_LIMIT: 'none' });
    none.fd.quotaSupport = false;
    const v = await create(none);
    expect(v.diskGb).toBeNull();
    expect(none.fd.volumeOpts.has(`labib-c-${v.id}`)).toBe(false);
  });

  it('returns the same computer for the same idempotency key, and refuses past MAX_COMPUTERS', async () => {
    const a = await create(s, 'k1');
    expect((await create(s, 'k1')).id).toBe(a.id);
    const b = await create(s, 'k2');
    expect(b.id).not.toBe(a.id);
    expect(s.fd.containers.get(`lc-${b.id}`)!.spec.HostConfig.PortBindings!['7443/tcp']![0]!.HostPort).toBe('32101');
    await expect(create(s, 'k3')).rejects.toMatchObject({ status: 409, code: 'host_full' });
  });

  it('refuses environment variables that are not LABIB_*, and a missing control token', async () => {
    await expect(s.hostd.create({ idempotencyKey: 'k', cpu: 1, memoryMb: 1024, port: 7443, env: { ...ENV, LD_PRELOAD: '/x.so' } })).rejects.toMatchObject({ code: 'invalid' });
    await expect(s.hostd.create({ idempotencyKey: 'k', cpu: 1, memoryMb: 1024, port: 7443, env: { LABIB_CLOUD_BACKEND_URL: 'x' } })).rejects.toMatchObject({ code: 'invalid' });
    expect(s.fd.containers.size).toBe(0);
  });

  it('removes what it made when the computer never answers', async () => {
    let now = 0;
    const h2 = new Hostd(s.config, { docker: new Docker(s.config.DOCKER_URL, s.fd.fetch), probe: async () => false, sleep: async () => { now += 1000; }, now: () => now, log: () => undefined });
    await expect(h2.create({ idempotencyKey: 'k', cpu: 1, memoryMb: 1024, port: 7443, env: ENV })).rejects.toMatchObject({ code: 'not_ready' });
    expect(s.fd.containers.size).toBe(0);
    expect(s.fd.volumes.size).toBe(0);
  });

  it('pauses by stopping, starts again and waits for health; refuses a start the host has no memory for', async () => {
    const v = await create(s);
    expect((await s.hostd.pause(v.id)).status).toBe('paused');
    expect(s.fd.containers.get(`lc-${v.id}`)!.status).toBe('exited');
    expect((await s.hostd.get(v.id))!.status).toBe('stopped');
    s.setMem(4500); // 4500 - 4096 < 800
    await expect(s.hostd.start(v.id)).rejects.toMatchObject({ code: 'low_memory' });
    // opened only to be copied from: no agent runs, so it needs less; still never past what the host keeps
    s.setMem(1700); // 1700 - 1024 < 800
    await expect(s.hostd.start(v.id, { copy: true })).rejects.toMatchObject({ code: 'low_memory' });
    s.setMem(4500);
    expect((await s.hostd.start(v.id, { copy: true })).status).toBe('running');
    await s.hostd.pause(v.id);
    s.setMem(8000);
    expect((await s.hostd.start(v.id)).status).toBe('running');
    expect(s.probes.at(-1)).toBe(`http://127.0.0.1:${s.fd.containers.get(`lc-${v.id}`)!.spec.Labels!['labib.port']}/api/health`);
  });

  it('resizes within the limits and rebuilds from the image keeping volume, port and settings', async () => {
    const v = await create(s);
    expect(await s.hostd.resize(v.id, 4, 8192, 20)).toMatchObject({ cpu: 4, memoryMb: 8192, diskGb: 12 });
    await expect(s.hostd.resize(v.id, 8, 64_000)).rejects.toMatchObject({ code: 'too_big' });
    expect(await s.hostd.get(v.id)).toMatchObject({ cpu: 4, memoryMb: 8192 });
    const before = s.fd.containers.get(`lc-${v.id}`)!;
    const r = await s.hostd.rebuild(v.id);
    const after = s.fd.containers.get(`lc-${v.id}`)!;
    expect(r.status).toBe('running');
    expect(after.id).not.toBe(before.id);
    expect(after.spec.Labels).toEqual(before.spec.Labels);
    expect(after.spec.HostConfig.Mounts).toEqual(before.spec.HostConfig.Mounts);
    expect(after.spec.Env).toEqual(expect.arrayContaining(['LABIB_CLOUD_CONTROL_TOKEN=ctl_0123456789abcdef']));
  });

  it('deletes the container, the volume, the backups and the map line', async () => {
    const v = await create(s);
    await s.hostd.createBackup(v.id, 'manual');
    await s.hostd.delete(v.id);
    expect(s.fd.containers.size).toBe(0);
    expect(s.fd.volumes.size).toBe(0);
    expect(existsSync(join(s.config.BACKUP_DIR, v.id))).toBe(false);
    expect(readFileSync(s.config.MAP_FILE, 'utf8')).not.toContain(v.id);
    expect(await s.hostd.get(v.id)).toBeNull();
  });

  it('backs up with a job container (volume read-only, no network), keeps the newest of each kind, restores', async () => {
    const v = await create(s);
    for (let i = 0; i < 9; i++) { await s.hostd.createBackup(v.id, 'nightly'); s.advance(60_000); }
    const m = await s.hostd.createBackup(v.id, 'manual');
    const list = await s.hostd.listBackups(v.id);
    expect(list.filter((b) => b.kind === 'nightly')).toHaveLength(7);
    expect(list[0]).toEqual(m);
    expect(m).toMatchObject({ kind: 'manual', sizeBytes: 100, createdAt: expect.any(Number) });
    const job = s.fd.calls.filter((c) => c.startsWith('POST /containers/create')).length;
    expect(job).toBeGreaterThan(1);
    expect([...s.fd.containers.keys()].filter((n) => n.includes('-job-'))).toEqual([]);
    await s.hostd.restoreBackup(v.id, m.id);
    expect(s.fd.containers.get(`lc-${v.id}`)!.status).toBe('running');
    await expect(s.hostd.restoreBackup(v.id, 'manual-20990101T000000')).rejects.toMatchObject({ code: 'not_found' });
    await s.hostd.deleteBackup(v.id, m.id);
    expect((await s.hostd.listBackups(v.id)).some((b) => b.id === m.id)).toBe(false);
  });

  it('a failed backup job is an error, and its container is removed', async () => {
    const v = await create(s);
    s.fd.onJob = async () => 2;
    await expect(s.hostd.createBackup(v.id, 'manual')).rejects.toMatchObject({ code: 'job_failed' });
    expect([...s.fd.containers.keys()].filter((n) => n.includes('-job-'))).toEqual([]);
  });

  it('the watchdog stops every running computer when the host runs short of memory', async () => {
    const a = await create(s, 'a');
    await create(s, 'b');
    expect(await s.hostd.watchdogTick()).toBe(0);
    s.setMem(700);
    expect(await s.hostd.watchdogTick()).toBe(2);
    expect((await s.hostd.get(a.id))!.status).toBe('stopped');
  });

  it('only accepts ids it makes (no path tricks)', async () => {
    await expect(s.hostd.start('../etc')).rejects.toBeInstanceOf(HostdError);
    expect(await s.hostd.get('lc-x')).toBeNull();
  });
});

describe('labib-hostd HTTP', () => {
  let s: S;
  beforeEach(() => { s = setup(); });

  it('needs the token on every /v1 route; /health is open', async () => {
    expect((await s.app.request('/health')).status).toBe(200);
    expect((await s.req('GET', '/v1/info', undefined, 'wrong'.repeat(10))).status).toBe(401);
    expect((await s.app.request('/v1/info')).status).toBe(401);
    const r = await s.req('GET', '/v1/info');
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ computers: 0, maxComputers: 2, maxCpus: 4, maxMemoryMb: 32_768, maxDiskGb: 80, imagePresent: true, memAvailableMb: 8000 });
  });

  it('runs a computer through its life over HTTP', async () => {
    const c = await s.req('POST', '/v1/computers', { idempotencyKey: 'k', cpu: 1, memoryMb: 2048, port: 7443, env: ENV });
    expect(c.status).toBe(201);
    const v = (await c.json()) as { id: string };
    expect((await s.req('GET', `/v1/computers/${v.id}`)).status).toBe(200);
    expect(await (await s.req('POST', `/v1/computers/${v.id}/pause`)).json()).toMatchObject({ status: 'paused' });
    expect(await (await s.req('POST', `/v1/computers/${v.id}/start`)).json()).toMatchObject({ status: 'running' });
    expect(await (await s.req('POST', `/v1/computers/${v.id}/resize`, { cpu: 0.5, memoryMb: 1024 })).json()).toMatchObject({ cpu: 0.5, memoryMb: 1024 });
    const b = (await (await s.req('POST', `/v1/computers/${v.id}/backups`, { kind: 'manual' })).json()) as { id: string };
    expect(((await (await s.req('GET', `/v1/computers/${v.id}/backups`)).json()) as { backups: unknown[] }).backups).toHaveLength(1);
    expect((await s.req('POST', `/v1/computers/${v.id}/backups/${b.id}/restore`)).status).toBe(204);
    expect((await s.req('DELETE', `/v1/computers/${v.id}`)).status).toBe(204);
    const gone = await s.req('GET', `/v1/computers/${v.id}`);
    expect(gone.status).toBe(404);
    expect(await gone.json()).toEqual({ error: { code: 'not_found', message: 'No such computer.' } });
  });

  it('answers bad bodies with 400 and a full host with 409', async () => {
    expect((await s.req('POST', '/v1/computers', { cpu: 1 })).status).toBe(400);
    s = setup({ MAX_COMPUTERS: '0' });
    const r = await s.req('POST', '/v1/computers', { idempotencyKey: 'k', cpu: 1, memoryMb: 2048, port: 7443, env: ENV });
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ error: { code: 'host_full' } });
  });

  it('limits requests per client address', async () => {
    s = setup({ RATE_LIMIT_PER_MIN: '3' });
    for (let i = 0; i < 3; i++) expect((await s.req('GET', '/v1/info')).status).toBe(200);
    expect((await s.req('GET', '/v1/info')).status).toBe(429);
    s.advance(61_000);
    expect((await s.req('GET', '/v1/info')).status).toBe(200);
  });
});

describe('labib-hostd: a knock on a sleeping computer\'s address wakes it', () => {
  let s: S;
  beforeEach(() => { s = setup(); });
  const knock = (id: string, path = '/secure', token = KNOCK) => s.app.request(`/knock/${id}`, { method: 'POST', headers: { 'x-labib-path': path, 'x-labib-knock': token } });
  const state = (id: string) => s.fd.containers.get(`lc-${id}`)!.status;

  it('wakes one in idle sleep when the apps open their channel; answers 503 waking at once', async () => {
    const v = await create(s);
    await s.hostd.pause(v.id);
    expect(await s.hostd.isAsleep(v.id)).toBe(true);
    const r = await knock(v.id);
    expect(r.status).toBe(503);
    expect(r.headers.get('retry-after')).toBe('5');
    expect(await r.json()).toMatchObject({ error: { code: 'waking' } });
    // a second knock while it starts joins the wake
    expect(await (await knock(v.id)).json()).toMatchObject({ error: { code: 'waking' } });
    await s.hostd.wakeUnderWay(v.id);
    expect(state(v.id)).toBe('running');
    expect(await s.hostd.isAsleep(v.id)).toBe(false);
    // up: nginx would not ask; if it does (the gateway still coming up), nothing is started again
    expect(await (await knock(v.id)).json()).toMatchObject({ error: { code: 'not_ready' } });
  });

  it('Telegram\'s deliveries wake it too; a scanner asking for / or /favicon.ico does not', async () => {
    expect(['/secure', '/telegram/abc'].map(wakesFor)).toEqual([true, true]);
    expect(['/', '/favicon.ico', '/secure/x', '/api/health', ''].map(wakesFor)).toEqual([false, false, false, false, false]);
    const v = await create(s);
    await s.hostd.pause(v.id);
    expect(await (await knock(v.id, '/favicon.ico')).json()).toMatchObject({ error: { code: 'asleep' } });
    expect(state(v.id)).toBe('exited');
    expect(await (await knock(v.id, '/telegram/bot1')).json()).toMatchObject({ error: { code: 'waking' } });
    await s.hostd.wakeUnderWay(v.id);
    expect(state(v.id)).toBe('running');
  });

  it('a shared page\'s link (/p/<43-character key>) wakes it, and its visitor reads a page that loads again by itself', async () => {
    const key = 'A'.repeat(21) + '_-' + 'z9'.repeat(10);
    expect(key).toHaveLength(43);
    expect([`/p/${key}`].map(wakesFor)).toEqual([true]);
    // a short, long or odd key, or anything else under /p/, wakes nothing
    expect([`/p/${key.slice(1)}`, `/p/${key}x`, `/p/${key}/`, `/p/${key.slice(0, 42)}.`, '/p/', '/p', `/px/${key}`].map(wakesFor)).toEqual([false, false, false, false, false, false, false]);
    const v = await create(s);
    await s.hostd.pause(v.id);
    // a malformed link: not woken, and the visitor reads that the page is not available now (no refresh)
    const no = await knock(v.id, '/p/short');
    expect(no.status).toBe(503);
    expect(no.headers.get('content-type')).toMatch(/^text\/html/);
    expect(no.headers.get('x-robots-tag')).toMatch(/noindex/);
    expect(no.headers.get('content-security-policy')).toMatch(/default-src 'none'/);
    const noBody = await no.text();
    expect(noBody).toContain('This page isn’t available right now');
    expect(noBody).toContain('هذه الصفحة غير متاحة الآن');
    expect(noBody).not.toContain('http-equiv="refresh"');
    expect(state(v.id)).toBe('exited');
    // a well-formed one: woken, and the page loads again in 3 seconds
    const r = await knock(v.id, `/p/${key}`);
    expect(r.status).toBe(503);
    expect(r.headers.get('retry-after')).toBe('3');
    const body = await r.text();
    expect(body).toContain('<meta http-equiv="refresh" content="3">');
    expect(body).toContain('This page is waking up');
    expect(body).toContain('الصفحة قيد التحميل');
    await s.hostd.wakeUnderWay(v.id);
    expect(state(v.id)).toBe('running');
    // the wake is logged, the link's key never (it is the whole secret)
    expect(s.logs.some((l) => l.includes(`woke ${v.id} (a knock on /p/…)`))).toBe(true);
    expect(s.logs.some((l) => l.includes(key.slice(0, 8)))).toBe(false);
    expect(loggedPath(`/p/${key}`)).toBe('/p/…');
    expect(loggedPath('/p/short')).toBe('/p/…');
    expect(loggedPath('/secure')).toBe('/secure');
    // the apps' own knocks keep their JSON
    expect(await (await knock(v.id)).json()).toMatchObject({ error: { code: 'not_ready' } });
  });

  it('never wakes one stopped for its plan (on hold, plan ended), nor an id it does not have', async () => {
    const v = await create(s);
    await s.hostd.pause(v.id);
    await s.hostd.stop(v.id);
    expect(await s.hostd.isAsleep(v.id)).toBe(false);
    expect(await (await knock(v.id)).json()).toMatchObject({ error: { code: 'stopped' } });
    expect(state(v.id)).toBe('exited');
    expect((await knock('cnotacomputer')).status).toBe(404);
    expect((await knock('..')).status).toBe(404);
  });

  it('a wake the host has no memory for fails, and knocks wait before trying again', async () => {
    const v = await create(s);
    await s.hostd.pause(v.id);
    s.setMem(4500);
    expect(await (await knock(v.id)).json()).toMatchObject({ error: { code: 'waking' } });
    await s.hostd.wakeUnderWay(v.id);
    expect(state(v.id)).toBe('exited');
    s.setMem(8000);
    expect(await (await knock(v.id)).json()).toMatchObject({ error: { code: 'asleep' } });
    s.advance(KNOCK_RETRY_MS);
    expect(await (await knock(v.id)).json()).toMatchObject({ error: { code: 'waking' } });
    await s.hostd.wakeUnderWay(v.id);
    expect(state(v.id)).toBe('running');
  });

  it('a computer the watchdog stopped wakes on a knock (the backend still has it running); the backend\'s start clears the mark', async () => {
    const v = await create(s);
    s.setMem(700);
    await s.hostd.watchdogTick();
    expect(await s.hostd.isAsleep(v.id)).toBe(true);
    s.setMem(8000);
    expect(await (await knock(v.id)).json()).toMatchObject({ error: { code: 'waking' } });
    await s.hostd.wakeUnderWay(v.id);
    expect(state(v.id)).toBe('running');
    await s.hostd.pause(v.id);
    await s.hostd.start(v.id);
    expect(await s.hostd.isAsleep(v.id)).toBe(false);
  });

  it('holds a /secure knock until the wake finishes (up to KNOCK_HOLD_SECONDS), then answers Retry-After: 1', async () => {
    const held = setup({ KNOCK_HOLD_SECONDS: '5' });
    const v = await create(held);
    await held.hostd.pause(v.id);
    const r = await held.app.request(`/knock/${v.id}`, { method: 'POST', headers: { 'x-labib-path': '/secure', 'x-labib-knock': KNOCK } });
    expect(r.status).toBe(503);
    expect(r.headers.get('retry-after')).toBe('1');
    expect(await r.json()).toMatchObject({ error: { code: 'waking' } });
    expect(held.fd.containers.get(`lc-${v.id}`)!.status).toBe('running');
    expect(await held.hostd.isAsleep(v.id)).toBe(false);
  });

  it('bounds the /secure knock hold to KNOCK_HOLD_SECONDS when a start is slow, and never holds /p/ visitors', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hostd-hold-'));
    mkdirSync(join(dir, 'nginx'));
    const config = loadConfig({
      HOSTD_TOKEN: TOKEN, KNOCK_TOKEN: KNOCK, DOCKER_URL: 'http://docker-proxy:2375', MAP_FILE: join(dir, 'nginx', 'computers.map'), BACKUP_DIR: join(dir, 'backups'),
      MAX_COMPUTERS: '2', READY_TIMEOUT_SECONDS: '5', PUBLIC_TIMEOUT_SECONDS: '0', KNOCK_HOLD_SECONDS: '1',
    });
    const fd = new FakeDocker();
    let releaseProbe!: () => void;
    let blockProbe = false;
    const hostd = new Hostd(config, {
      docker: new Docker(config.DOCKER_URL, fd.fetch),
      probe: async () => {
        if (!blockProbe) return true;
        await new Promise<void>((r) => { releaseProbe = r; });
        return true;
      },
      sleep: async () => undefined,
      memAvailableMb: async () => 8000,
      log: () => undefined,
    });
    const app = createApp(hostd, config);
    const v = await hostd.create({ idempotencyKey: 'k-slow', cpu: 2, memoryMb: 4096, diskGb: 12, port: 7443, env: ENV });
    await hostd.pause(v.id);
    blockProbe = true;
    const t0 = Date.now();
    // /p/<key> returns immediately without waiting for the slow wake
    const key = 'B'.repeat(43);
    const visitor = await app.request(`/knock/${v.id}`, { method: 'POST', headers: { 'x-labib-path': `/p/${key}`, 'x-labib-knock': KNOCK } });
    expect(visitor.status).toBe(503);
    expect(Date.now() - t0).toBeLessThan(500);
    // /secure waits up to KNOCK_HOLD_SECONDS (1 s) then answers 503 with Retry-After: 5
    const appKnock = await app.request(`/knock/${v.id}`, { method: 'POST', headers: { 'x-labib-path': '/secure', 'x-labib-knock': KNOCK } });
    expect(appKnock.status).toBe(503);
    expect(appKnock.headers.get('retry-after')).toBe('5');
    releaseProbe();
    await hostd.wakeUnderWay(v.id);
    rmSync(dir, { recursive: true, force: true });
  });

  it('the mark is a file, so it outlives a restart of hostd, and goes with the computer', async () => {
    const v = await create(s);
    await s.hostd.pause(v.id);
    expect(existsSync(join(s.config.BACKUP_DIR, '.asleep', v.id))).toBe(true);
    await s.hostd.cleanupAtStart();
    expect(await s.hostd.isAsleep(v.id)).toBe(true);
    await s.hostd.delete(v.id);
    expect(existsSync(join(s.config.BACKUP_DIR, '.asleep', v.id))).toBe(false);
  });
});

describe('config', () => {
  it('refuses a short token and accepts the defaults', () => {
    expect(() => loadConfig({ HOSTD_TOKEN: 'short', KNOCK_TOKEN: KNOCK })).toThrow(/HOSTD_TOKEN/);
    expect(() => loadConfig({ HOSTD_TOKEN: TOKEN })).toThrow(/KNOCK_TOKEN/);
    expect(() => loadConfig({ HOSTD_TOKEN: TOKEN, KNOCK_TOKEN: 'short' })).toThrow(/KNOCK_TOKEN/);
    expect(loadConfig({ HOSTD_TOKEN: TOKEN, KNOCK_TOKEN: KNOCK })).toMatchObject({
      PORT: 8787, HOST: '127.0.0.1', IMAGE: 'labib-computer:latest', MAX_COMPUTERS: 1, MIN_AVAILABLE_MB: 800, COMPUTER_DOMAIN: 'c.labib.bot',
      HOSTD_RUNTIME: 'runsc', NETWORK: 'labib-computers-isolated', CHROMIUM_NO_SANDBOX: '0', DOCKER_URL: 'http://127.0.0.1:2375', KNOCK_HOLD_SECONDS: 10,
    });
  });
});

describe('labib-hostd isolation', () => {
  let s: S;
  beforeEach(() => { s = setup(); });

  it('runs each computer under gVisor with every capability dropped but what its start needs, and no new privileges', async () => {
    const v = await create(s);
    const hc = s.fd.containers.get(`lc-${v.id}`)!.spec.HostConfig;
    expect(hc).toMatchObject({ Runtime: 'runsc', CapDrop: ['ALL'], SecurityOpt: ['no-new-privileges:true'] });
    // NET_ADMIN and NET_RAW under gVisor only: the start writes the network hold's rules on gVisor's own netstack with them
    expect([...hc.CapAdd!].sort()).toEqual(['CHOWN', 'DAC_OVERRIDE', 'FOWNER', 'KILL', 'NET_ADMIN', 'NET_RAW', 'SETGID', 'SETPCAP', 'SETUID']);
    expect(hc.CapAdd).not.toContain('SYS_ADMIN');
    // Chromium keeps its sandbox unless the host asks for the fallback
    expect(s.fd.containers.get(`lc-${v.id}`)!.spec.Env!.some((e) => e.startsWith('LABIB_CHROMIUM_NO_SANDBOX'))).toBe(false);
  });

  it('never gives the network capabilities under runc, where they would reach the host kernel', async () => {
    const r = setup({ HOSTD_RUNTIME: 'runc' });
    const v = await create(r);
    const hc = r.fd.containers.get(`lc-${v.id}`)!.spec.HostConfig;
    expect(hc.Runtime).toBe('runc');
    expect(hc.CapAdd).not.toContain('NET_ADMIN');
    expect(hc.CapAdd).not.toContain('NET_RAW');
    expect(isGvisor('runsc')).toBe(true);
    expect(isGvisor('runsc-net')).toBe(true);
    expect(isGvisor('runc')).toBe(false);
    expect(isGvisor('runscx')).toBe(false);
    expect(computerCaps('kata')).not.toContain('NET_ADMIN');
  });

  it('a computer under runsc-net keeps them, and its backup jobs run under HOSTD_JOB_RUNTIME with none', async () => {
    const r = setup({ HOSTD_RUNTIME: 'runsc-net', HOSTD_JOB_RUNTIME: 'runsc' });
    r.fd.runtimes = { runsc: {}, 'runsc-net': {} };
    const v = await create(r);
    expect(r.fd.containers.get(`lc-${v.id}`)!.spec.HostConfig).toMatchObject({ Runtime: 'runsc-net', CapAdd: expect.arrayContaining(['NET_ADMIN', 'NET_RAW']) });
    let job: (typeof r.fd.containers extends Map<string, infer C> ? C : never) | undefined;
    const prev = r.fd.onJob;
    r.fd.onJob = async (c) => { job = c; return prev(c); };
    await r.hostd.createBackup(v.id, 'manual');
    expect(job!.spec.HostConfig).toMatchObject({ Runtime: 'runsc', NetworkMode: 'none' });
    expect(job!.spec.HostConfig.CapAdd).not.toContain('NET_ADMIN');
  });

  it('gives a computer under gVisor DNS servers it can reach (Docker\'s 127.0.0.11 is out of gVisor\'s reach), and none under runc', async () => {
    const r = setup({ HOSTD_RUNTIME: 'runsc-net', HOSTD_JOB_RUNTIME: 'runsc', HOSTD_DNS: '153.92.2.6, 9.9.9.9' });
    r.fd.runtimes = { runsc: {}, 'runsc-net': {} };
    const v = await create(r);
    const c = r.fd.containers.get(`lc-${v.id}`)!;
    expect(c.spec.HostConfig.Dns).toEqual(['153.92.2.6', '9.9.9.9']);
    expect(c.spec.Env).toContain('LABIB_DNS=153.92.2.6 9.9.9.9');
    // a rebuild (the owner's computer moving to gVisor) gets them too
    await r.hostd.rebuild(v.id);
    expect(r.fd.containers.get(`lc-${v.id}`)!.spec.Env).toContain('LABIB_DNS=153.92.2.6 9.9.9.9');
    const runc = setup({ HOSTD_RUNTIME: 'runc', HOSTD_DNS: '153.92.2.6' });
    const w = await create(runc);
    expect(runc.fd.containers.get(`lc-${w.id}`)!.spec.HostConfig.Dns).toBeUndefined();
    expect(runc.fd.containers.get(`lc-${w.id}`)!.spec.Env!.some((e) => e.startsWith('LABIB_DNS'))).toBe(false);
  });

  it('takes the DNS servers from HOSTD_DNS, else the host\'s usable ones, else a default', () => {
    expect(computerDns('153.92.2.6 2a02:4780::53,1.1.1.1')).toEqual({ servers: ['153.92.2.6', '2a02:4780::53', '1.1.1.1'], from: 'HOSTD_DNS' });
    expect(() => computerDns('dns.example.com')).toThrow(/HOSTD_DNS: not an IP address: dns.example.com/);
    // host1's: an IPv4 and an IPv6 server; IPv4 first
    expect(computerDns(undefined, 'nameserver 2a02:4780:27:abcd::53\nnameserver 153.92.2.6\noptions edns0\n')).toEqual({ servers: ['153.92.2.6', '2a02:4780:27:abcd::53'], from: 'host' });
    // a local stub (systemd-resolved) or Docker's own resolver can't serve a computer
    expect(computerDns('', 'nameserver 127.0.0.53\n')).toEqual({ servers: [...DEFAULT_DNS], from: 'default' });
    expect(computerDns(undefined, 'nameserver 127.0.0.11\nnameserver fe80::1%eth0\n')).toEqual({ servers: [...DEFAULT_DNS], from: 'default' });
  });

  it('refuses to create when the job runtime is missing', async () => {
    const r = setup({ HOSTD_RUNTIME: 'runsc-net', HOSTD_JOB_RUNTIME: 'runsc' });
    r.fd.runtimes = { 'runsc-net': {} };
    await expect(create(r)).rejects.toMatchObject({ status: 503, code: 'no_runtime', message: expect.stringMatching(/HOSTD_JOB_RUNTIME/) });
  });

  it('a backup job runs under the same runtime with only the capabilities tar needs', async () => {
    const v = await create(s);
    let job: (typeof s.fd.containers extends Map<string, infer C> ? C : never) | undefined;
    const prev = s.fd.onJob;
    s.fd.onJob = async (c) => { job = c; return prev(c); };
    await s.hostd.createBackup(v.id, 'manual');
    expect(job!.spec.HostConfig).toMatchObject({ Runtime: 'runsc', CapDrop: ['ALL'], NetworkMode: 'none' });
    expect([...job!.spec.HostConfig.CapAdd!].sort()).toEqual(['CHOWN', 'DAC_OVERRIDE', 'FOWNER', 'FSETID']);
  });

  it('HOSTD_RUNTIME picks the runtime; a missing one refuses with a clear error, whether /info shows it or Docker does', async () => {
    const r = setup({ HOSTD_RUNTIME: 'runc' });
    const v = await create(r);
    expect(r.fd.containers.get(`lc-${v.id}`)!.spec.HostConfig.Runtime).toBe('runc');
    s.fd.runtimes = { runc: {} };
    await expect(create(s)).rejects.toMatchObject({ status: 503, code: 'no_runtime', message: expect.stringContaining('Install gVisor') });
    expect(s.fd.containers.size).toBe(0);
    // the proxy hides /info: Docker's own refusal becomes the same error, and nothing is left behind
    s.fd.runtimes = null;
    const orig = s.fd.fetch;
    s.fd.fetch = async (i, init) => {
      const u = new URL(String(i));
      if (u.pathname === '/containers/create' && !u.searchParams.get('name')!.includes('-job-')) return new Response(JSON.stringify({ message: 'Error response from daemon: unknown or invalid runtime name: runsc' }), { status: 400 });
      return orig(i, init);
    };
    const h2 = new Hostd(s.config, { docker: new Docker(s.config.DOCKER_URL, s.fd.fetch), probe: async () => true, sleep: async () => undefined, log: () => undefined });
    await expect(h2.create({ idempotencyKey: 'k2', cpu: 1, memoryMb: 1024, port: 7443, env: ENV })).rejects.toMatchObject({ code: 'no_runtime' });
    expect([...s.fd.volumes.keys()]).toEqual([]);
  });

  it('computers sit on a network where they can’t reach each other: made so when missing, a shared one refused', async () => {
    s.fd.networks.clear();
    await create(s);
    expect(s.fd.networks.get('labib-computers-isolated')).toEqual({ 'com.docker.network.bridge.enable_icc': 'false' });
    const shared = setup({ NETWORK: 'labib-computers' });
    shared.fd.networks.set('labib-computers', {});
    await expect(create(shared)).rejects.toMatchObject({ status: 503, code: 'network_shared' });
    expect(shared.fd.containers.size).toBe(0);
  });

  it('a rebuild moves a computer made before onto this isolation', async () => {
    const v = await create(s);
    const c = s.fd.containers.get(`lc-${v.id}`)!;
    // as an older hostd made it: the shared network, Docker's runtime, every default capability
    c.spec.HostConfig.NetworkMode = 'labib-computers';
    delete c.spec.HostConfig.Runtime; delete c.spec.HostConfig.CapDrop; delete c.spec.HostConfig.CapAdd;
    await s.hostd.rebuild(v.id);
    expect(s.fd.containers.get(`lc-${v.id}`)!.spec.HostConfig).toMatchObject({ NetworkMode: 'labib-computers-isolated', Runtime: 'runsc', CapDrop: ['ALL'] });
  });

  // host1 2026-12-05: a hostd redeploy (compose down) removed the network while the owner's computer slept; Docker kept
  // the old network's ID in the stopped container and refused to start it (7 minutes without a wake)
  it('a sleeping computer whose network was removed still wakes: hostd makes the network again and joins it', async () => {
    const v = await create(s);
    await s.hostd.pause(v.id);
    const c = () => s.fd.containers.get(`lc-${v.id}`)!;
    const oldId = c().nets['labib-computers-isolated'];
    s.fd.removeNetwork('labib-computers-isolated');
    // Docker itself can't start it now
    expect((await s.fd.fetch(`http://docker-proxy:2375/containers/lc-${v.id}/start`, { method: 'POST' })).status).toBe(404);
    expect((await s.hostd.knock(v.id, '/secure'))).toBe('waking');
    await s.hostd.wakeUnderWay(v.id);
    expect(c().status).toBe('running');
    expect(s.fd.networks.get('labib-computers-isolated')).toEqual({ 'com.docker.network.bridge.enable_icc': 'false' });
    expect(c().nets['labib-computers-isolated']).toBe(s.fd.networkIds.get('labib-computers-isolated'));
    expect(c().nets['labib-computers-isolated']).not.toBe(oldId);
  });

  it('... and when a network of that name was made again by hand (as on host1), the stale endpoint is dropped first', async () => {
    const v = await create(s);
    await s.hostd.pause(v.id);
    s.fd.removeNetwork('labib-computers-isolated');
    await s.fd.fetch('http://docker-proxy:2375/networks/create', { method: 'POST', body: JSON.stringify({ Name: 'labib-computers-isolated', Options: { 'com.docker.network.bridge.enable_icc': 'false' } }) });
    const before = s.fd.calls.length;
    expect((await s.hostd.start(v.id)).status).toBe('running');
    expect(s.fd.calls.slice(before)).toEqual(expect.arrayContaining(['POST /networks/labib-computers-isolated/disconnect', 'POST /networks/labib-computers-isolated/connect']));
    // a computer whose network is fine is started without touching it
    await s.hostd.pause(v.id);
    const again = s.fd.calls.length;
    await s.hostd.start(v.id);
    expect(s.fd.calls.slice(again).filter((x) => /connect$/.test(x))).toEqual([]);
  });

  it('a hostd that starts after its network was removed (a redeploy) joins every stopped computer to it again', async () => {
    const a = await create(s, 'k-a');
    const b = await create(s, 'k-b');
    await s.hostd.pause(a.id);
    s.fd.removeNetwork('labib-computers-isolated');
    // b kept running (a running container's network can't be removed in Docker; here it is left alone)
    const restarted = new Hostd(s.config, { docker: new Docker(s.config.DOCKER_URL, s.fd.fetch), probe: async () => true, sleep: async () => undefined, log: () => undefined });
    expect(await restarted.reattachAtStart()).toBe(1);
    expect(s.fd.containers.get(`lc-${a.id}`)!.nets['labib-computers-isolated']).toBe(s.fd.networkIds.get('labib-computers-isolated'));
    expect(s.fd.containers.get(`lc-${b.id}`)!.status).toBe('running');
    expect((await s.fd.fetch(`http://docker-proxy:2375/containers/lc-${a.id}/start`, { method: 'POST' })).status).toBe(204);
    expect(await restarted.reattachAtStart()).toBe(0);
  });

  it('hostd\'s compose project never owns the computers\' network, so its `compose down` can\'t remove it', () => {
    const compose = readFileSync(join(__dirname, '..', 'deploy', 'compose.yml'), 'utf8');
    const code = compose.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
    expect(code).not.toMatch(/labib-computers/);
    // only the proxy's own network is declared
    expect(/^networks:\n((?:  .*\n?)*)/m.exec(code)?.[1]?.trim()).toBe('proxy: {}');
  });

  it('CHROMIUM_NO_SANDBOX=1 is the documented fallback: the computer is told so', async () => {
    const r = setup({ CHROMIUM_NO_SANDBOX: '1', HOSTD_RUNTIME: 'runc' });
    const v = await create(r);
    expect(r.fd.containers.get(`lc-${v.id}`)!.spec.Env).toContain('LABIB_CHROMIUM_NO_SANDBOX=1');
  });

  it('a knock needs nginx’s token: anything else is refused and wakes nothing', async () => {
    const v = await create(s);
    await s.hostd.pause(v.id);
    for (const headers of <Record<string, string>[]>[{ 'x-labib-path': '/secure' }, { 'x-labib-path': '/secure', 'x-labib-knock': 'x'.repeat(40) }, { 'x-labib-path': '/secure', authorization: `Bearer ${TOKEN}` }]) {
      const r = await s.app.request(`/knock/${v.id}`, { method: 'POST', headers });
      expect(r.status).toBe(401);
    }
    expect(s.fd.containers.get(`lc-${v.id}`)!.status).toBe('exited');
    const ok = await s.app.request(`/knock/${v.id}`, { method: 'POST', headers: { 'x-labib-path': '/secure', 'x-labib-knock': KNOCK } });
    expect(ok.status).toBe(503);
    expect(await ok.json()).toMatchObject({ error: { code: 'waking' } });
  });

  it('WhatsApp’s and Teams’ webhook deliveries wake a sleeping computer', () => {
    expect(['/hooks/whatsapp/wa-0123abcd', '/hooks/teams/teams-9f8e7d6c'].map(wakesFor)).toEqual([true, true]);
    expect(['/hooks/', '/hooks', '/hooksx/a/b'].map(wakesFor)).toEqual([false, false, false]);
  });
});

describe('labib-hostd backups: what is left out, single flight, unfinished archives', () => {
  let s: S;
  beforeEach(() => { s = setup(); });

  it('leaves the agents\' programs and caches out of a backup and keeps every sign-in and the people\'s data', async () => {
    const v = await create(s);
    let seen = '';
    const prev = s.fd.onJob;
    s.fd.onJob = async (c) => { seen = c.spec.Cmd?.[0] ?? ''; return prev(c); };
    await s.hostd.createBackup(v.id, 'nightly');
    for (const p of ['./home/.local/share/claude', './home/.labib/free-agent', './home/.local/share/opencode/bin', './home/.labib/agents', './home/.labib/agent-tmp',
      './home/.labib/agent-probe', './home/.labib/login-links', './home/.labib/voice-models', './home/.cache', './home/.npm',
      './home/.local/share/pnpm/store', './home/.config/chromium/Default/Cache', './home/.config/chromium/Default/GPUCache',
      './core/.labib/logs', './core/.labib/files/.incoming']) {
      expect(seen, p).toContain(`--exclude=${p} `);
    }
    expect(seen).toContain("--exclude='./home/.config/chromium/Default/Code Cache' ");
    // nothing that is a sign-in or the person's work is excluded, whole or by a parent
    for (const keep of ['./home/.claude', './home/.claude.json', './home/.codex', './home/.config', './home/.config/chromium/Default/Cookies', './home/.labib/profiles', './home/.labib/members',
      './home/.local/share/opencode/auth.json', './home/.local/share/opencode/opencode.db', './workspace', './core', './core/.labib/files/file_1/doc.pdf', './core/.labib-system/devices.json']) {
      expect(BACKUP_EXCLUDES.some((e) => keep === e || keep.startsWith(`${e}/`)), keep).toBe(false);
    }
  });

  /** run the job's script with /data and /backups moved into a temp folder; `tarDir` puts a stand-in tar first on PATH */
  function runScript(root: string, bid: string, tarDir?: string, roomKb?: number): { code: number; out: string[] } {
    const at = shPath(root);
    const sh = backupScript(bid, { roomKb }).replaceAll('/backups/', `${at}/backups/`).replaceAll('cd /data', `cd ${at}/data`).replaceAll('-C /data', `-C ${at}/data`);
    let code = 0;
    try { execFileSync(SH, ['-c', `${tarDir ? `PATH="${shPath(tarDir)}:$PATH"; ` : ''}${sh}`], { stdio: 'pipe' }); } catch (e) { code = (e as { status: number }).status; }
    return { code, out: readdirSync(join(root, 'backups')).sort() };
  }

  it('the archive the script writes holds the sign-ins and not the programs (real tar)', () => {
    const root = mkdtempSync(join(tmpdir(), 'hostd-tar-'));
    const files: Record<string, string> = {
      'home/.local/share/claude/versions/1': 'bin', 'home/.labib/free-agent/9/bin/opencode': 'bin', 'home/.cache/x': 'c', 'home/.npm/y': 'n',
      'home/.local/share/pnpm/store/v3/a': 'p', 'home/.config/chromium/Default/Cache/data_0': 'ch', 'home/.config/chromium/Default/Code Cache/js/a': 'cc',
      'home/.config/chromium/Default/GPUCache/index': 'gc', 'home/.config/chromium/Default/Cookies': 'ck',
      'home/.local/share/opencode/bin/rg': 'b', 'home/.local/share/opencode/auth.json': 'key', 'home/.claude/.credentials.json': 'cred', 'home/.claude.json': 'j',
      'home/.codex/auth.json': 'cx', 'home/.labib/profiles/claude-code/ai/token': 't', 'workspace/bot/file.txt': 'work',
      'core/.labib/chats.json': '[]', 'core/.labib/logs/appubot-2026-01-01.log': 'log', 'core/.labib/files/.incoming/up_1.part': 'part',
      'core/.labib/files/file_1/doc.pdf': 'pdf', 'core/.labib-system/devices.json': '{}',
    };
    for (const [f, c] of Object.entries(files)) { mkdirSync(dirname(join(root, 'data', f)), { recursive: true }); writeFileSync(join(root, 'data', f), c); }
    mkdirSync(join(root, 'backups'));
    expect(runScript(root, 'nightly-20261128T020000000')).toEqual({ code: 0, out: ['nightly-20261128T020000000.tar.gz'] });
    const listed = execFileSync(SH, ['-c', `tar -tzf "${shPath(root)}/backups/nightly-20261128T020000000.tar.gz"`]).toString().split('\n');
    for (const keep of ['home/.local/share/opencode/auth.json', 'home/.claude/.credentials.json', 'home/.claude.json', 'home/.codex/auth.json', 'home/.config/chromium/Default/Cookies', 'home/.labib/profiles/claude-code/ai/token', 'workspace/bot/file.txt', 'core/.labib/chats.json', 'core/.labib/files/file_1/doc.pdf', 'core/.labib-system/devices.json']) {
      expect(listed, keep).toContain(`./${keep}`);
    }
    for (const gone of ['home/.local/share/claude/versions/1', 'home/.labib/free-agent/9/bin/opencode', 'home/.cache/x', 'home/.npm/y', 'home/.local/share/pnpm/store/v3/a', 'home/.config/chromium/Default/Cache/data_0', 'home/.config/chromium/Default/Code Cache/js/a', 'home/.config/chromium/Default/GPUCache/index', 'home/.local/share/opencode/bin/rg', 'core/.labib/logs/appubot-2026-01-01.log', 'core/.labib/files/.incoming/up_1.part']) {
      expect(listed, gone).not.toContain(`./${gone}`);
    }
    rmSync(root, { recursive: true, force: true });
  });

  it('takes a file that changed while it was read (tar exit 1) as a good archive, and removes the .part when tar fails for real', () => {
    const root = mkdtempSync(join(tmpdir(), 'hostd-tar-'));
    mkdirSync(join(root, 'backups'));
    mkdirSync(join(root, 'bin'));
    const stub = (code: number) => { writeFileSync(join(root, 'bin', 'tar'), `#!/bin/sh\nprintf x > "$2"\nexit ${code}\n`, { mode: 0o755 }); };
    stub(1);
    expect(runScript(root, 'nightly-20261128T020000000', join(root, 'bin'))).toEqual({ code: 0, out: ['nightly-20261128T020000000.tar.gz'] });
    rmSync(join(root, 'backups', 'nightly-20261128T020000000.tar.gz'));
    stub(2);
    expect(runScript(root, 'nightly-20261128T020100000', join(root, 'bin'))).toEqual({ code: 2, out: [] });
    rmSync(root, { recursive: true, force: true });
  });

  it('a second backup request while one runs joins it: one job, one archive, the same answer', async () => {
    const v = await create(s);
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const prev = s.fd.onJob;
    s.fd.onJob = async (c) => { await gate; return prev(c); };
    const first = s.hostd.createBackup(v.id, 'nightly');
    await new Promise((r) => setTimeout(r, 20));
    const retry = s.hostd.createBackup(v.id, 'nightly');
    const manual = s.hostd.createBackup(v.id, 'manual');
    s.advance(90_000); // the retry comes a minute later: it must not make a second archive
    release();
    const [a, b, c] = await Promise.all([first, retry, manual]);
    expect(b).toEqual(a);
    expect(c).toEqual(a);
    expect(s.fd.calls.filter((x) => x.startsWith('POST /containers/create'))).toHaveLength(2); // the computer's own and one job
    expect(await s.hostd.listBackups(v.id)).toHaveLength(1);
    // once it is over, the next request is a new backup
    s.advance(1000);
    expect((await s.hostd.createBackup(v.id, 'nightly')).id).not.toBe(a.id);
    expect(await s.hostd.listBackups(v.id)).toHaveLength(2);
  });

  it('a failed backup leaves no .part, and the next one works', async () => {
    const v = await create(s);
    const dir = join(s.config.BACKUP_DIR, v.id);
    const prev = s.fd.onJob;
    s.fd.onJob = async () => { writeFileSync(join(dir, 'nightly-20261127T100000000.tar.gz.part'), 'half'); return 137; };
    await expect(s.hostd.createBackup(v.id, 'nightly')).rejects.toMatchObject({ code: 'job_failed' });
    expect(readdirSync(dir).filter((n) => n.endsWith('.part'))).toEqual([]);
    s.fd.onJob = prev;
    s.advance(1000);
    await s.hostd.createBackup(v.id, 'nightly');
    expect(await s.hostd.listBackups(v.id)).toHaveLength(1);
  });

  it('looks for room before it writes: the files must fit and leave the reserve, the first time as every other', async () => {
    const v = await create(s);
    const dir = join(s.config.BACKUP_DIR, v.id);
    // 10 GB stay free; 4 GB of files count as 4.2: with 14.1 GB free the first backup is refused, with 14.3 it is made
    s.files.kb = 4 * 1024 ** 2;
    s.disk.free = 14.1 * 1024 ** 3;
    await expect(s.hostd.createBackup(v.id, 'nightly')).rejects.toMatchObject({ status: 503, code: 'backup_no_room', message: expect.stringContaining('leave 10240 MB') });
    expect(readdirSync(dir)).toEqual([]);
    s.disk.free = 14.3 * 1024 ** 3;
    const first = await s.hostd.createBackup(v.id, 'nightly');
    expect(readdirSync(dir)).toEqual([`${first.id}.tar.gz`]);
    // later: the computer grew past what its last archive says; the reserve is the host's own setting
    s.advance(60_000);
    s.files.kb = 9 * 1024 ** 2;
    await expect(s.hostd.createBackup(v.id, 'nightly')).rejects.toMatchObject({ code: 'backup_no_room' });
    expect(readdirSync(dir)).toEqual([`${first.id}.tar.gz`]);
    const own = setup({ BACKUP_RESERVE_MB: '1024' });
    own.files.kb = 9 * 1024 ** 2;
    own.disk.free = 14.3 * 1024 ** 3;
    expect(await own.hostd.createBackup((await create(own)).id, 'manual')).toMatchObject({ kind: 'manual' });
  });

  it('without room it writes nothing, deletes no older backup and leaves the computer running, even with all seven there', async () => {
    const v = await create(s);
    const dir = join(s.config.BACKUP_DIR, v.id);
    for (let i = 0; i < 7; i++) { await s.hostd.createBackup(v.id, 'nightly'); s.advance(60_000); }
    const had = readdirSync(dir).sort();
    expect(had).toHaveLength(7);
    const before = s.fd.calls.length;
    s.disk.free = 9 * 1024 ** 3; // under the reserve: no job is even started
    await expect(s.hostd.createBackup(v.id, 'nightly')).rejects.toMatchObject({ code: 'backup_no_room' });
    expect(s.fd.calls.slice(before).filter((c) => c.startsWith('POST'))).toEqual([]);
    s.disk.free = 12 * 1024 ** 3;
    s.files.kb = 8 * 1024 ** 2;
    const r = await s.req('POST', `/v1/computers/${v.id}/backups`, { kind: 'manual' });
    expect(r.status).toBe(503);
    expect(await r.json()).toMatchObject({ error: { code: 'backup_no_room' } });
    expect(readdirSync(dir).sort()).toEqual(had);
    expect((await s.hostd.get(v.id))!.status).toBe('running');
    expect([...s.fd.containers.keys()]).toEqual([`lc-${v.id}`]);
    expect(s.fd.calls.slice(before).some((c) => /\/(stop|start)$/.test(c) && c.includes(`/lc-${v.id}/`))).toBe(false);
  });

  it('a disk or files that can\'t be measured get no backup, and say so under another code', async () => {
    const v = await create(s);
    s.disk.free = new Error('EIO');
    await expect(s.hostd.createBackup(v.id, 'nightly')).rejects.toMatchObject({ status: 503, code: 'disk_unknown', message: expect.stringContaining('EIO') });
    s.disk.free = NaN;
    await expect(s.hostd.createBackup(v.id, 'nightly')).rejects.toMatchObject({ code: 'disk_unknown' });
    s.disk.free = 500 * 1024 ** 3;
    s.files.kb = null;
    await expect(s.hostd.createBackup(v.id, 'nightly')).rejects.toMatchObject({ status: 503, code: 'size_unknown' });
    expect(await s.hostd.listBackups(v.id)).toEqual([]);
    s.files.kb = 10;
    await s.hostd.createBackup(v.id, 'nightly');
  });

  it('requests that join a refused backup get the same refusal from one look, and the next one looks again', async () => {
    const v = await create(s);
    s.files.kb = 8 * 1024 ** 2;
    s.disk.free = 12 * 1024 ** 3;
    const jobs = () => s.fd.calls.filter((x) => x.startsWith('POST /containers/create')).length;
    const before = jobs();
    const all = await Promise.allSettled([s.hostd.createBackup(v.id, 'nightly'), s.hostd.createBackup(v.id, 'nightly'), s.hostd.createBackup(v.id, 'manual')]);
    expect(all.map((x) => (x as PromiseRejectedResult).reason?.code)).toEqual(['backup_no_room', 'backup_no_room', 'backup_no_room']);
    expect(jobs() - before).toBe(1);
    s.disk.free = 500 * 1024 ** 3;
    await s.hostd.createBackup(v.id, 'nightly');
    expect(await s.hostd.listBackups(v.id)).toHaveLength(1);
  });

  it('backups of two computers take turns, so they never count on the same free disk; the one waiting still sleeps and wakes', async () => {
    const a = await create(s, 'k1'), b = await create(s, 'k2');
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const prev = s.fd.onJob;
    let running = 0, most = 0;
    s.fd.onJob = async (c) => { most = Math.max(most, ++running); await gate; running--; return prev(c); };
    const both = [s.hostd.createBackup(a.id, 'nightly'), s.hostd.createBackup(b.id, 'nightly')];
    await new Promise((r) => setTimeout(r, 20));
    expect((await s.hostd.pause(b.id)).status).toBe('paused');
    expect((await s.hostd.start(b.id)).status).toBe('running');
    release();
    await Promise.all(both);
    expect(most).toBe(1);
  });

  it('the script measures what tar would pack, without the programs, and writes nothing when it might not fit (real du and tar)', () => {
    const root = mkdtempSync(join(tmpdir(), 'hostd-du-'));
    for (const [f, n] of [['workspace/a.bin', 300], ['home/.cache/big', 3000], ['home/.config/chromium/Default/Code Cache/js', 3000]] as const) {
      mkdirSync(dirname(join(root, 'data', f)), { recursive: true });
      writeFileSync(join(root, 'data', f), Buffer.alloc(n * 1024, 7));
    }
    mkdirSync(join(root, 'backups'));
    expect(runScript(root, 'nightly-20261128T020000000', undefined, 200)).toEqual({ code: EXIT_NO_ROOM, out: [] });
    expect(runScript(root, 'nightly-20261128T020000000', undefined, 1000)).toEqual({ code: 0, out: ['nightly-20261128T020000000.tar.gz'] });
    mkdirSync(join(root, 'bin'));
    writeFileSync(join(root, 'bin', 'du'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    expect(runScript(root, 'nightly-20261128T020100000', join(root, 'bin'), 1000)).toEqual({ code: EXIT_NOT_MEASURED, out: ['nightly-20261128T020000000.tar.gz'] });
    rmSync(root, { recursive: true, force: true });
  });

  it('at start it removes unfinished archives and leftover job containers, and keeps real backups', async () => {
    const v = await create(s);
    const m = await s.hostd.createBackup(v.id, 'manual');
    const dir = join(s.config.BACKUP_DIR, v.id);
    writeFileSync(join(dir, 'nightly-20261128T091704827.tar.gz.part'), 'half');
    await s.fd.fetch(`http://x/containers/create?name=lc-${v.id}-job-abc`, { method: 'POST', body: JSON.stringify({ Image: 'labib-computer:latest', Labels: { 'labib.job': v.id }, HostConfig: {} }) });
    expect(await s.hostd.cleanupAtStart()).toEqual({ jobs: 1, partials: 1 });
    expect(readdirSync(dir)).toEqual([`${m.id}.tar.gz`]);
    expect([...s.fd.containers.keys()]).toEqual([`lc-${v.id}`]);
    expect(await s.hostd.cleanupAtStart()).toEqual({ jobs: 0, partials: 0 });
  });
});

describe('labib-hostd: memory for a new computer', () => {
  let s: S;
  beforeEach(() => { s = setup({ MAX_COMPUTERS: '5' }); });

  it('is looked at before anything is made, by the rule of a start: what it may use, and what the host keeps', async () => {
    // 4096 MB for the computer and 800 MB for the host
    s.setMem(4895);
    s.fd.removeNetwork('labib-computers-isolated');
    await expect(create(s)).rejects.toMatchObject({ status: 503, code: 'low_memory' });
    expect(s.fd.containers.size + s.fd.volumes.size + s.fd.networks.size).toBe(0);
    expect(s.fd.calls.filter((c) => !c.startsWith('GET '))).toEqual([]);
    const over = await s.req('POST', '/v1/computers', { idempotencyKey: 'k', cpu: 2, memoryMb: 4096, diskGb: 12, port: 7443, env: ENV });
    expect([over.status, (await over.json()).error.code]).toEqual([503, 'low_memory']);
    s.setMem(4896);
    const v = await create(s);
    expect(v.status).toBe('running');
    // and the same number starts it again, or doesn't
    await s.hostd.stop(v.id);
    s.setMem(4895);
    await expect(s.hostd.start(v.id)).rejects.toMatchObject({ code: 'low_memory' });
    s.setMem(4896);
    expect((await s.hostd.start(v.id)).status).toBe('running');
  });

  it('a retry of one already made is answered with it, however little is free', async () => {
    const v = await create(s);
    s.setMem(900);
    expect((await create(s)).id).toBe(v.id);
  });

  it('one that comes by a move isn’t started, so it is made with little free; its start looks', async () => {
    s.setMem(1000);
    const id = 'cabcdefabcde';
    const v = await s.hostd.create({ idempotencyKey: 'move', cpu: 2, memoryMb: 4096, diskGb: 12, port: 7443, env: ENV, id, start: false });
    expect(v).toMatchObject({ id, status: 'creating' });
    await expect(s.hostd.start(id)).rejects.toMatchObject({ code: 'low_memory' });
    expect(s.fd.containers.has(`lc-${id}`)).toBe(true);
  });

  it('isn’t looked at with the watchdog off, and a size above the host’s caps is still refused for good', async () => {
    const off = setup({ MIN_AVAILABLE_MB: '0' });
    off.setMem(100);
    expect((await create(off)).status).toBe('running');
    s.setMem(100);
    await expect(create(s, 'big', { memoryMb: 65_536 })).rejects.toMatchObject({ status: 409, code: 'too_big' });
  });
});

describe('labib-hostd: does the host wait for a restart', () => {
  it('is in /v1/info: yes, no, or not known', async () => {
    const s = setup();
    for (const v of [null, true, false]) { s.setReboot(v); expect((await (await s.req('GET', '/v1/info')).json()).rebootRequired).toBe(v); }
  });

  it('is read from the note the host’s own service writes every minute; none, an old one or a strange one is not known', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hostd-host-'));
    const file = join(dir, 'reboot-required');
    expect(await hostReboot(dir)).toBeNull();
    writeFileSync(file, 'yes\n');
    expect(await hostReboot(dir)).toBe(true);
    writeFileSync(file, 'no\n');
    expect(await hostReboot(dir)).toBe(false);
    writeFileSync(file, 'maybe\n');
    expect(await hostReboot(dir)).toBeNull();
    writeFileSync(file, 'yes\n');
    const old = Date.now() / 1000 - 2 * 3600;
    utimesSync(file, old, old);
    expect(await hostReboot(dir)).toBeNull();
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('labib-hostd: a computer that ran out of memory', () => {
  let s: S;
  beforeEach(() => { s = setup({ MAX_COMPUTERS: '5' }); });
  const told = async () => (await (await s.req('GET', '/v1/info')).json()).memoryRestarts as { id: string; at: number }[];

  it('is named in /v1/info with its time, once Docker started it again (the order seen with gVisor: oom, die, start)', async () => {
    const a = await create(s, 'a'), b = await create(s, 'b');
    const at = s.now();
    s.fd.tell(`lc-${a.id}`, 'oom', at);
    s.fd.tell(`lc-${a.id}`, 'die', at + 250);
    s.advance(1000);
    await s.hostd.memoryTick();
    expect(await told()).toEqual([]);
    // the start comes after the look: the next one puts them together
    s.fd.tell(`lc-${a.id}`, 'start', at + 1500);
    s.advance(15_000);
    await s.hostd.memoryTick();
    await s.hostd.memoryTick();
    expect(await told()).toEqual([{ id: a.id, at: at + 250 }]);
    expect(s.logs.filter((l) => /ran out of memory/.test(l))).toHaveLength(1);
    // a day later it isn't news any more, and one that is deleted goes at once
    s.fd.tell(`lc-${b.id}`, 'oom', s.now()); s.fd.tell(`lc-${b.id}`, 'die', s.now()); s.fd.tell(`lc-${b.id}`, 'start', s.now());
    s.advance(1000);
    await s.hostd.memoryTick();
    expect((await told()).map((x) => x.id)).toEqual([a.id, b.id]);
    await s.hostd.delete(b.id);
    expect((await told()).map((x) => x.id)).toEqual([a.id]);
    s.advance(24 * 3600_000);
    expect(await told()).toEqual([]);
  });

  it('a hostd that was away meanwhile still finds it', async () => {
    const a = await create(s, 'a');
    for (const e of ['oom', 'die', 'start']) s.fd.tell(`lc-${a.id}`, e, s.now());
    s.advance(5 * 60_000);
    await s.hostd.memoryTick();
    expect((await told()).map((x) => x.id)).toEqual([a.id]);
  });

  it('nothing else is taken for it: a crash, a kill, a stop, a program killed under runc, a wake long after', async () => {
    const a = await create(s, 'a');
    const say = (what: string, after = 200) => { s.advance(after); s.fd.tell(`lc-${a.id}`, what, s.now()); };
    // a crash or docker kill: 137 as well, but no oom
    say('die'); say('start');
    // under runc one program is killed and the computer goes on; much later it is stopped and started
    say('oom'); say('die', 60_000); say('start');
    // it ran out, and somebody stopped it before Docker started it again; a wake later isn't a restart
    say('oom'); say('die'); say('start', 5 * 60_000);
    s.advance(1000);
    await s.hostd.memoryTick();
    expect(await told()).toEqual([]);
  });

  it('a proxy that hides the events breaks nothing and is said once', async () => {
    s.fd.events = 403;
    await create(s, 'a');
    for (let i = 0; i < 3; i++) await s.hostd.memoryTick();
    expect(await told()).toEqual([]);
    expect(s.logs.filter((l) => /events can't be read/.test(l))).toHaveLength(1);
  });
});

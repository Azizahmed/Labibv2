import { mkdtempSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { Docker } from '../src/docker';
import { Hostd, HostdError } from '../src/hostd';
import { createApp } from '../src/http';
import { FakeDocker } from './fakeDocker';

const TOKEN = 'h'.repeat(40);
const ENV = { LABIB_CLOUD_CONTROL_TOKEN: 'ctl_0123456789abcdef', LABIB_CLOUD_BACKEND_URL: 'https://run.labib.bot', LABIB_CLOUD_BACKEND_TOKEN: 'bk_x.y' };

function setup(over: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'hostd-'));
  mkdirSync(join(dir, 'nginx'));
  const config = loadConfig({
    HOSTD_TOKEN: TOKEN, DOCKER_URL: 'http://docker-proxy:2375', MAP_FILE: join(dir, 'nginx', 'computers.map'), BACKUP_DIR: join(dir, 'backups'),
    MAX_COMPUTERS: '2', MAX_CPUS: '1', MAX_MEMORY_MB: '2500', READY_TIMEOUT_SECONDS: '5', PUBLIC_TIMEOUT_SECONDS: '0', ...over,
  });
  const fd = new FakeDocker();
  // a job's tar writes its archive where the script says
  fd.onJob = async (c) => {
    const script = c.spec.Cmd?.[0] ?? '';
    const bind = c.spec.HostConfig.Mounts!.find((m) => m.Type === 'bind')!.Source;
    const m = /tar -czf \/backups\/(\S+)\.part/.exec(script);
    if (m) writeFileSync(join(bind, m[1]!), 'x'.repeat(100));
    return 0;
  };
  let mem = 4000;
  let t = Date.UTC(2026, 10, 27, 10, 0, 0);
  const probes: string[] = [];
  const healthy = new Set<string>();
  const hostd = new Hostd(config, {
    docker: new Docker(config.DOCKER_URL, fd.fetch),
    probe: async (url) => { probes.push(url); const name = /http:\/\/(lc-[a-z0-9]+):/.exec(url)?.[1]; return !name || fd.containers.get(name)?.status === 'running' || healthy.has(url); },
    sleep: async () => { t += 1000; },
    now: () => t,
    memAvailableMb: async () => mem,
    log: () => undefined,
  });
  const app = createApp(hostd, config, { now: () => t });
  return {
    dir, config, fd, hostd, app, probes,
    setMem: (v: number) => { mem = v; }, advance: (ms: number) => { t += ms; },
    req: (method: string, path: string, body?: unknown, token = TOKEN) => app.request(path, {
      method, headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}), 'x-real-ip': '10.0.0.1' }, ...(body ? { body: JSON.stringify(body) } : {}),
    }),
  };
}
type S = ReturnType<typeof setup>;
const create = (s: S, key = 'create-cmp_1', o: Partial<{ cpu: number; memoryMb: number }> = {}) =>
  s.hostd.create({ idempotencyKey: key, cpu: o.cpu ?? 2, memoryMb: o.memoryMb ?? 4096, port: 7443, env: ENV });

describe('labib-hostd', () => {
  let s: S;
  beforeEach(() => { s = setup(); });

  it('creates a computer within the host limits, on 127.0.0.1 only, with its volume and address', async () => {
    const v = await create(s);
    expect(v.id).toMatch(/^c[a-z0-9]{11}$/);
    expect(v).toMatchObject({ status: 'running', publicUrl: `https://${v.id}.c.labib.bot`, cpu: 1, memoryMb: 2500 });
    const c = s.fd.containers.get(`lc-${v.id}`)!;
    expect(c.spec.Image).toBe('labib-computer:latest');
    expect(c.spec.HostConfig.PortBindings).toEqual({ '7443/tcp': [{ HostIp: '127.0.0.1', HostPort: '32100' }] });
    expect(c.spec.HostConfig.Mounts).toEqual([{ Type: 'volume', Source: `labib-c-${v.id}`, Target: '/home/labib' }]);
    expect(c.spec.HostConfig).toMatchObject({ NanoCpus: 1e9, Memory: 2500 * 1048576, MemorySwap: 2500 * 1048576, PidsLimit: 2048, NetworkMode: 'labib-computers', SecurityOpt: ['no-new-privileges:true'] });
    expect(c.spec.Env).toEqual(expect.arrayContaining(['LABIB_CLOUD_PORT=7443', `LABIB_CLOUD_PUBLIC_URL=https://${v.id}.c.labib.bot`, 'LABIB_CLOUD_CONTROL_TOKEN=ctl_0123456789abcdef']));
    expect(s.fd.volumes.has(`labib-c-${v.id}`)).toBe(true);
    expect(readFileSync(s.config.MAP_FILE, 'utf8')).toContain(`${v.id} 127.0.0.1:32100;`);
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
    s.setMem(3000); // 3000 - 2500 < 800
    await expect(s.hostd.start(v.id)).rejects.toMatchObject({ code: 'low_memory' });
    s.setMem(4000);
    expect((await s.hostd.start(v.id)).status).toBe('running');
    expect(s.probes.at(-1)).toBe(`http://lc-${v.id}:7443/api/health`);
  });

  it('resizes within the limits and rebuilds from the image keeping volume, port and settings', async () => {
    const v = await create(s);
    expect(await s.hostd.resize(v.id, 0.5, 1024)).toMatchObject({ cpu: 0.5, memoryMb: 1024 });
    expect(await s.hostd.resize(v.id, 8, 64_000)).toMatchObject({ cpu: 1, memoryMb: 2500 });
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
    expect(await r.json()).toMatchObject({ computers: 0, maxComputers: 2, imagePresent: true, memAvailableMb: 4000 });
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

describe('config', () => {
  it('refuses a short token and accepts the defaults', () => {
    expect(() => loadConfig({ HOSTD_TOKEN: 'short' })).toThrow(/HOSTD_TOKEN/);
    expect(loadConfig({ HOSTD_TOKEN: TOKEN })).toMatchObject({ PORT: 8787, IMAGE: 'labib-computer:latest', MAX_COMPUTERS: 1, MIN_AVAILABLE_MB: 800, COMPUTER_DOMAIN: 'c.labib.bot' });
  });
});

import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HostProvider, parseComputeHosts, type ComputeHost } from '../src/adapters/compute/host';
import { loadConfig } from '../src/config';
import { isNoRoom, isRefusal } from '../src/errors';
// the real labib-hostd (its HTTP app and service) over an in-memory Docker: the fake host
import { loadConfig as hostdConfig } from '../../hostd/src/config';
import { Docker } from '../../hostd/src/docker';
import { Hostd } from '../../hostd/src/hostd';
import { createApp } from '../../hostd/src/http';
import { FakeDocker } from '../../hostd/test/fakeDocker';

const TOKEN = 't'.repeat(40);

function host(name: string, max = 1, mem = 16_000, env: Record<string, string> = {}, room = 500 * 1024 ** 3) {
  const dir = mkdtempSync(join(tmpdir(), `host-${name}-`));
  mkdirSync(join(dir, 'nginx'));
  const c = hostdConfig({ HOSTD_TOKEN: TOKEN, KNOCK_TOKEN: 'k'.repeat(40), MAP_FILE: join(dir, 'nginx', 'computers.map'), BACKUP_DIR: join(dir, 'b'), MAX_COMPUTERS: String(max), PUBLIC_TIMEOUT_SECONDS: '0', READY_TIMEOUT_SECONDS: '5', ...env });
  const docker = new FakeDocker();
  docker.onJob = async (j) => {
    const m = /tar -czf \/backups\/(\S+)\.part/.exec(j.spec.Cmd?.[0] ?? '');
    if (m) writeFileSync(join(j.spec.HostConfig.Mounts!.find((x) => x.Type === 'bind')!.Source, m[1]!), 'x');
    return 0;
  };
  const hostd = new Hostd(c, { docker: new Docker(c.DOCKER_URL, docker.fetch), probe: async () => true, sleep: async () => undefined, memAvailableMb: async () => mem, room: async () => room, log: () => undefined });
  const app = createApp(hostd, c);
  return { name, docker, hostd, app, url: `https://${name}.labib.bot` };
}
type H = ReturnType<typeof host>;

/** a fetch that routes https://<name>.labib.bot/... to that host's app */
function router(hosts: H[], down = new Set<string>()): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(input));
    const h = hosts.find((x) => new URL(x.url).host === u.host);
    if (!h || down.has(h.name)) throw new TypeError('fetch failed');
    return h.app.request(u.pathname + u.search, init);
  }) as typeof fetch;
}
const list = (hosts: H[]): ComputeHost[] => hosts.map((h) => ({ name: h.name, url: h.url, token: TOKEN }));
const spec = (key = 'create-cmp_1') => ({
  name: 'labib-cmp_1', image: 'ghcr.io/ignored', shape: { cpu: 2, memory: 4, disk: 12 }, port: 7443, idempotencyKey: key,
  env: { LABIB_CLOUD_CONTROL_TOKEN: 'ctl_0123456789abcdef0123', LABIB_CLOUD_BACKEND_URL: 'https://run.labib.bot', LABIB_CLOUD_BACKEND_TOKEN: 'bk_cmp_1.x', LABIB_CLOUD_PORT: '7443' },
});

describe('COMPUTE_HOSTS', () => {
  it('parses the host list and refuses bad ones', () => {
    expect(parseComputeHosts(undefined)).toEqual([]);
    expect(parseComputeHosts(`[{"name":"host1","url":"https://host1.labib.bot/","token":"${TOKEN}"}]`)).toEqual([{ name: 'host1', url: 'https://host1.labib.bot', token: TOKEN }]);
    expect(() => parseComputeHosts('nope')).toThrow(/JSON/);
    expect(() => parseComputeHosts(`[{"name":"Host 1","url":"https://x","token":"${TOKEN}"}]`)).toThrow(/name/);
    expect(() => parseComputeHosts('[{"name":"h","url":"https://x","token":"short"}]')).toThrow(/token/);
  });
  it('is required by COMPUTE_PROVIDER=host', () => {
    expect(() => loadConfig({ MEMORY_DB: '1', COMPUTE_PROVIDER: 'host' })).toThrow(/COMPUTE_HOSTS is required/);
    const c = loadConfig({ MEMORY_DB: '1', COMPUTE_PROVIDER: 'host', COMPUTE_HOSTS: `[{"name":"host1","url":"https://host1.labib.bot","token":"${TOKEN}"}]` });
    expect(c.computeHosts).toHaveLength(1);
  });
});

describe('HostProvider over labib-hostd', () => {
  it('creates on the host with room, remembers the host in the id, and runs the whole life', async () => {
    const a = host('host1', 1), b = host('host2', 2);
    const p = new HostProvider(list([a, b]), { fetch: router([a, b]) });
    const box = await p.create(spec());
    expect(box.id).toMatch(/^host2:c[a-z0-9]{11}$/);
    expect(box.status).toBe('running');
    expect(box.publicUrl).toBe(`https://${box.id.split(':')[1]}.c.labib.bot`);
    // the plan's own size (Starter: 2 vCPU / 4 GB / 12 GB), as AppuBot's computers had, and the backend is told it
    expect(box.size).toEqual({ cpu: 2, memory: 4, disk: 12 });
    const ctr = [...b.docker.containers.values()][0]!;
    expect(ctr.spec.HostConfig).toMatchObject({ NanoCpus: 2e9, Memory: 4096 * 1048576 });
    expect(b.docker.volumeOpts.get(`labib-c-${box.id.split(':')[1]}`)).toEqual({ size: '12G' });
    expect(ctr.spec.Image).toBe('labib-computer:latest');

    // a retry with the same key (a lost answer) finds the same computer, even though host1 now has more room
    expect((await p.create(spec())).id).toBe(box.id);
    expect(b.docker.containers.size).toBe(1);

    expect((await p.get(box.id))!.status).toBe('running');
    expect((await p.pause(box.id)).status).toBe('paused');
    expect((await p.get(box.id))!.status).toBe('stopped');
    expect((await p.start(box.id)).status).toBe('running');
    // an upgrade to Pro: CPU and memory now; the disk can't grow through Docker, so the answer says the 12 GB it has
    expect(await p.resize(box.id, { cpu: 4, memory: 8, disk: 20 })).toMatchObject({ size: { cpu: 4, memory: 8, disk: 12 } });
    expect([...b.docker.containers.values()][0]!.spec.HostConfig).toMatchObject({ NanoCpus: 4e9, Memory: 8192 * 1048576 });
    const bk = await p.createBackup(box.id, 'manual');
    expect(bk).toMatchObject({ kind: 'manual' });
    expect((await p.rebuild(box.id)).status).toBe('running');
    await p.delete(box.id);
    expect(await p.get(box.id)).toBeNull();
    await p.delete(box.id); // twice: fine
  });

  it('a backup its server has no room for is told apart from a failure: not refused for good, and nothing was made', async () => {
    const a = host('host1', 1, 16_000, {}, 5 * 1024 ** 3);
    const p = new HostProvider(list([a]), { fetch: router([a]) });
    const box = await p.create(spec());
    const e = await p.createBackup(box.id, 'nightly').catch((x: unknown) => x);
    expect(isNoRoom(e)).toBe(true);
    expect(isRefusal(e)).toBe(false);
    expect(String(e)).toMatch(/host1: The disk has 5120 MB free, and a backup must leave 10240 MB/);
    expect(await p.listBackups(box.id)).toEqual([]);
    // anything else that goes wrong, as an older hostd says it, stays an ordinary failure
    const old = new HostProvider(list([a]), { fetch: (async () => Response.json({ error: { code: 'job_failed', message: 'The backup job exited with code 2.' } }, { status: 500 })) as typeof fetch });
    const f = await old.createBackup(box.id, 'nightly').catch((x: unknown) => x);
    expect(isNoRoom(f)).toBe(false);
    expect(String(f)).toMatch(/500 job_failed/);
  });

  it('skips a host that is down, full or without the image; says why when none has room', async () => {
    const a = host('host1', 1), b = host('host2', 1);
    b.docker.images.clear();
    const down = new Set(['host1']);
    const p = new HostProvider(list([a, b]), { fetch: router([a, b], down) });
    await expect(p.create(spec())).rejects.toThrow(/host1: unreachable; host2: 0\/1, no image/);
    down.clear();
    const box = await p.create(spec());
    expect(box.id.startsWith('host1:')).toBe(true);
    await expect(p.create(spec('other'))).rejects.toThrow(/no compute host has room/);
  });

  it('places a plan only on a host that takes its size: a small ARM64 host beside a large x86_64 one', async () => {
    const small = host('oci1', 9, 11_000, { MAX_CPUS: '2', MAX_MEMORY_MB: '4096', MAX_DISK_GB: '12', COMPUTER_DOMAIN: 'oci1.c.labib.bot' });
    const large = host('ovh1', 2, 60_000, { COMPUTER_DOMAIN: 'ovh1.c.labib.bot' });
    const down = new Set<string>();
    const p = new HostProvider(list([small, large]), { fetch: router([small, large], down) });
    const max = (key: string) => ({ ...spec(key), shape: { cpu: 4, memory: 16, disk: 40 } });
    // Starter: the host with the most free places; its address is under that host's own name
    const starter = await p.create(spec('starter'));
    expect(starter.publicUrl).toMatch(/^https:\/\/c[a-z0-9]{11}\.oci1\.c\.labib\.bot$/);
    // Max: the large host, though the small one has more places
    expect((await p.create(max('max'))).id).toMatch(/^ovh1:/);
    // the large host unreachable: tried again later, not refused for good
    down.add('ovh1');
    const later = await p.create(max('max-2')).catch((e: unknown) => e);
    expect(String(later)).toMatch(/oci1: 1\/9, too small for this plan; ovh1: unreachable/);
    expect((later as { refused?: boolean }).refused).toBeUndefined();
    // no host is large enough, and all of them say so: refused, so the worker stops asking
    const only = new HostProvider(list([small]), { fetch: router([small]) });
    const never = await only.create(max('max-3')).catch((e: unknown) => e);
    expect(String(never)).toMatch(/no compute host takes a computer of 4 CPU, 16 GB/);
    expect((never as { refused?: boolean }).refused).toBe(true);
  });

  it('refuses ids of hosts it does not know, and passes the host\'s errors on', async () => {
    const a = host('host1');
    const p = new HostProvider(list([a]), { fetch: router([a]) });
    await expect(p.start('host9:cabcdefabcdef')).rejects.toThrow(/does not know/);
    await expect(p.start('host1:cabcdefabcdef')).rejects.toThrow(/404 not_found/);
    const wrong = new HostProvider([{ name: 'host1', url: a.url, token: 'x'.repeat(40) }], { fetch: router([a]) });
    await expect(wrong.get('host1:cabcdefabcdef')).rejects.toThrow(/401 unauthorized/);
  });
});

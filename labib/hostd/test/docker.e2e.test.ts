/**
 * labib-hostd against the real Docker on this machine, through a real docker-socket-proxy. Opt-in, slow:
 *   LABIB_HOSTD_DOCKER=1 pnpm --filter @labib/hostd test
 * It builds a tiny stand-in for the computer image (answers /api/health on LABIB_CLOUD_PORT) and removes everything it made.
 * Needs the docker CLI and a daemon that can bind-mount folders under $HOME. LABIB_HOSTD_NNP=0 where the Docker refuses
 * no-new-privileges (a confined snap Docker).
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { Docker } from '../src/docker';
import { Hostd } from '../src/hostd';

const ON = process.env.LABIB_HOSTD_DOCKER === '1';
const IMAGE = 'labib-hostd-e2e-computer:test';
const NET = 'labib-hostd-e2e';
const PROXY = 'labib-hostd-e2e-proxy';
const PROXY_PORT = 23_751;
const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();

describe.skipIf(!ON)('labib-hostd on real Docker', () => {
  let dir = '';
  let hostd: Hostd;
  let portOf: (id: string) => number;

  beforeAll(async () => {
    dir = mkdtempSync(join(homedir(), '.labib-hostd-e2e-'));
    mkdirSync(join(dir, 'nginx'));
    // the stand-in computer: node answering /api/health; has tar and sh for the backup jobs
    const ctx = join(dir, 'img');
    mkdirSync(ctx);
    writeFileSync(join(ctx, 's.js'), "const kept = [];\nrequire('http').createServer((q, s) => { if (q.url === '/eat') setInterval(() => kept.push(Buffer.alloc(16e6, 1)), 5); s.end(q.url === '/api/health' ? '{\"ok\":true}' : 'labib'); }).listen(+process.env.LABIB_CLOUD_PORT);\n");
    writeFileSync(join(ctx, 'Dockerfile'), 'FROM node:22-bookworm-slim\nRUN mkdir -p /data/workspace && echo hello > /data/workspace/note.txt\nCOPY s.js /srv/s.js\nCMD ["node", "/srv/s.js"]\n');
    docker('build', '-q', '-t', IMAGE, ctx);
    // computers can't reach each other on it (hostd refuses a network where they can)
    try { docker('network', 'create', '-o', 'com.docker.network.bridge.enable_icc=false', NET); } catch { /* exists */ }
    docker('run', '-d', '--rm', '--name', PROXY, '-p', `127.0.0.1:${PROXY_PORT}:2375`, '-v', '/var/run/docker.sock:/var/run/docker.sock:ro',
      '-e', 'CONTAINERS=1', '-e', 'IMAGES=1', '-e', 'VOLUMES=1', '-e', 'NETWORKS=1', '-e', 'INFO=1', '-e', 'EVENTS=1', '-e', 'POST=1', 'tecnativa/docker-socket-proxy:3.4');
    for (let i = 0; i < 50; i++) { try { await fetch(`http://127.0.0.1:${PROXY_PORT}/_ping`); break; } catch { await new Promise((r) => setTimeout(r, 200)); } }
    const c = loadConfig({
      // gVisor where this machine has it (LABIB_HOSTD_RUNTIME=runsc), Docker's own runtime otherwise
      HOSTD_TOKEN: 'e'.repeat(40), KNOCK_TOKEN: 'k'.repeat(40), HOSTD_RUNTIME: process.env.LABIB_HOSTD_RUNTIME ?? 'runc', DOCKER_URL: `http://127.0.0.1:${PROXY_PORT}`, IMAGE, NETWORK: NET, MAP_FILE: join(dir, 'nginx', 'computers.map'),
      BACKUP_DIR: join(dir, 'backups'), BACKUP_RESERVE_MB: '0', DISK_LIMIT: process.env.LABIB_HOSTD_DISK === 'quota' ? 'quota' : 'none', MAX_COMPUTERS: '1', MAX_MEMORY_MB: '256', PUBLIC_TIMEOUT_SECONDS: '0', READY_TIMEOUT_SECONDS: '60', PORT_FIRST: '32190', PORT_LAST: '32199', NO_NEW_PRIVILEGES: process.env.LABIB_HOSTD_NNP ?? '1',
    });
    const d = new Docker(c.DOCKER_URL);
    portOf = (id) => Number(readFileSync(c.MAP_FILE, 'utf8').split('\n').find((l) => l.startsWith(id))?.split(':')[1]?.replace(';', '') ?? 0);
    // hostd asks a computer on its 127.0.0.1 port, as it does on a host: its own probe works from this test process
    hostd = new Hostd(c, { docker: d, log: () => undefined });
  }, 300_000);

  afterAll(() => {
    if (!ON) return;
    for (const n of docker('ps', '-aq', '--filter', 'label=labib.computer').split('\n').filter(Boolean)) {
      if (docker('inspect', '-f', '{{index .Config.Labels "labib.computer"}}', n).length === 12) try { docker('rm', '-f', n); } catch { /* gone */ }
    }
    try { docker('rm', '-f', PROXY); } catch { /* gone */ }
    try { docker('network', 'rm', NET); } catch { /* in use */ }
    try { docker('image', 'rm', IMAGE); } catch { /* in use */ }
    rmSync(dir, { recursive: true, force: true });
  });

  it('creates, answers on 127.0.0.1 only, sleeps, wakes, backs up, restores, rebuilds and deletes', async () => {
    const v = await hostd.create({ idempotencyKey: `e2e-${Date.now()}`, cpu: 0.5, memoryMb: 256, port: 7443, env: { LABIB_CLOUD_CONTROL_TOKEN: 'e2e-control-token-0123' } });
    expect(v.status).toBe('running');
    const port = portOf(v.id);
    expect(port).toBeGreaterThanOrEqual(32190);
    expect(await (await fetch(`http://127.0.0.1:${port}/api/health`)).text()).toBe('{"ok":true}');
    expect(docker('port', `lc-${v.id}`)).toMatch(/^7443\/tcp -> 127\.0\.0\.1:/);
    expect(docker('inspect', '-f', '{{.HostConfig.Memory}} {{.HostConfig.NanoCpus}} {{.HostConfig.PidsLimit}}', `lc-${v.id}`)).toBe(`${256 * 1048576} 500000000 2048`);
    // isolation: every capability dropped but the start's, on a network where computers can't reach each other
    expect(docker('inspect', '-f', '{{json .HostConfig.CapDrop}} {{.HostConfig.Runtime}}', `lc-${v.id}`)).toBe(`["ALL"] ${process.env.LABIB_HOSTD_RUNTIME ?? 'runc'}`);
    expect(docker('network', 'inspect', '-f', '{{index .Options "com.docker.network.bridge.enable_icc"}}', NET)).toBe('false');

    expect((await hostd.pause(v.id)).status).toBe('paused');
    expect((await hostd.start(v.id)).status).toBe('running');

    // host1 2026-12-05: the network removed while the computer slept (a redeploy's compose down). Docker keeps its old
    // ID in the stopped container and can't start it, even after a network of that name is made again
    await hostd.pause(v.id);
    docker('network', 'rm', NET);
    expect(() => docker('start', `lc-${v.id}`)).toThrow();
    docker('network', 'create', '-o', 'com.docker.network.bridge.enable_icc=false', NET);
    expect(() => docker('start', `lc-${v.id}`)).toThrow();
    // a hostd that starts now joins it again; so does a start (a knock's wake) when the network is gone altogether
    const restarted = new Hostd(hostd['c'], { docker: new Docker(hostd['c'].DOCKER_URL), log: () => undefined });
    expect(await restarted.reattachAtStart()).toBe(1);
    expect((await hostd.start(v.id)).status).toBe('running');
    await hostd.pause(v.id);
    docker('network', 'rm', NET);
    expect((await hostd.start(v.id)).status).toBe('running');
    expect(docker('network', 'inspect', '-f', '{{index .Options "com.docker.network.bridge.enable_icc"}}', NET)).toBe('false');
    expect(await (await fetch(`http://127.0.0.1:${port}/api/health`)).text()).toBe('{"ok":true}');

    const b = await hostd.createBackup(v.id, 'manual');
    expect(b.sizeBytes).toBeGreaterThan(0);
    docker('exec', `lc-${v.id}`, 'sh', '-c', 'echo changed > /data/workspace/note.txt');
    await hostd.restoreBackup(v.id, b.id);
    expect(docker('exec', `lc-${v.id}`, 'cat', '/data/workspace/note.txt')).toBe('hello');

    const before = docker('inspect', '-f', '{{.Id}}', `lc-${v.id}`);
    await hostd.rebuild(v.id);
    expect(docker('inspect', '-f', '{{.Id}}', `lc-${v.id}`)).not.toBe(before);
    expect(docker('exec', `lc-${v.id}`, 'cat', '/data/workspace/note.txt')).toBe('hello');

    // killed, it restarts and nothing is said of its memory; out of memory, it restarts and is named
    const restarts = () => Number(docker('inspect', '-f', '{{.RestartCount}}', `lc-${v.id}`));
    const soon = async (ok: () => Promise<boolean> | boolean) => { for (let i = 0; i < 60; i++) { if (await ok()) return true; await new Promise((r) => setTimeout(r, 500)); } return false; };
    const named = async () => { await hostd.memoryTick(); return (await hostd.info()).memoryRestarts.map((r) => r.id); };
    docker('exec', `lc-${v.id}`, 'sh', '-c', 'kill -TERM 1 || true');
    expect(await soon(() => restarts() === 1)).toBe(true);
    expect(await named()).toEqual([]);
    expect(await soon(() => fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.ok, () => false))).toBe(true);
    await fetch(`http://127.0.0.1:${port}/eat`).catch(() => undefined);
    expect(await soon(async () => (await named()).includes(v.id))).toBe(true);
    expect(restarts()).toBeGreaterThanOrEqual(2);

    await hostd.delete(v.id);
    expect(await hostd.get(v.id)).toBeNull();
    expect(docker('volume', 'ls', '-q', '--filter', `name=labib-c-${v.id}`)).toBe('');
  }, 300_000);
});

import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HostProvider } from '../src/adapters/compute/host';
import type { Repo } from '../src/db/repo';
import { memoryRepo } from '../src/db/repo';
import { MINUTE } from '../src/util';
// the real labib-hostd over an in-memory Docker, and a small store that checks every signature
import { loadConfig as hostdConfig } from '../../hostd/src/config';
import { Docker } from '../../hostd/src/docker';
import { Hostd } from '../../hostd/src/hostd';
import { createApp } from '../../hostd/src/http';
import { FakeDocker } from '../../hostd/test/fakeDocker';
import { ACCESS, fakeS3, SECRET as STORE_SECRET, type FakeS3 } from '../../hostd/test/fakeS3';
import { harness, OtherMailer, SECRET, subscribe, type Harness } from './helpers';

export const MIB = 1 << 20;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** one server: what is on each computer's disk is a buffer, which a backup packs and a fill unpacks */
function server(name: string, now: () => number, logs: string[], fetch: typeof globalThis.fetch) {
  const dir = mkdtempSync(join(tmpdir(), `offsite-${name}-`));
  mkdirSync(join(dir, 'nginx'));
  const token = name.repeat(40).slice(0, 40);
  const config = hostdConfig({
    HOSTD_TOKEN: token, KNOCK_TOKEN: 'k'.repeat(40), MAP_FILE: join(dir, 'nginx', 'computers.map'), BACKUP_DIR: join(dir, 'b'), COMPUTER_DOMAIN: `${name}.c.labib.test`, RATE_LIMIT_PER_MIN: '100000',
    MAX_COMPUTERS: '10', PUBLIC_TIMEOUT_SECONDS: '0', READY_TIMEOUT_SECONDS: '5', KNOCK_HOLD_SECONDS: '0', OFFSITE_MB_PER_S: '0',
  });
  const docker = new FakeDocker();
  const disk = new Map<string, Buffer>();
  docker.onJob = async (j) => {
    const script = j.spec.Cmd![0]!;
    const mounts = j.spec.HostConfig.Mounts!;
    const id = mounts.find((m) => m.Type === 'volume')!.Source.replace('labib-c-', '');
    const at = mounts.find((m) => m.Type === 'bind')!.Source;
    const made = / -c?z?c?f \/backups\/(\S+)\.part/.exec(script);
    if (made) writeFileSync(join(at, made[1]!), disk.get(id) ?? Buffer.from('empty'));
    const filled = /tar -xzf \/backups\/(\S+) -C \/data/.exec(script);
    if (filled) disk.set(id, readFileSync(join(at, filled[1]!)));
    return 0;
  };
  const make = () => new Hostd(config, { docker: new Docker(config.DOCKER_URL, docker.fetch), probe: async () => true, sleep: async () => undefined, now, memAvailableMb: async () => 60_000, room: async () => 500 * 1024 ** 3, fetch, log: (l) => logs.push(`${name}: ${l}`), store: { stallMs: 3000, retryMs: 2 } });
  let app = createApp(make(), config);
  return {
    name, dir, docker, disk, token, url: `https://${name}.labib.test`, down: false, app: () => app,
    restart: async () => { const h = make(); app = createApp(h, config); await h.cleanupAtStart(); },
  };
}
export type Server = ReturnType<typeof server>;

export class OffsiteWorld {
  h!: Harness;
  s3!: FakeS3;
  servers = new Map<string, Server>();
  hostLogs: string[] = [];
  /** requests to the servers, as `METHOD path` */
  asked: string[] = [];
  mailer = new OtherMailer();
  repo!: Repo;
  private env!: Record<string, string>;
  private skew = 0;

  static async make(o: { store?: boolean; repo?: Repo; env?: Record<string, string>; servers?: string[] } = {}): Promise<OffsiteWorld> {
    const w = new OffsiteWorld();
    w.repo = o.repo ?? memoryRepo();
    const now = () => w.h?.now() ?? Date.now();
    w.s3 = await fakeS3({ now });
    for (const name of o.servers ?? ['one', 'two']) w.servers.set(name, server(name, now, w.hostLogs, w.fetch));
    w.env = {
      PANEL_OPERATORS: 'boss@labib.bot', ALERT_EMAILS: 'ops@labib.test',
      ...(o.store === false ? {} : { OFFSITE_S3_ENDPOINT: w.s3.url, OFFSITE_S3_REGION: 'riyadh-1', OFFSITE_S3_BUCKET: w.s3.bucket, OFFSITE_S3_ACCESS_KEY: ACCESS, OFFSITE_S3_SECRET_KEY: STORE_SECRET }), ...o.env,
    };
    await w.boot();
    return w;
  }
  private fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(input));
    const s = [...this.servers.values()].find((x) => new URL(x.url).host === u.host || u.host.endsWith(`.${x.name}.c.labib.test`));
    if (!s || s.down) throw new TypeError('fetch failed');
    if (new URL(s.url).host !== u.host) return new Response('{}'); // a computer's own address
    this.asked.push(`${init?.method ?? 'GET'} ${s.name} ${u.pathname}`);
    return s.app().request(u.pathname + u.search, init);
  }) as typeof fetch;
  /** this server's process starts (again), over the same database; `env`: with other settings */
  async boot(env: Record<string, string> = {}): Promise<void> {
    this.skew = this.h ? this.h.now() - Date.now() : 0;
    this.env = { ...this.env, ...env };
    const compute = new HostProvider([...this.servers.values()].map((s) => ({ name: s.name, url: s.url, token: s.token })), { fetch: this.fetch });
    this.h = await harness(this.env, this.repo, { compute, keptMailer: this.mailer, hostFetch: this.fetch } as never);
    this.h.advance(this.skew);
    this.h.services.offsite.leastPart = MIB;
    for (const s of this.servers.values()) {
      if (!(await this.repo.computeHosts.get(s.name))) {
        const { sealSecret } = await import('../src/panel/totp');
        await this.repo.computeHosts.insert({ id: s.name, url: s.url, token: sealSecret(SECRET, s.token), state: 'active', region: 'riyadh-1', provider: 'vps', computerDomain: `${s.name}.c.labib.test`, createdAt: this.h.now(), createdBy: 'test' });
      }
    }
  }
  close(): Promise<void> { return this.s3.close(); }

  /** somebody buys a plan: a computer on server `one`, with files of its own */
  async person(email: string, size = 2_600_000): Promise<{ id: string; token: string; data: Buffer }> {
    this.h.advance(5 * MINUTE);
    const { token } = await subscribe(this.h, email);
    const a = (await this.repo.accounts.one({ email }))!;
    const c = (await this.repo.computers.one({ ownerId: a.id }))!;
    if (!c.providerId) throw new Error(`no computer: ${c.state} ${this.h.logs.slice(-3).join(' | ')}`);
    const data = randomBytes(size);
    this.on(c.providerId).disk.set(c.providerId.split(':')[1]!, data);
    return { id: c.id, token, data };
  }
  on(providerId: string): Server { return this.servers.get(providerId.split(':')[0]!)!; }
  computer = async (id: string) => (await this.repo.computers.get(id))!;
  row = async (id: string) => this.repo.offsiteCopies.get(id);
  /** what is on this computer's disk where it lives now */
  async files(id: string): Promise<Buffer> { const c = await this.computer(id); return this.on(c.providerId!).disk.get(c.providerId!.split(':')[1]!)!; }
  /** new work on it */
  async write(id: string, size = 2_600_000): Promise<Buffer> { const c = await this.computer(id); const b = randomBytes(size); this.on(c.providerId!).disk.set(c.providerId!.split(':')[1]!, b); return b; }

  /** the computers that run call this server, with the token they were made with; what each is told */
  async beat(): Promise<Map<string, string>> {
    const said = new Map<string, string>();
    for (const s of this.servers.values()) {
      if (s.down) continue;
      for (const c of s.docker.containers.values()) {
        const token = (c.spec.Env ?? []).find((e) => e.startsWith('LABIB_CLOUD_BACKEND_TOKEN='))?.split('=')[1];
        if (!token || c.status !== 'running') continue;
        const r = await this.h.call('POST', '/v1/computer/heartbeat', { token, body: { busy: false, nextWakeAt: null, clients: 0, takeover: false, liveSessions: 0, noticeSeq: 0, revision: 3, version: '1.0.0', state: 'ok' } });
        said.set(`${s.name}:${c.name.replace('lc-', '')}`, r.json?.state ?? String(r.status));
      }
    }
    return said;
  }
  /** one round of everything that runs by itself */
  async round(stepMs = 20_000): Promise<void> {
    await this.beat();
    await this.h.worker.schedule();
    await this.h.worker.runDue();
    await this.h.worker.watch.tick(); await this.h.worker.watch.backups(); await this.h.worker.watch.offsite();
    await this.h.ctx.alerts.settled();
    this.h.advance(stepMs);
    await wait(4); // the servers' own work is real
  }
  async until(ok: () => Promise<unknown> | unknown, what: string, max = 200, stepMs = 20_000): Promise<void> {
    for (let i = 0; i < max; i++) { if (await ok()) return; await this.round(stepMs); }
    if (await ok()) return;
    throw new Error(`timed out: ${what}\n${this.h.logs.slice(-8).join('\n')}\n${this.hostLogs.slice(-5).join('\n')}\n${JSON.stringify(await this.repo.offsiteCopies.find({}))}`);
  }
  /** time passes, in steps of half an hour with some short ones after each */
  async pass(ms: number): Promise<void> {
    const end = this.h.now() + ms;
    while (this.h.now() < end) { await this.round(30 * MINUTE); for (let i = 0; i < 3; i++) await this.round(); }
  }
  /** the next night's copy of this computer is off its server, whole */
  async night(id: string): Promise<void> {
    const before = (await this.row(id))?.copy?.backupAt ?? 0;
    await this.until(async () => ((await this.row(id))?.copy?.backupAt ?? 0) > before && !(await this.row(id))!.next, `a new copy of ${id} off its server`, 400, 10 * MINUTE);
  }
  open = async (id: string): Promise<boolean> => (await this.repo.alerts.find({ closedAt: null })).some((a) => a.id === id && a.items.some((i) => i.told));
  /** everything that was ever logged or queued, here and on the servers: no key, credential or signed address */
  async leaks(): Promise<string[]> {
    const said = JSON.stringify([this.h.logs, this.hostLogs, await this.repo.jobs.find({}), await this.repo.alerts.find({}), await this.repo.moves.find({}), this.mailer.sent]);
    return [STORE_SECRET, ACCESS, 'X-Amz', 'Signature='].filter((x) => said.includes(x));
  }
}

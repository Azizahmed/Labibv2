import { E } from '../../errors';
import { randomBytes } from 'node:crypto';
import type { CloudBackup, CloudShape } from '@appubot/protocol';
import type { ControlDevicesSnapshot } from '@appubot/protocol';
import type { ComputerControl, ComputerMover, ComputerProvider, ControlTarget, HostRoom, HostWork, MoveArchive, Sandbox, SandboxSpec, SandboxStatus } from './types';

/** Machines in memory: the dev server's default and the tests'. Every call is recorded in `calls`. */
export class FakeComputerProvider implements ComputerProvider {
  readonly name = 'fake';
  readonly calls: string[] = [];
  readonly boxes = new Map<string, { status: SandboxStatus; spec: SandboxSpec; shape: CloudShape; backups: CloudBackup[]; /** what is on its disk */ data?: string }>();
  /** the next call to any method fails (a CranL outage) */
  failNext: string | null = null;
  /** its server has no room for a copy (labib-hostd's `backup_no_room`) */
  noRoom = false;
  credits: { balanceUsd: number | null; hoursLeft: number | null } | null = { balanceUsd: 40, hoursLeft: 900 };
  private n = 0;
  /** the clock a backup is stamped with (the harness sets the server's, so a test that moves time moves it too) */
  now: () => number = Date.now;

  private enter(call: string): void {
    this.calls.push(call);
    if (this.failNext) { const m = this.failNext; this.failNext = null; throw E.providerError(m); }
  }
  private box(id: string) {
    const b = this.boxes.get(id);
    if (!b) throw E.providerError(`no such sandbox ${id}`);
    return b;
  }
  /** two or more servers of ours, by name, to try moves with (`FakeHosts`): then computers are made on the first */
  hosts: FakeHosts | null = null;
  get mover(): ComputerMover | undefined { return this.hosts?.mover; }
  private view(id: string): Sandbox { const [host, own] = id.split(':'); if (own) return { id, status: this.box(id).status, publicUrl: `https://${own}.${host}.fake.test` }; return { id, status: this.box(id).status, publicUrl: `https://${this.box(id).spec.port}-${id}.sandbox.fake.test` }; }

  async create(spec: SandboxSpec): Promise<Sandbox> {
    this.enter('create');
    // the same key returns the same machine
    for (const [id, b] of this.boxes) if (b.spec.idempotencyKey === spec.idempotencyKey) return this.view(id);
    const id = `${this.hosts ? `${spec.host ?? this.hosts.first}:` : ''}sbx_${++this.n}_${randomBytes(3).toString('hex')}`;
    this.boxes.set(id, { status: 'running', spec, shape: { ...spec.shape }, backups: [] });
    return this.view(id);
  }
  async get(id: string): Promise<Sandbox | null> { this.enter('get'); return this.boxes.has(id) ? this.view(id) : null; }
  async start(id: string): Promise<Sandbox> { this.enter('start'); this.hosts?.starting(id); this.box(id).status = 'running'; return this.view(id); }
  async pause(id: string): Promise<Sandbox> { this.enter('pause'); this.box(id).status = 'paused'; return this.view(id); }
  async stop(id: string): Promise<Sandbox> { this.enter('stop'); this.hosts?.reach(id); this.box(id).status = 'stopped'; return this.view(id); }
  async delete(id: string): Promise<void> { this.enter('delete'); this.hosts?.reach(id); this.boxes.delete(id); }
  async resize(id: string, shape: CloudShape): Promise<Sandbox | void> { this.enter('resize'); const b = this.box(id); b.shape = { cpu: shape.cpu, memory: shape.memory, disk: Math.max(shape.disk, b.shape.disk) }; }
  async listBackups(id: string): Promise<CloudBackup[]> { this.enter('listBackups'); return [...this.box(id).backups].sort((a, b) => b.createdAt - a.createdAt); }
  async createBackup(id: string, kind: 'nightly' | 'manual'): Promise<CloudBackup> {
    this.enter('createBackup');
    if (this.noRoom) throw E.noRoomForCopy('host1: The disk has 5120 MB free, and a backup must leave 10240 MB.');
    const b: CloudBackup = { id: `bk_${++this.n}`, kind, createdAt: this.now() + this.n, sizeBytes: 1_000_000 };
    this.box(id).backups.push(b);
    return b;
  }
  async deleteBackup(id: string, backupId: string): Promise<void> { this.enter('deleteBackup'); const b = this.box(id); b.backups = b.backups.filter((x) => x.id !== backupId); }
  async restoreBackup(id: string, backupId: string): Promise<void> { this.enter('restoreBackup'); if (!this.box(id).backups.some((x) => x.id === backupId)) throw E.providerError('no such backup'); }
  async rebuild(id: string): Promise<Sandbox> { this.enter('rebuild'); this.box(id).status = 'running'; return this.view(id); }
  async credit() { return this.credits; }
}

/**
 * Servers of ours in memory, for moves: what each says of itself, the archives sent between them, and the marks left behind.
 * A computer's id there is `<server>:<id>`, the same id on every server it lives on, as with labib-hostd.
 */
export class FakeHosts {
  readonly rooms = new Map<string, HostRoom>();
  /** servers that don't answer */
  readonly down = new Set<string>();
  /** where a computer moved to, by the one left behind */
  readonly marks = new Map<string, string>();
  readonly works = new Map<string, HostWork>();
  /** how the next piece of work of a kind ends, once each */
  readonly failing: Partial<Record<'export' | 'import' | 'fill', { code: string; message: string }[]>> = {};
  /** public addresses that don't answer (DNS, a certificate) */
  readonly silent = new Set<string>();
  /** a computer was started while its other copy ran: never */
  readonly twice: string[] = [];
  constructor(private p: FakeComputerProvider, names: string[], over: Partial<HostRoom> = {}) {
    for (const name of names) this.rooms.set(name, { name, state: 'active', transfers: true, offsite: false, arch: 'arm64', computers: 0, maxComputers: 10, imagePresent: true, maxCpus: 8, maxMemoryMb: 32_768, maxDiskGb: 200, memAvailableMb: 60_000, minAvailableMb: 1024, diskFreeMb: 500_000, ...over });
    p.hosts = this;
  }
  get first(): string { return [...this.rooms.keys()][0]!; }
  private hostOf(id: string): string { return id.split(':')[0]!; }
  reach(id: string): void { if (this.down.has(this.hostOf(id))) throw E.providerError(`host ${this.hostOf(id)} is unreachable`); }
  starting(id: string): void {
    this.reach(id);
    if (this.marks.has(id)) throw E.providerError('409 moved: This computer moved to another host');
    for (const [other, b] of this.p.boxes) if (other !== id && other.split(':')[1] === id.split(':')[1] && b.status === 'running') this.twice.push(`${id} while ${other}`);
  }
  private finish(id: string, what: 'export' | 'import' | 'fill', key: string, done: () => HostWork): void {
    const w = this.works.get(`${id} ${what} ${key}`);
    if (w && w.state !== 'failed') return;
    const error = this.failing[what]?.shift();
    this.works.set(`${id} ${what} ${key}`, error ? { state: 'failed', error } : done());
  }
  readonly mover: ComputerMover = {
    hosts: async () => { this.enter('hosts'); return [...this.rooms.values()].map((r) => ({ name: r.name, room: this.down.has(r.name) ? null : { ...r, computers: [...this.p.boxes.keys()].filter((id) => this.hostOf(id) === r.name).length } })); },
    hostOf: (id) => (id.includes(':') ? this.hostOf(id) : ''),
    idOn: (host, id) => `${host}:${id.split(':')[1]}`,
    reserve: async (spec) => {
      this.enter('reserve');
      const id = this.mover.idOn(spec.host!, spec.from);
      this.reach(id);
      const there = this.p.boxes.get(id);
      if (there && there.spec.idempotencyKey !== spec.idempotencyKey) throw E.providerError('409 exists: This host already has a computer with that id.');
      if (!there) this.p.boxes.set(id, { status: 'stopped', spec, shape: { ...spec.shape }, backups: [] });
      return (await this.p.get(id))!;
    },
    answers: async (url) => { this.enter('answers'); return !this.silent.has(new URL(url).hostname); },
    work: async (id, what, key) => { this.enter(`work ${what}`); this.reach(id); return this.works.get(`${id} ${what} ${key}`) ?? null; },
    export: async (id, key) => {
      this.enter('export'); this.reach(id);
      if (this.p.boxes.get(id)?.status === 'running') throw new Error('exported while it runs');
      this.finish(id, 'export', key, () => ({ state: 'done', archive: { backupId: `bk_move_${key}`, sizeBytes: 1000, sha256: 'a'.repeat(64), contentBytes: 3000 } }));
    },
    send: async (from, to, key, a: MoveArchive) => {
      this.enter('send'); this.reach(from); this.reach(to);
      this.finish(to, 'import', key, () => ({ state: 'done', archive: a }));
    },
    fill: async (id, key) => {
      this.enter('fill'); this.reach(id);
      const from = [...this.p.boxes].find(([other]) => other !== id && other.split(':')[1] === id.split(':')[1]);
      this.finish(id, 'fill', key, () => { this.p.boxes.get(id)!.data = from?.[1].data; return { state: 'done' }; });
    },
    moved: async (id, to) => {
      this.enter('moved'); this.reach(id);
      if (to === null) { this.marks.delete(id); return; }
      if (this.p.boxes.get(id)?.status === 'running') throw E.providerError('409 running: stop it first');
      this.marks.set(id, to);
    },
    deleteKept: async (id) => {
      this.enter('deleteKept'); this.reach(id);
      if (!this.p.boxes.has(id)) return;
      if (!this.marks.has(id)) throw E.providerError('409 not_moved: it lives here');
      this.p.boxes.delete(id);
    },
    // copies off the server are tried with the real labib-hostd (test/offsite.test.ts)
    offsiteSend: async () => { throw E.providerError('no store here'); }, offsiteCheck: async () => { throw E.providerError('no store here'); }, offsiteFetch: async () => { throw E.providerError('no store here'); },
  };
  /** called as each call begins (tests cut the line or kill the process here) */
  onCall: ((call: string) => void) | null = null;
  private enter(call: string): void { this.p.calls.push(call); this.onCall?.(call); }
}

/** The computers' control API, answered in memory: pairings are made up, every call recorded. */
export class FakeControl implements ComputerControl {
  readonly calls: { call: string; computerId: string; arg?: unknown }[] = [];
  failNext: string | null = null;
  private n = 0;
  private rec(call: string, c: ControlTarget, arg?: unknown): void {
    this.calls.push({ call, computerId: c.computerId, arg });
    if (this.failNext) { const m = this.failNext; this.failNext = null; throw E.providerError(m); }
  }
  async bootstrap(c: ControlTarget, req: Parameters<ComputerControl['bootstrap']>[1]) {
    this.rec('bootstrap', c, req);
    return { key: Buffer.alloc(32, 7).toString('base64url'), version: '1.0.0', revision: 3, publicUrl: req.publicUrl };
  }
  async pairing(c: ControlTarget, req: Parameters<ComputerControl['pairing']>[1]) {
    this.rec('pairing', c, req);
    this.n += 1;
    return { code: String(100000 + this.n), key: Buffer.alloc(32, 7).toString('base64url'), hosts: [new URL(c.publicUrl).hostname], port: 443, hostName: 'Labib Cloud', expiresAt: Date.now() + 300_000 };
  }
  async prepare(c: ControlTarget, req: Parameters<ComputerControl['prepare']>[1]) { this.rec('prepare', c, req); return { drained: true, busyThreads: 0 }; }
  async state(c: ControlTarget, req: Parameters<ComputerControl['state']>[1]) { this.rec('state', c, req); }
  async locale(c: ControlTarget, req: Parameters<ComputerControl['locale']>[1]) { this.rec('locale', c, req); }
  async revokeMember(c: ControlTarget, memberId: string) { this.rec('revokeMember', c, memberId); }
  async suspendMember(c: ControlTarget, memberId: string, suspended: boolean) { this.rec('suspendMember', c, { memberId, suspended }); }
  async memberRole(c: ControlTarget, memberId: string, role: 'owner' | 'full') { this.rec('memberRole', c, { memberId, role }); }
  /** the devices a person removed (`revokeDevice` with `person`) */
  removedByPerson: string[] = [];
  async revokeDevice(c: ControlTarget, deviceId: string, person?: boolean) { this.rec('revokeDevice', c, deviceId); if (person) this.removedByPerson.push(deviceId); }
  /** what `saveDevices` answers (tests set it) */
  devices: ControlDevicesSnapshot = { devices: [{ id: 'dev_phone', role: 'owner', tokenHash: 'h' }], revoked: [], at: 0 };
  async saveDevices(c: ControlTarget) { this.rec('saveDevices', c); return this.devices; }
  async restoreDevices(c: ControlTarget, snapshot: ControlDevicesSnapshot) { this.rec('restoreDevices', c, snapshot); return { added: snapshot.devices.length, removed: 0 }; }
  async desktop(c: ControlTarget, ttlSeconds: number) {
    this.rec('desktop', c, ttlSeconds);
    return { websocketUrl: `wss://${new URL(c.publicUrl).host}/websockify?token=fake` };
  }
}

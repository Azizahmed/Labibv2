import { E } from '../../errors';
import { randomBytes } from 'node:crypto';
import type { CloudBackup, CloudShape } from '@appubot/protocol';
import type { ControlDevicesSnapshot } from '@appubot/protocol';
import type { ComputerControl, ComputerProvider, ControlTarget, Sandbox, SandboxSpec, SandboxStatus } from './types';

/** Machines in memory: the dev server's default and the tests'. Every call is recorded in `calls`. */
export class FakeComputerProvider implements ComputerProvider {
  readonly name = 'fake';
  readonly calls: string[] = [];
  readonly boxes = new Map<string, { status: SandboxStatus; spec: SandboxSpec; shape: CloudShape; backups: CloudBackup[] }>();
  /** the next call to any method fails (a CranL outage) */
  failNext: string | null = null;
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
  private view(id: string): Sandbox { return { id, status: this.box(id).status, publicUrl: `https://${this.box(id).spec.port}-${id}.sandbox.fake.test` }; }

  async create(spec: SandboxSpec): Promise<Sandbox> {
    this.enter('create');
    // the same key returns the same machine
    for (const [id, b] of this.boxes) if (b.spec.idempotencyKey === spec.idempotencyKey) return this.view(id);
    const id = `sbx_${++this.n}_${randomBytes(3).toString('hex')}`;
    this.boxes.set(id, { status: 'running', spec, shape: { ...spec.shape }, backups: [] });
    return this.view(id);
  }
  async get(id: string): Promise<Sandbox | null> { this.enter('get'); return this.boxes.has(id) ? this.view(id) : null; }
  async start(id: string): Promise<Sandbox> { this.enter('start'); this.box(id).status = 'running'; return this.view(id); }
  async pause(id: string): Promise<Sandbox> { this.enter('pause'); this.box(id).status = 'paused'; return this.view(id); }
  async stop(id: string): Promise<Sandbox> { this.enter('stop'); this.box(id).status = 'stopped'; return this.view(id); }
  async delete(id: string): Promise<void> { this.enter('delete'); this.boxes.delete(id); }
  async resize(id: string, shape: CloudShape): Promise<Sandbox | void> { this.enter('resize'); const b = this.box(id); b.shape = { cpu: shape.cpu, memory: shape.memory, disk: Math.max(shape.disk, b.shape.disk) }; }
  async listBackups(id: string): Promise<CloudBackup[]> { this.enter('listBackups'); return [...this.box(id).backups].sort((a, b) => b.createdAt - a.createdAt); }
  async createBackup(id: string, kind: 'nightly' | 'manual'): Promise<CloudBackup> {
    this.enter('createBackup');
    const b: CloudBackup = { id: `bk_${++this.n}`, kind, createdAt: this.now() + this.n, sizeBytes: 1_000_000 };
    this.box(id).backups.push(b);
    return b;
  }
  async deleteBackup(id: string, backupId: string): Promise<void> { this.enter('deleteBackup'); const b = this.box(id); b.backups = b.backups.filter((x) => x.id !== backupId); }
  async restoreBackup(id: string, backupId: string): Promise<void> { this.enter('restoreBackup'); if (!this.box(id).backups.some((x) => x.id === backupId)) throw E.providerError('no such backup'); }
  async rebuild(id: string): Promise<Sandbox> { this.enter('rebuild'); this.box(id).status = 'running'; return this.view(id); }
  async credit() { return this.credits; }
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

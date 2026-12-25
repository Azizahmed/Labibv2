import type { z } from 'zod';
import {
  type CloudBackup, type CloudShape, type ControlBootstrapResponse, type ControlDevicesSnapshot, type ControlLocaleRequest,
  type ControlBootstrapRequestSchema, type ControlPairingResponseSchema, type ControlPrepareRequestSchema, type ControlPrepareResponseSchema, type ControlStateRequestSchema,
} from '@appubot/protocol';
type ControlBootstrapRequest = z.infer<typeof ControlBootstrapRequestSchema>;
type ControlPairingResponse = z.infer<typeof ControlPairingResponseSchema>;
type ControlPrepareRequest = z.infer<typeof ControlPrepareRequestSchema>;
type ControlPrepareResponse = z.infer<typeof ControlPrepareResponseSchema>;
type ControlStateRequest = z.infer<typeof ControlStateRequestSchema>;

/** the lifecycle of one machine, in the words this server uses (the provider's own are mapped onto them) */
export type SandboxStatus = 'creating' | 'running' | 'sleeping' | 'paused' | 'stopped' | 'failed' | 'deleted' | 'unknown';

export interface SandboxSpec {
  /** at most 60 characters */
  name: string;
  /** the Labib computer's public Docker image */
  image: string;
  shape: CloudShape;
  /** what the computer is told at boot (its control token, this backend's address and its token) */
  env: Record<string, string>;
  /** the port its gateway listens on: published publicly (the traffic on it is end-to-end encrypted) */
  port: number;
  labels?: Record<string, string>;
  /** the host it must be on, by name (`host.ts`); absent: the one with the most room */
  host?: string;
  /** the same key returns the same machine when a retry follows a lost answer */
  idempotencyKey: string;
}
export interface Sandbox {
  id: string; status: SandboxStatus; publicUrl: string | null;
  /** what the machine really has (memory in GB; disk in GB, null: no disk limit), when the provider says */
  size?: { cpu: number; memory: number; disk?: number | null };
}

/**
 * The machines behind the computers. `cranl.ts` is the real one; `fake.ts` runs in memory. Every call may throw
 * `ApiError('provider_error')`; the worker retries.
 */
export interface ComputerProvider {
  readonly name: string;
  /** create the machine, wait until it runs, and publish its port */
  create(spec: SandboxSpec): Promise<Sandbox>;
  get(id: string): Promise<Sandbox | null>;
  /** wake or start it and wait until it runs; `copy`: only to be copied from, so no agent will run on it */
  start(id: string, o?: { copy?: boolean }): Promise<Sandbox>;
  /** pause it (its memory is kept): the idle sleep */
  pause(id: string): Promise<Sandbox>;
  /** stop it (its disk is kept, compute billing stops): payment on hold, plan ended */
  stop(id: string): Promise<Sandbox>;
  /** delete it and its disk: not recoverable */
  delete(id: string): Promise<void>;
  /** more CPU or memory, more disk (disk never shrinks); the machine restarts */
  /** the machine after the change, when the provider says (its real size may differ from the one asked: the disk) */
  resize(id: string, shape: CloudShape): Promise<Sandbox | void>;
  /** saved copies of its files, newest first */
  listBackups(id: string): Promise<CloudBackup[]>;
  createBackup(id: string, kind: 'nightly' | 'manual'): Promise<CloudBackup>;
  deleteBackup(id: string, backupId: string): Promise<void>;
  restoreBackup(id: string, backupId: string): Promise<void>;
  /** recreate the machine from its image (the latest) keeping its disk's files where the provider can */
  rebuild(id: string): Promise<Sandbox>;
  /** moving a computer to another host (`services/moves.ts`); a provider that can't has none */
  readonly mover?: ComputerMover;
  /** the account's credit, to warn before it runs out (null when the provider can't say) */
  credit?(): Promise<{ balanceUsd: number | null; hoursLeft: number | null } | null>;
}

/** what a host says of itself, for a move */
export interface HostRoom {
  name: string; state: 'active' | 'draining'; /** its hostd can send and take computers */ transfers: boolean; /** and copy a backup to a store off the server and back */ offsite: boolean; arch: string | null;
  computers: number; maxComputers: number; imagePresent: boolean; maxCpus: number | null; maxMemoryMb: number | null; maxDiskGb: number | null;
  memAvailableMb: number | null; /** the free memory under which it starts nothing more */ minAvailableMb: number; diskFreeMb: number | null;
}
/** an archive made for a move, as the sending host measured it */
export interface MoveArchive { backupId: string; sizeBytes: number; sha256: string; contentBytes: number | null }
/** a copy in a store off the servers (services/offsite.ts): the computer's key and the signed addresses are for this one piece of work, never kept by the host */
export interface OffsiteJob { key: string; /** this server's id of the computer, bound into the copy */ about: string; secret: string; limitMs: number }
export interface OffsiteRead extends OffsiteJob { url: string; storedBytes: number; sizeBytes: number; sha256: string }
export interface OffsiteSent { etags: string[]; storedBytes: number; sizeBytes: number; sha256: string }
/** a long piece of work on a host, asked for once and then asked about (labib/hostd `Ops`) */
export type WorkKind = 'export' | 'import' | 'fill' | 'send' | 'check';
export interface HostWork { state: 'running' | 'done' | 'failed'; archive?: MoveArchive; /** a copy sent to the store (`send`) */ sent?: OffsiteSent; error?: { code: string; message: string } }

/**
 * The steps of a move that only hosts of ours can do. The bytes go from host to host (labib/hostd/src/transfer.ts); this
 * server only hands over a grant for one download. `key`: the same key never does the work twice.
 */
export interface ComputerMover {
  /** the hosts in use, each asked now; null: it doesn't answer */
  hosts(): Promise<{ name: string; room: HostRoom | null }[]>;
  hostOf(providerId: string): string;
  /** the id a computer will have on `host`: it keeps its own */
  idOn(host: string, providerId: string): string;
  /** make the computer on `spec.host`, empty and not started, under the id it has now */
  reserve(spec: SandboxSpec & { from: string; aliases: string[] }): Promise<Sandbox>;
  /** its public address answers, whatever it says: DNS, the certificate and nginx are ready */
  answers(publicUrl: string): Promise<boolean>;
  /** how work asked for before is going; null: that host knows nothing of it (never asked, or it restarted) */
  work(providerId: string, what: WorkKind, key: string): Promise<HostWork | null>;
  export(providerId: string, key: string): Promise<void>;
  /** the target fetches the archive from the source, with a grant good for one download */
  send(from: string, to: string, key: string, a: MoveArchive): Promise<void>;
  /** put it in the new computer and compare every file; `arch`: the processor it comes from */
  fill(providerId: string, key: string, backupId: string, arch: string): Promise<void>;
  /** it lives at `to` now: this host never starts its copy, and sends visitors on. Null: it lives here (again) */
  moved(providerId: string, to: string | null): Promise<void>;
  /** delete the copy kept after a move; refused where the computer lives */
  deleteKept(providerId: string): Promise<void>;
  /** encrypt a backup and send it to the store in parts (asked about as `send`) */
  offsiteSend(providerId: string, j: OffsiteJob & { backupId: string; partBytes: number; urls: string[] }): Promise<void>;
  /** read a copy back from the store and compare it with what was sent (`check`) */
  offsiteCheck(providerId: string, j: OffsiteRead): Promise<void>;
  /** bring a copy back into the backups of the computer made for it (`import`), for `fill` */
  offsiteFetch(providerId: string, j: OffsiteRead & { backupId: string }): Promise<void>;
}

/**
 * The control API every Labib computer serves to this backend (protocol `cloud.ts`, section 5.7: `/control/...`,
 * authorised by the control token the computer was created with).
 */
export interface ComputerControl {
  bootstrap(c: ControlTarget, req: ControlBootstrapRequest): Promise<ControlBootstrapResponse>;
  /** a pairing code for a device (the answer of `POST /v1/computer/pair` is built from it) */
  pairing(c: ControlTarget, req: { role: 'owner' | 'full'; device: { name: string; platform: string }; ttlSec?: number; member?: { id: string; email: string } }): Promise<ControlPairingResponse>;
  prepare(c: ControlTarget, req: ControlPrepareRequest): Promise<ControlPrepareResponse>;
  state(c: ControlTarget, req: ControlStateRequest): Promise<void>;
  locale(c: ControlTarget, req: ControlLocaleRequest): Promise<void>;
  revokeMember(c: ControlTarget, memberId: string): Promise<void>;
  /** the members panel: a suspended member's devices go and no pairing is made for them; `false` lets them back */
  suspendMember(c: ControlTarget, memberId: string, suspended: boolean): Promise<void>;
  memberRole(c: ControlTarget, memberId: string, role: 'owner' | 'full'): Promise<void>;
  /** remove one paired device (assumed route, see `control.ts`) */
  /** `person`: the person removed it (else: room made for another device) */
  revokeDevice(c: ControlTarget, deviceId: string, person?: boolean): Promise<void>;
  /** the devices paired on the computer, as it keeps them (token hashes, never tokens): read before a repair puts files back */
  saveDevices(c: ControlTarget): Promise<ControlDevicesSnapshot>;
  /** ... and merged back after it, so phones paired since the copy stay paired */
  restoreDevices(c: ControlTarget, snapshot: ControlDevicesSnapshot): Promise<{ added: number; removed: number }>;
  /** a signed link to the computer's VNC socket, valid for `ttlSeconds` (assumed route, see `control.ts`) */
  desktop(c: ControlTarget, ttlSeconds: number): Promise<{ websocketUrl: string; pageUrl?: string }>;
}
export interface ControlTarget { computerId: string; publicUrl: string; controlToken: string }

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
  /** the account's credit, to warn before it runs out (null when the provider can't say) */
  credit?(): Promise<{ balanceUsd: number | null; hoursLeft: number | null } | null>;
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

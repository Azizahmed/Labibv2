/**
 * The labib-vmd protocol as TypeScript (labib/vmd/README.md is the reference): JSON-RPC 2.0 over stdio,
 * newline-delimited. Field names are the wire's own (snake_case), so a message needs no translation.
 */

export const PROTOCOL_VERSION = '1';

/** What the computer is doing (`status.status`). */
export type VmStatusName = 'not_set_up' | 'not_available' | 'setting_up' | 'off' | 'starting' | 'running' | 'asleep' | 'failed';
export type SetupStep = 'download' | 'disk' | 'first_boot' | 'desktop';
/** Why the computer cannot run here (`status.unavailable`). */
export type UnavailableKind =
  | 'no_kvm' | 'kvm_denied' | 'missing_tool' | 'not_this_platform'
  // macOS (Virtualization.framework through labib-vz), docs/PLAN.md 8.1
  | 'macos_too_old' | 'virtualization_unsupported' | 'not_entitled'
  // Windows (Hyper-V through HCS), 8.2; windows_home is 8.3: the app offers the cloud computer
  | 'windows_home' | 'hyperv_off' | 'hyperv_denied';

export interface VmSettings {
  on: boolean;
  cpus: number;
  memory_mib: number;
  disk_gib: number;
  /** minutes without use before the machine pauses; null is never */
  sleep_after_min: number | null;
}

export interface VmSetupPlan { image: string; image_bytes: number; packages: string[]; hosts: string[] }

export interface VmStatus {
  status: VmStatusName;
  set_up: boolean;
  hypervisor: string;
  settings: VmSettings;
  plan: VmSetupPlan;
  screens: string[];
  /** not_available: the reason in English */
  reason?: string;
  unavailable?: UnavailableKind;
  /** not_available: nothing the person can do here makes it run, so offer the cloud computer instead */
  cloud_instead?: boolean;
  /** setting_up */
  step?: SetupStep;
  done?: number;
  total?: number;
  /** failed */
  message?: string;
}

/** A status as `status.changed` carries it: the tagged state only. */
export interface VmStatusChange { status: VmStatusName; reason?: string; step?: SetupStep; done?: number; total?: number; message?: string }

export interface Hello {
  name: string;
  version: string;
  protocol_version: string;
  hypervisor: string;
  fake: boolean;
  methods: string[];
}

export type Driver = 'agent' | 'person';
export type FrameFormat = 'jpeg' | 'png';

export interface ScreenInfo { screen: string; display: number; width: number; height: number; driver: Driver }

export interface ShotOptions { max_width?: number; quality?: number; format?: FrameFormat }
export interface Frame {
  screen: string;
  seq: number;
  /** the picture's size */
  width: number;
  height: number;
  /** the screen's own size (the coordinates input takes) */
  screen_width: number;
  screen_height: number;
  format: FrameFormat;
  mime: string;
  /** base64 */
  data: string;
}
export type ShotResult = Frame | { unchanged: true; seq: number };
export const isUnchanged = (r: ShotResult): r is { unchanged: true; seq: number } => 'unchanged' in r && r.unchanged === true;

export interface FramesOptions extends ShotOptions { fps?: number }

export type Button = 'left' | 'middle' | 'right';
/** One input; `who` says whose hand it is (an agent's by default). */
export type VmInput =
  | { kind: 'click' | 'double_click' | 'right_click' | 'middle_click' | 'move'; x: number; y: number; button?: Button }
  | { kind: 'pointer'; x: number; y: number; buttons: number }
  | { kind: 'drag'; x: number; y: number; to_x: number; to_y: number }
  | { kind: 'scroll'; x: number; y: number; direction: 'up' | 'down'; steps?: number }
  | { kind: 'key'; combo: string }
  | { kind: 'keysym'; keysym: number; down: boolean }
  | { kind: 'type'; text: string };
export interface InputOptions { who?: Driver; settle_ms?: number }

export interface RunResult { stdout: string; stderr: string; exit_code: number | null; timed_out: boolean; cut: boolean }
export interface RunOptions { timeout_s?: number; screen?: string }

export interface FileEntry { name: string; dir: boolean; size: number; modified: number | null; link: boolean }
export interface Listing { entries: FileEntry[]; cut: boolean }

/** A door request: the machine wants to reach host:port; answer with `decideDoor`. */
export interface DoorRequest { id: number; host: string; port: number; local: boolean; setup: boolean }
export interface DoorAnswer { allow: boolean; reason?: string }

export interface SetupProgress { step: SetupStep; done: number; total: number }

/** The notifications labib-vmd sends. */
export interface VmdEvents {
  status: VmStatusChange;
  'setup.progress': SetupProgress;
  'door.request': DoorRequest;
  'screen.frame': Frame;
  'screen.driver': { screen: string; driver: Driver };
  'screen.ended': { screen: string; reason: string };
  /** labib-vmd ended (exit, crash, closed); every request waiting failed */
  close: { code: number | null; signal: string | null; stderr: string };
}

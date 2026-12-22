/**
 * The computers this phone is paired with (docs/PLAN.md, section 2: each computer is the source of truth, the phone is
 * a screen). What is kept per computer is how to reach it and who the phone is there: the addresses from the QR, its
 * pinned key and Connect room, and the token the computer gave at pairing. The token is a secret: it lives in the
 * platform's secure store under `tokenKey(id)`, never in this file's JSON.
 */
import { PAIRED_COMPUTERS_MAX, mergeHosts, type PairResponse, type PairUrlInfo } from '@appubot/protocol';

export interface Computer {
  /** this phone's own name for the pairing (also the secure store's key for its token) */
  id: string;
  /** the computer's name as it told us at pairing */
  name: string;
  /** direct addresses (Wi-Fi, Tailscale), best first as the QR gave them */
  hosts: string[];
  port: number;
  /** Labib Connect room: reaches the computer from anywhere (absent when Connect was off at pairing) */
  connectId?: string;
  /** the computer's X25519 public key, base64url: pinned, so only the real computer can open the channel */
  connectKey?: string;
  /** this phone's id on that computer (the pairing's `deviceId`: what a push names it by) */
  deviceId: string;
  role: PairResponse['role'];
  pairedAt: number;
  /** the address that answered last: tried first next time */
  lastHost?: string;
  /** the one Labib it holds a copy of (`sync.status`): computers that name the same one are shown as one (core/oneLabib.ts) */
  labib?: string;
  /**
   * Where this computer last said Labib works (core/home.ts): on it (`here`), in the cloud, or on another of the person's
   * computers (`homeName`). Kept, because it is needed while the computer is off. Absent: it never moved.
   */
  home?: 'here' | 'cloud' | 'other';
  homeName?: string;
  /** the plan that pays for the cloud ended or is on hold, and the date the cloud keeps everything to */
  ended?: boolean;
  until?: number;
}

export interface ComputersFile {
  version: 1;
  computers: Computer[];
  /** the one shown */
  activeId: string | null;
}

export const EMPTY_COMPUTERS: ComputersFile = { version: 1, computers: [], activeId: null };

export const tokenKey = (id: string): string => `labib.token.${id}`;

/** A computer made from a QR's contents and the computer's answer to the code. */
export function computerFrom(info: PairUrlInfo, res: PairResponse, id: string, now = Date.now()): Computer {
  return {
    id,
    name: res.hostName || info.hostName,
    hosts: [...info.hosts],
    port: info.port,
    ...(info.connectId ? { connectId: info.connectId } : {}),
    ...(info.connectKey ? { connectKey: info.connectKey } : {}),
    deviceId: res.deviceId,
    role: res.role,
    pairedAt: now,
  };
}

/** Whether another computer fits (the phone keeps `PAIRED_COMPUTERS_MAX`; one paired again replaces its old place). */
export function canAdd(file: ComputersFile, c: Pick<Computer, 'connectId' | 'connectKey' | 'hosts' | 'port'>): boolean {
  return file.computers.length < PAIRED_COMPUTERS_MAX || file.computers.some((x) => sameComputer(x, c));
}

/** The same computer paired again: its Connect room or key is the same, else one of its addresses. */
export function sameComputer(a: Pick<Computer, 'connectId' | 'connectKey' | 'hosts' | 'port'>, b: Pick<Computer, 'connectId' | 'connectKey' | 'hosts' | 'port'>): boolean {
  if (a.connectKey && b.connectKey) return a.connectKey === b.connectKey;
  if (a.connectId && b.connectId) return a.connectId === b.connectId;
  return a.port === b.port && a.hosts.some((h) => b.hosts.includes(h));
}

/**
 * Add a computer and make it the active one. A computer paired again takes the old one's place (its old id is
 * returned so the caller can drop that token). Beyond the limit nothing is added (`canAdd` first).
 */
export function addComputer(file: ComputersFile, c: Computer): { file: ComputersFile; replacedId: string | null } {
  const old = file.computers.find((x) => sameComputer(x, c));
  if (!old && file.computers.length >= PAIRED_COMPUTERS_MAX) return { file, replacedId: null };
  const computers = old ? file.computers.map((x) => (x === old ? c : x)) : [...file.computers, c];
  return { file: { ...file, computers, activeId: c.id }, replacedId: old && old.id !== c.id ? old.id : null };
}

/** Forget a computer; the active one moves to another when it was the one removed: one with the same Labib first. */
export function removeComputer(file: ComputersFile, id: string): ComputersFile {
  const computers = file.computers.filter((c) => c.id !== id);
  const labib = file.computers.find((c) => c.id === id)?.labib;
  const activeId = file.activeId === id ? ((labib ? computers.find((c) => c.labib === labib) : undefined) ?? computers[0])?.id ?? null : file.activeId;
  return { ...file, computers, activeId };
}

export function setActive(file: ComputersFile, id: string): ComputersFile {
  return file.computers.some((c) => c.id === id) ? { ...file, activeId: id } : file;
}

export function activeComputer(file: ComputersFile): Computer | null {
  return file.computers.find((c) => c.id === file.activeId) ?? file.computers[0] ?? null;
}

/** A computer's route facts moved: the address that answered (kept first), and addresses a later hello brought. */
export function noteRoute(file: ComputersFile, id: string, patch: { lastHost?: string; fresh?: { host: string; kind: 'tailscale' | 'lan' | 'loopback' | 'magicdns' }[] }): ComputersFile {
  return {
    ...file,
    computers: file.computers.map((c) => {
      if (c.id !== id) return c;
      const hosts = patch.fresh ? mergeHosts(c.hosts, patch.fresh) : c.hosts;
      return { ...c, hosts, ...(patch.lastHost ? { lastHost: patch.lastHost } : {}) };
    }),
  };
}

export function renameComputer(file: ComputersFile, id: string, name: string): ComputersFile {
  const n = name.trim();
  return n ? { ...file, computers: file.computers.map((c) => (c.id === id ? { ...c, name: n } : c)) } : file;
}

/** What was saved, read back: anything that doesn't hold together is dropped rather than trusted. */
export function parseComputersFile(raw: string | null): ComputersFile {
  if (!raw) return EMPTY_COMPUTERS;
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return EMPTY_COMPUTERS; }
  const list = (data as { computers?: unknown })?.computers;
  if (!Array.isArray(list)) return EMPTY_COMPUTERS;
  const computers: Computer[] = [];
  for (const x of list) {
    const c = x as Partial<Computer> | null;
    if (!c || typeof c.id !== 'string' || typeof c.name !== 'string' || typeof c.deviceId !== 'string' || typeof c.port !== 'number' || !Array.isArray(c.hosts)) continue;
    computers.push({
      id: c.id, name: c.name, hosts: c.hosts.filter((h): h is string => typeof h === 'string'), port: c.port,
      ...(typeof c.connectId === 'string' ? { connectId: c.connectId } : {}),
      ...(typeof c.connectKey === 'string' ? { connectKey: c.connectKey } : {}),
      deviceId: c.deviceId,
      role: c.role === 'owner' || c.role === 'limited' ? c.role : 'full',
      pairedAt: typeof c.pairedAt === 'number' ? c.pairedAt : 0,
      ...(typeof c.lastHost === 'string' ? { lastHost: c.lastHost } : {}),
      ...(typeof c.labib === 'string' && c.labib ? { labib: c.labib } : {}),
      ...(c.home === 'here' || c.home === 'cloud' || c.home === 'other' ? { home: c.home } : {}),
      ...(typeof c.homeName === 'string' && c.homeName ? { homeName: c.homeName } : {}),
      ...(c.ended === true ? { ended: true } : {}),
      ...(typeof c.until === 'number' ? { until: c.until } : {}),
    });
  }
  const activeId = (data as { activeId?: unknown }).activeId;
  return { version: 1, computers, activeId: typeof activeId === 'string' && computers.some((c) => c.id === activeId) ? activeId : (computers[0]?.id ?? null) };
}

export const serializeComputersFile = (file: ComputersFile): string => JSON.stringify(file);

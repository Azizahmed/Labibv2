import type { CloudBackup, CloudShape } from '@appubot/protocol';
import { E } from '../../errors';
import type { ComputerMover, ComputerProvider, HostRoom, HostWork, MoveArchive, OffsiteSent, Sandbox, SandboxSpec, SandboxStatus } from './types';

/**
 * The computers as containers on Labib's own hosts, each run by labib-hostd (labib/hostd; docs/DEV-PLAN.md, phase B).
 * `COMPUTE_HOSTS` lists them (name, URL, token). A computer's provider id is `<host name>:<hostd id>`, so the host that
 * keeps it is remembered without a column of its own. A new computer goes to the host with the most room among those that
 * take its size: hosts differ (a small ARM64 one beside a large x86_64 one), and hostd refuses a plan above its caps, never
 * cuts it down. The image is the host's own, built for its processor; `spec.image` is not sent.
 */
export interface ComputeHost { name: string; url: string; token: string; state?: 'active' | 'draining' | 'removed' }

interface HostView { id: string; status: string; publicUrl: string; cpu: number; memoryMb: number; /** an older hostd says nothing */ diskGb?: number | null }
interface HostInfo { computers: number; running: number; maxComputers: number; /** its caps for one computer; an older hostd says nothing */ maxCpus?: number; maxMemoryMb?: number; maxDiskGb?: number | null; memAvailableMb: number | null; imagePresent: boolean; /** one that can move computers */ transfers?: number; /** and copy a backup off the server */ offsite?: number; arch?: string; diskFreeMb?: number | null; minAvailableMb?: number }

/**
 * A backup of a computer's own data takes seconds to a few minutes (the agents' programs are left out; hostd's archive of a
 * 15 MB volume is quick). The wait is under the worker's job lock (10 minutes) and nginx's read timeout in front of hostd
 * (15 minutes), so a call that runs out of time is ours, not a lost answer; hostd joins the retry to the backup still
 * running (labib/hostd: one backup at a time per computer), so it makes no second one.
 */
const BACKUP_TIMEOUT_MS = 9 * 60_000;
const RESTORE_TIMEOUT_MS = 14 * 60_000;
/** what a host keeps free when it doesn't say (hostd's own MIN_AVAILABLE_MB): an older one, which refuses the start by that rule too */
const MIN_AVAILABLE_MB = 800;
/** hostd said no before it made anything, for want of room there: another host may take the computer */
const NO_PLACE = new Set(['low_memory', 'host_full']);
const saysNoPlace = (e: unknown): boolean => NO_PLACE.has((e as { hostCode?: string } | null)?.hostCode ?? '');

const STATUS: Record<string, SandboxStatus> = { creating: 'creating', running: 'running', paused: 'paused', stopped: 'stopped', failed: 'failed' };

/** parse COMPUTE_HOSTS: a JSON array of {name, url, token} */
export function parseComputeHosts(raw: string | undefined): ComputeHost[] {
  if (!raw?.trim()) return [];
  let list: unknown;
  try { list = JSON.parse(raw); } catch { throw new Error('COMPUTE_HOSTS must be a JSON array of {"name","url","token"}'); }
  if (!Array.isArray(list)) throw new Error('COMPUTE_HOSTS must be a JSON array');
  const out: ComputeHost[] = [];
  for (const h of list as Record<string, unknown>[]) {
    const name = String(h?.name ?? ''), url = String(h?.url ?? ''), token = String(h?.token ?? '');
    if (!/^[a-z0-9-]{1,30}$/.test(name)) throw new Error(`COMPUTE_HOSTS: bad host name "${name.slice(0, 30)}" (a-z, 0-9, -)`);
    if (!/^https?:\/\//.test(url)) throw new Error(`COMPUTE_HOSTS: host ${name} needs an http(s) url`);
    if (token.length < 32) throw new Error(`COMPUTE_HOSTS: host ${name} needs a token of 32+ characters`);
    if (out.some((x) => x.name === name)) throw new Error(`COMPUTE_HOSTS: host ${name} is listed twice`);
    out.push({ name, url: url.replace(/\/+$/, ''), token });
  }
  return out;
}

export class HostProvider implements ComputerProvider {
  readonly name = 'host';
  private f: typeof fetch;
  private resolveHosts: () => Promise<ComputeHost[]>;
  constructor(hosts: ComputeHost[] | (() => Promise<ComputeHost[]>), o: { fetch?: typeof fetch } = {}) {
    if (Array.isArray(hosts) && !hosts.length) throw new Error('COMPUTE_PROVIDER=host needs at least one host in COMPUTE_HOSTS');
    this.resolveHosts = Array.isArray(hosts) ? async () => hosts : hosts;
    this.f = o.fetch ?? ((i, init) => fetch(i, init));
  }

  /** moving a computer between these hosts (labib/hostd README, "Moving computers") */
  readonly mover: ComputerMover = {
    hosts: async () => Promise.all((await this.allHosts()).map(async (h) => {
      const i = await this.call<HostInfo>(h, 'GET', '/info', undefined, { timeoutMs: 15_000 }).catch(() => null);
      const room: HostRoom | null = i ? {
        name: h.name, state: h.state === 'draining' ? 'draining' : 'active', transfers: (i.transfers ?? 0) >= 1, offsite: (i.offsite ?? 0) >= 1, arch: i.arch ?? null, computers: i.computers, maxComputers: i.maxComputers, imagePresent: i.imagePresent,
        maxCpus: i.maxCpus ?? null, maxMemoryMb: i.maxMemoryMb ?? null, maxDiskGb: i.maxDiskGb ?? null, memAvailableMb: i.memAvailableMb, minAvailableMb: i.minAvailableMb ?? 0, diskFreeMb: i.diskFreeMb ?? null,
      } : null;
      return { name: h.name, room };
    })),
    hostOf: (providerId) => providerId.slice(0, Math.max(0, providerId.indexOf(':'))),
    idOn: (host, providerId) => `${host}:${providerId.slice(providerId.indexOf(':') + 1)}`,
    reserve: async (spec) => {
      const { host, id } = await this.split(this.mover.idOn(spec.host!, spec.from));
      const v = (await this.call<HostView>(host, 'POST', '/computers', {
        idempotencyKey: spec.idempotencyKey, cpu: spec.shape.cpu, memoryMb: Math.round(spec.shape.memory * 1024), diskGb: spec.shape.disk, port: spec.port, env: spec.env, id, start: false, aliases: spec.aliases,
      }, { timeoutMs: 120_000 }))!;
      return this.sandbox(host, v);
    },
    answers: async (publicUrl) => {
      try { await (await this.f(`${publicUrl}/api/health`, { redirect: 'manual', signal: AbortSignal.timeout(10_000) })).body?.cancel(); return true; } catch { return false; }
    },
    work: async (providerId, what, key) => {
      const { host, id } = await this.split(providerId);
      const w = await this.call<{ state: HostWork['state']; result?: (Omit<MoveArchive, 'backupId'> & Partial<OffsiteSent> & { backup?: { id: string } }) | null; error?: HostWork['error'] }>(
        host, 'GET', `/computers/${encodeURIComponent(id)}/work/${what}/${encodeURIComponent(key)}`, undefined, { allow404: true, timeoutMs: 30_000 });
      return w ? { state: w.state, ...(w.error ? { error: w.error } : {}), ...(w.result?.backup ? { archive: { backupId: w.result.backup.id, sizeBytes: w.result.sizeBytes, sha256: w.result.sha256, contentBytes: w.result.contentBytes } } : {}),
        ...(w.result?.etags ? { sent: { etags: w.result.etags, storedBytes: w.result.storedBytes!, sizeBytes: w.result.sizeBytes, sha256: w.result.sha256 } } : {}) } : null;
    },
    export: async (providerId, key) => {
      const { host, id } = await this.split(providerId);
      await this.call(host, 'POST', `/computers/${encodeURIComponent(id)}/export`, { key }, { timeoutMs: 60_000 });
    },
    send: async (from, to, key, a) => {
      const src = await this.split(from), dst = await this.split(to);
      // the same computer on two hosts, never one's files into another's
      if (src.id !== dst.id || src.host.name === dst.host.name) throw E.providerRefused(`${from} can't be sent to ${to}: not the same computer on another host`);
      const g = (await this.call<{ grant: string }>(src.host, 'POST', `/computers/${encodeURIComponent(src.id)}/backups/${encodeURIComponent(a.backupId)}/grant`, undefined, { timeoutMs: 30_000 }))!;
      await this.call(dst.host, 'POST', `/computers/${encodeURIComponent(dst.id)}/import`, { key, from: src.host.url, grant: g.grant, ...a }, { timeoutMs: 60_000 });
    },
    fill: async (providerId, key, backupId, arch) => {
      const { host, id } = await this.split(providerId);
      await this.call(host, 'POST', `/computers/${encodeURIComponent(id)}/fill`, { key, backupId, arch }, { timeoutMs: 60_000 });
    },
    moved: async (providerId, to) => {
      const { host, id } = await this.split(providerId);
      await this.call(host, 'POST', `/computers/${encodeURIComponent(id)}/moved`, { to }, { timeoutMs: 60_000 });
    },
    deleteKept: async (providerId) => {
      const { host, id } = await this.split(providerId);
      await this.call(host, 'DELETE', `/computers/${encodeURIComponent(id)}?kept=1`, undefined, { allow404: true });
    },
    offsiteSend: (providerId, j) => this.offsite(providerId, 'send', j),
    offsiteCheck: (providerId, j) => this.offsite(providerId, 'check', j),
    offsiteFetch: (providerId, j) => this.offsite(providerId, 'fetch', j),
  };

  private async offsite(providerId: string, what: 'send' | 'check' | 'fetch', j: object): Promise<void> {
    const { host, id } = await this.split(providerId);
    await this.call(host, 'POST', `/computers/${encodeURIComponent(id)}/offsite/${what}`, j, { timeoutMs: 60_000 });
  }

  private async allHosts(): Promise<ComputeHost[]> {
    return (await this.resolveHosts()).filter((h) => h.state !== 'removed');
  }

  private async split(providerId: string): Promise<{ host: ComputeHost; id: string }> {
    const i = providerId.indexOf(':');
    const hosts = await this.allHosts();
    const host = hosts.find((h) => h.name === providerId.slice(0, i));
    if (i < 1 || !host) throw E.providerError(`computer ${providerId} is on a host this server does not know (COMPUTE_HOSTS)`);
    return { host, id: providerId.slice(i + 1) };
  }

  private async call<T>(host: ComputeHost, method: string, path: string, body?: unknown, o: { allow404?: boolean; timeoutMs?: number } = {}): Promise<T | null> {
    let res: Response;
    try {
      res = await this.f(`${host.url}/v1${path}`, {
        method, headers: { authorization: `Bearer ${host.token}`, accept: 'application/json', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(o.timeoutMs ?? 300_000),
      });
    } catch (e) { throw E.providerError(`host ${host.name} is unreachable: ${(e as Error).message}`); }
    const text = await res.text();
    if (res.status === 404 && o.allow404) return null;
    if (!res.ok) {
      let msg = /^\s*</.test(text) ? '(its nginx answers, not labib-hostd)' : text.slice(0, 200), code = '', said = '';
      try { const j = JSON.parse(text) as { error?: { code?: string; message?: string } }; code = j.error?.code ?? ''; said = j.error?.message ?? ''; msg = `${code}: ${j.error?.message ?? msg}`; } catch { /* plain text */ }
      const line = `host ${host.name} ${method} ${path} answered ${res.status} ${msg}`;
      // a size above the host's caps: refused for good (labib/hostd `limits`), so the worker stops at once instead of asking again
      if ((res.status === 409 && code === 'too_big') || ((path.endsWith('/import') || path.endsWith('/offsite/fetch')) && code === 'no_room')) throw E.providerRefused(line);
      if (code === 'backup_no_room') throw E.noRoomForCopy(`${host.name}: ${said}`);
      throw Object.assign(E.providerError(line), { hostCode: code });
    }
    try { return (text ? JSON.parse(text) : null) as T; } catch { return null; }
  }

  private sandbox(host: ComputeHost, v: HostView): Sandbox {
    return {
      id: `${host.name}:${v.id}`, status: STATUS[v.status] ?? 'unknown', publicUrl: v.publicUrl,
      ...(v.cpu && v.memoryMb ? { size: { cpu: v.cpu, memory: Math.round(v.memoryMb / 102.4) / 10, ...(v.diskGb !== undefined ? { disk: v.diskGb } : {}) } } : {}),
    };
  }

  /**
   * The hosts that have the image, take a computer of this size and have a place and the memory for it (hostd's own rule
   * for starting one: its MIN_AVAILABLE_MB stays free), active ones only: the most free places first, then the most free
   * memory. `want`: that host and no other, so a full or draining one is an error here, never another host.
   */
  private async pick(shape: CloudShape, want?: string): Promise<ComputeHost[]> {
    const active = (await this.allHosts()).filter((h) => (h.state ?? 'active') === 'active' && (!want || h.name === want));
    if (!active.length) throw E.providerError(want ? `host ${want}, picked for this computer, isn't taking new ones` : 'no active compute host is configured');
    const infos = await Promise.all(active.map(async (h) => {
      try { return { h, i: (await this.call<HostInfo>(h, 'GET', '/info', undefined, { timeoutMs: 15_000 }))! }; } catch { return null; }
    }));
    const fits = (i: HostInfo): boolean => shape.cpu <= (i.maxCpus ?? Infinity) && shape.memory * 1024 <= (i.maxMemoryMb ?? Infinity) && shape.disk <= (i.maxDiskGb ?? Infinity);
    // every host answered and none is large enough: no later try will do better, so it is refused for good, as hostd's too_big is
    if (infos.every((x) => x && !fits(x.i))) throw E.providerRefused(`no compute host takes a computer of ${shape.cpu} CPU, ${shape.memory} GB and ${shape.disk} GB of disk (${active.map((h) => h.name).join(', ')}: MAX_CPUS, MAX_MEMORY_MB, MAX_DISK_GB)`);
    const memory = (i: HostInfo): boolean => {
      const keeps = i.minAvailableMb ?? MIN_AVAILABLE_MB;
      return keeps <= 0 || i.memAvailableMb == null || i.memAvailableMb - shape.memory * 1024 >= keeps;
    };
    const ok = infos.filter((x): x is { h: ComputeHost; i: HostInfo } => !!x && fits(x.i) && x.i.imagePresent && x.i.computers < x.i.maxComputers && memory(x.i));
    ok.sort((a, b) => (b.i.maxComputers - b.i.computers) - (a.i.maxComputers - a.i.computers) || (b.i.memAvailableMb ?? 0) - (a.i.memAvailableMb ?? 0));
    if (!ok.length) throw E.providerError(`no compute host has room (${infos.map((x, n) => (x ? `${x.h.name}: ${x.i.computers}/${x.i.maxComputers}${x.i.imagePresent ? '' : ', no image'}${!fits(x.i) ? ', too small for this plan' : memory(x.i) ? '' : `, ${x.i.memAvailableMb} MB free`}` : `${active[n]!.name}: unreachable`)).join('; ')})`);
    return ok.map((x) => x.h);
  }

  async create(spec: SandboxSpec): Promise<Sandbox> {
    // a retry after a lost answer: whichever host made it finds it by the same key (another host must not make a second one)
    for (const h of await this.allHosts()) {
      const found = await this.call<HostView>(h, 'POST', '/computers/lookup', { idempotencyKey: spec.idempotencyKey }, { allow404: true, timeoutMs: 15_000 }).catch(() => null);
      if (found) return this.sandbox(h, found);
    }
    let no: unknown;
    for (const host of await this.pick(spec.shape, spec.host)) {
      try {
        const v = (await this.call<HostView>(host, 'POST', '/computers', {
          idempotencyKey: spec.idempotencyKey, cpu: spec.shape.cpu, memoryMb: Math.round(spec.shape.memory * 1024), diskGb: spec.shape.disk, port: spec.port, env: spec.env,
        }, { timeoutMs: 600_000 }))!;
        return this.sandbox(host, v);
      } catch (e) {
        // it filled up since it was asked: the next one, once each. After any other error it may have made the computer, so no other host is tried
        if (!saysNoPlace(e)) throw e;
        no = e;
      }
    }
    throw no;
  }

  async get(providerId: string): Promise<Sandbox | null> {
    const { host, id } = await this.split(providerId);
    const v = await this.call<HostView>(host, 'GET', `/computers/${encodeURIComponent(id)}`, undefined, { allow404: true });
    return v ? this.sandbox(host, v) : null;
  }
  private async act(providerId: string, action: 'start' | 'pause' | 'stop' | 'rebuild', body?: { copy: true }): Promise<Sandbox> {
    const { host, id } = await this.split(providerId);
    return this.sandbox(host, (await this.call<HostView>(host, 'POST', `/computers/${encodeURIComponent(id)}/${action}`, body))!);
  }
  start(id: string, o?: { copy?: boolean }): Promise<Sandbox> { return this.act(id, 'start', o?.copy ? { copy: true } : undefined); }
  pause(id: string): Promise<Sandbox> { return this.act(id, 'pause'); }
  stop(id: string): Promise<Sandbox> { return this.act(id, 'stop'); }
  rebuild(id: string): Promise<Sandbox> { return this.act(id, 'rebuild'); }
  async delete(providerId: string): Promise<void> {
    const { host, id } = await this.split(providerId);
    await this.call(host, 'DELETE', `/computers/${encodeURIComponent(id)}`, undefined, { allow404: true });
  }
  async resize(providerId: string, shape: CloudShape): Promise<Sandbox | void> {
    const { host, id } = await this.split(providerId);
    const v = await this.call<HostView>(host, 'POST', `/computers/${encodeURIComponent(id)}/resize`, { cpu: shape.cpu, memoryMb: Math.round(shape.memory * 1024), diskGb: shape.disk });
    return v ? this.sandbox(host, v) : undefined;
  }
  async listBackups(providerId: string): Promise<CloudBackup[]> {
    const { host, id } = await this.split(providerId);
    const r = await this.call<{ backups: CloudBackup[] }>(host, 'GET', `/computers/${encodeURIComponent(id)}/backups`);
    return (r?.backups ?? []).map((b) => ({ id: b.id, kind: b.kind, createdAt: b.createdAt, ...(b.sizeBytes !== undefined ? { sizeBytes: b.sizeBytes } : {}) }));
  }
  async createBackup(providerId: string, kind: 'nightly' | 'manual'): Promise<CloudBackup> {
    const { host, id } = await this.split(providerId);
    return (await this.call<CloudBackup>(host, 'POST', `/computers/${encodeURIComponent(id)}/backups`, { kind }, { timeoutMs: BACKUP_TIMEOUT_MS }))!;
  }
  async deleteBackup(providerId: string, backupId: string): Promise<void> {
    const { host, id } = await this.split(providerId);
    await this.call(host, 'DELETE', `/computers/${encodeURIComponent(id)}/backups/${encodeURIComponent(backupId)}`, undefined, { allow404: true });
  }
  async restoreBackup(providerId: string, backupId: string): Promise<void> {
    const { host, id } = await this.split(providerId);
    await this.call(host, 'POST', `/computers/${encodeURIComponent(id)}/backups/${encodeURIComponent(backupId)}/restore`, undefined, { timeoutMs: RESTORE_TIMEOUT_MS });
  }
}

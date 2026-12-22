import type { CloudBackup, CloudShape } from '@appubot/protocol';
import { E } from '../../errors';
import type { ComputerProvider, Sandbox, SandboxSpec, SandboxStatus } from './types';

/**
 * The computers as containers on Labib's own hosts, each run by labib-hostd (labib/hostd; docs/DEV-PLAN.md, phase B).
 * `COMPUTE_HOSTS` lists them (name, URL, token). A computer's provider id is `<host name>:<hostd id>`, so the host that
 * keeps it is remembered without a column of its own. A new computer goes to the host with the most room.
 *
 * A host's limits are hard: a plan bigger than they allow gets the host's maximum (hostd cuts it down), which is what a
 * development host is for. The image is the host's own; `spec.image` is not sent.
 */
export interface ComputeHost { name: string; url: string; token: string; state?: 'active' | 'draining' | 'removed' }

interface HostView { id: string; status: string; publicUrl: string; cpu: number; memoryMb: number; /** an older hostd says nothing */ diskGb?: number | null }
interface HostInfo { computers: number; running: number; maxComputers: number; memAvailableMb: number | null; imagePresent: boolean }

/**
 * A backup of a computer's own data takes seconds to a few minutes (the agents' programs are left out; hostd's archive of a
 * 15 MB volume is quick). The wait is under the worker's job lock (10 minutes) and nginx's read timeout in front of hostd
 * (15 minutes), so a call that runs out of time is ours, not a lost answer; hostd joins the retry to the backup still
 * running (labib/hostd: one backup at a time per computer), so it makes no second one.
 */
const BACKUP_TIMEOUT_MS = 9 * 60_000;
const RESTORE_TIMEOUT_MS = 14 * 60_000;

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
      let msg = text.slice(0, 200), code = '';
      try { const j = JSON.parse(text) as { error?: { code?: string; message?: string } }; code = j.error?.code ?? ''; msg = `${code}: ${j.error?.message ?? msg}`; } catch { /* plain text */ }
      const line = `host ${host.name} ${method} ${path} answered ${res.status} ${msg}`;
      // a size above the host's caps: refused for good (labib/hostd `limits`), so the worker stops at once instead of asking again
      if (res.status === 409 && code === 'too_big') throw E.providerRefused(line);
      throw E.providerError(line);
    }
    try { return (text ? JSON.parse(text) : null) as T; } catch { return null; }
  }

  private sandbox(host: ComputeHost, v: HostView): Sandbox {
    return {
      id: `${host.name}:${v.id}`, status: STATUS[v.status] ?? 'unknown', publicUrl: v.publicUrl,
      ...(v.cpu && v.memoryMb ? { size: { cpu: v.cpu, memory: Math.round(v.memoryMb / 102.4) / 10, ...(v.diskGb !== undefined ? { disk: v.diskGb } : {}) } } : {}),
    };
  }

  /** the host with the most free places (then the most free memory) that has the image (active hosts only) */
  private async pick(): Promise<ComputeHost> {
    const active = (await this.allHosts()).filter((h) => (h.state ?? 'active') === 'active');
    if (!active.length) throw E.providerError('no active compute host is configured');
    const infos = await Promise.all(active.map(async (h) => {
      try { return { h, i: (await this.call<HostInfo>(h, 'GET', '/info', undefined, { timeoutMs: 15_000 }))! }; } catch { return null; }
    }));
    const ok = infos.filter((x): x is { h: ComputeHost; i: HostInfo } => !!x && x.i.imagePresent && x.i.computers < x.i.maxComputers);
    ok.sort((a, b) => (b.i.maxComputers - b.i.computers) - (a.i.maxComputers - a.i.computers) || (b.i.memAvailableMb ?? 0) - (a.i.memAvailableMb ?? 0));
    if (!ok.length) throw E.providerError(`no compute host has room (${infos.map((x, n) => (x ? `${x.h.name}: ${x.i.computers}/${x.i.maxComputers}${x.i.imagePresent ? '' : ', no image'}` : `${active[n]!.name}: unreachable`)).join('; ')})`);
    return ok[0]!.h;
  }

  async create(spec: SandboxSpec): Promise<Sandbox> {
    // a retry after a lost answer: whichever host made it finds it by the same key (another host must not make a second one)
    for (const h of await this.allHosts()) {
      const found = await this.call<HostView>(h, 'POST', '/computers/lookup', { idempotencyKey: spec.idempotencyKey }, { allow404: true, timeoutMs: 15_000 }).catch(() => null);
      if (found) return this.sandbox(h, found);
    }
    const host = await this.pick();
    const v = (await this.call<HostView>(host, 'POST', '/computers', {
      idempotencyKey: spec.idempotencyKey, cpu: spec.shape.cpu, memoryMb: Math.round(spec.shape.memory * 1024), diskGb: spec.shape.disk, port: spec.port, env: spec.env,
    }, { timeoutMs: 600_000 }))!;
    return this.sandbox(host, v);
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

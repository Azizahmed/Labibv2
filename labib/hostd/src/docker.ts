/**
 * The few Docker Engine API calls labib-hostd makes (https://docs.docker.com/reference/api/engine/), over HTTP to
 * docker-socket-proxy. Unversioned paths: the daemon answers with its own API version.
 */
export class DockerError extends Error {
  constructor(readonly status: number, message: string) { super(message); this.name = 'DockerError'; }
}

export interface ContainerSummary { Id: string; Names: string[]; State: string; Labels: Record<string, string> }
export interface ContainerInspect {
  Id: string; Name: string;
  State: { Status: string; Running: boolean; ExitCode: number };
  Config: { Image: string; Env: string[] | null; Labels: Record<string, string> | null };
  HostConfig: { NanoCpus?: number; Memory?: number };
  /** the networks it is on, by name, each with the ID it was joined by (a stopped container keeps it) */
  NetworkSettings?: { Networks?: Record<string, { NetworkID?: string }> | null };
}
/** one of a container's events; `at` in ms */
export interface DockerEvent { container: string; action: string; at: number; labels: Record<string, string> }
export interface Mount { Type: 'volume' | 'bind'; Source: string; Target: string; ReadOnly?: boolean }
export interface ContainerSpec {
  Image: string;
  Env?: string[];
  Labels?: Record<string, string>;
  Entrypoint?: string[];
  Cmd?: string[];
  User?: string;
  ExposedPorts?: Record<string, Record<string, never>>;
  HostConfig: {
    Mounts?: Mount[];
    PortBindings?: Record<string, { HostIp: string; HostPort: string }[]>;
    NanoCpus?: number; Memory?: number; MemorySwap?: number; PidsLimit?: number; ShmSize?: number;
    NetworkMode?: string;
    RestartPolicy?: { Name: 'no' | 'unless-stopped' | 'always' | 'on-failure' };
    SecurityOpt?: string[];
    Init?: boolean;
    /** the OCI runtime (`runsc`: gVisor) */
    Runtime?: string;
    CapDrop?: string[];
    CapAdd?: string[];
    /** DNS servers (on a user-defined network, the upstreams of Docker's own resolver) */
    Dns?: string[];
  };
}

export class Docker {
  constructor(private base: string, private f: typeof fetch = (i, init) => fetch(i, init)) {}

  private async call(method: string, path: string, body?: unknown, ok?: number[]): Promise<unknown> {
    const text = await this.text(method, path, body, ok);
    try { return text ? JSON.parse(text) : null; } catch { return null; }
  }
  private async text(method: string, path: string, body?: unknown, ok: number[] = [200, 201, 204]): Promise<string> {
    let res: Response;
    try {
      res = await this.f(`${this.base}${path}`, {
        method, headers: body === undefined ? {} : { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(method === 'POST' && path.endsWith('/wait') ? 3_600_000 : 120_000),
      });
    } catch (e) { throw new DockerError(0, `Docker is unreachable: ${(e as Error).message}`); }
    const text = await res.text();
    if (!ok.includes(res.status)) {
      let msg = text.slice(0, 300);
      try { msg = (JSON.parse(text) as { message?: string }).message ?? msg; } catch { /* plain text */ }
      throw new DockerError(res.status, `Docker ${method} ${path.split('?')[0]} answered ${res.status}: ${msg}`);
    }
    return text;
  }

  async listContainers(label: string): Promise<ContainerSummary[]> {
    return (await this.call('GET', `/containers/json?all=1&filters=${encodeURIComponent(JSON.stringify({ label: [label] }))}`)) as ContainerSummary[];
  }
  async inspect(name: string): Promise<ContainerInspect | null> {
    try { return (await this.call('GET', `/containers/${encodeURIComponent(name)}/json`)) as ContainerInspect; } catch (e) {
      if (e instanceof DockerError && e.status === 404) return null;
      throw e;
    }
  }
  async create(name: string, spec: ContainerSpec): Promise<string> {
    return ((await this.call('POST', `/containers/create?name=${encodeURIComponent(name)}`, spec)) as { Id: string }).Id;
  }
  /** 304 (already running / already stopped) is fine */
  async start(name: string): Promise<void> { await this.call('POST', `/containers/${encodeURIComponent(name)}/start`, undefined, [204, 304]); }
  async stop(name: string, seconds = 10): Promise<void> { await this.call('POST', `/containers/${encodeURIComponent(name)}/stop?t=${seconds}`, undefined, [204, 304]); }
  async remove(name: string): Promise<void> { await this.call('DELETE', `/containers/${encodeURIComponent(name)}?force=1`, undefined, [204, 404]); }
  async update(name: string, limits: { NanoCpus: number; Memory: number; MemorySwap: number }): Promise<void> {
    await this.call('POST', `/containers/${encodeURIComponent(name)}/update`, limits);
  }
  async wait(name: string): Promise<number> {
    return ((await this.call('POST', `/containers/${encodeURIComponent(name)}/wait`)) as { StatusCode: number }).StatusCode;
  }
  /** `driverOpts.size` (`12G`): the local driver's XFS project quota, refused by a daemon whose data root has none */
  async createVolume(name: string, labels: Record<string, string>, driverOpts: Record<string, string> = {}): Promise<void> {
    await this.call('POST', '/volumes/create', { Name: name, Labels: labels, ...(Object.keys(driverOpts).length ? { Driver: 'local', DriverOpts: driverOpts } : {}) });
  }
  async removeVolume(name: string): Promise<void> { await this.call('DELETE', `/volumes/${encodeURIComponent(name)}`, undefined, [204, 404]); }
  async imageExists(image: string): Promise<boolean> {
    try { await this.call('GET', `/images/${encodeURIComponent(image)}/json`); return true; } catch (e) {
      if (e instanceof DockerError && e.status === 404) return false;
      throw e;
    }
  }
  async networkExists(name: string): Promise<boolean> { return (await this.network(name)) !== null; }
  /** a network's ID and driver options (`com.docker.network.bridge.enable_icc`, …), or null when there is none */
  async network(name: string): Promise<{ Id: string; Options: Record<string, string> } | null> {
    try {
      const n = (await this.call('GET', `/networks/${encodeURIComponent(name)}`)) as { Id?: string; Options?: Record<string, string> | null } | null;
      return { Id: n?.Id ?? '', Options: n?.Options ?? {} };
    } catch (e) {
      if (e instanceof DockerError && e.status === 404) return null;
      throw e;
    }
  }
  async createNetwork(name: string, options: Record<string, string>, labels: Record<string, string> = {}): Promise<void> {
    await this.call('POST', '/networks/create', { Name: name, Driver: 'bridge', Options: options, Labels: labels, CheckDuplicate: true });
  }
  /** join a (stopped) container to a network */
  async connectNetwork(network: string, container: string): Promise<void> {
    await this.call('POST', `/networks/${encodeURIComponent(network)}/connect`, { Container: container });
  }
  /** take a container off a network; `force` also drops an endpoint whose network is gone */
  async disconnectNetwork(network: string, container: string, force = false): Promise<void> {
    await this.call('POST', `/networks/${encodeURIComponent(network)}/disconnect`, { Container: container, Force: force });
  }
  /** what happened to containers with this label between two times (ms), oldest first: one JSON object a line, of the last 256 events Docker remembers */
  async containerEvents(since: number, until: number, actions: string[], label: string): Promise<DockerEvent[]> {
    const filters = encodeURIComponent(JSON.stringify({ type: ['container'], event: actions, label: [label] }));
    const text = await this.text('GET', `/events?since=${Math.floor(since / 1000)}&until=${Math.floor(until / 1000)}&filters=${filters}`);
    return text.split('\n').filter((l) => l.trim()).flatMap((l) => {
      try {
        const e = JSON.parse(l) as { Action?: string; time?: number; timeNano?: number; Actor?: { ID?: string; Attributes?: Record<string, string> } };
        const at = e.timeNano ? Math.round(e.timeNano / 1e6) : (e.time ?? 0) * 1000;
        return e.Action && e.Actor?.ID && at ? [{ container: e.Actor.ID, action: e.Action, at, labels: e.Actor.Attributes ?? {} }] : [];
      } catch { return []; }
    }).sort((a, b) => a.at - b.at);
  }
  /** the daemon's OCI runtimes by name; null when the proxy doesn't let hostd ask (`INFO=0`) */
  async runtimes(): Promise<Record<string, unknown> | null> {
    try { return ((await this.call('GET', '/info')) as { Runtimes?: Record<string, unknown> } | null)?.Runtimes ?? {}; } catch (e) {
      if (e instanceof DockerError && (e.status === 403 || e.status === 404)) return null;
      throw e;
    }
  }
}

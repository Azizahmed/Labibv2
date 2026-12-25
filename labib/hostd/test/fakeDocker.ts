import type { ContainerSpec } from '../src/docker';

/**
 * The Docker Engine API calls labib-hostd makes, answered in memory, as a `fetch`. Containers, volumes and images live in
 * maps; every request is recorded in `calls` ("METHOD /path"). `onStart` runs a job container's script (backups).
 */
export interface FakeContainer { id: string; name: string; spec: ContainerSpec; status: 'created' | 'running' | 'exited'; exitCode: number; /** network name → the ID it joined */ nets: Record<string, string> }

export class FakeDocker {
  readonly calls: string[] = [];
  readonly containers = new Map<string, FakeContainer>();
  readonly volumes = new Map<string, Record<string, string>>();
  readonly images = new Set<string>(['labib-computer:latest']);
  /** networks by name with their driver options (the computers' one keeps them apart) */
  readonly networks = new Map<string, Record<string, string>>([['labib-computers-isolated', { 'com.docker.network.bridge.enable_icc': 'false' }]]);
  /** networks' IDs by name: a network made again by the same name gets a new one */
  readonly networkIds = new Map<string, string>([['labib-computers-isolated', 'net-0']]);
  /** a network removed (`docker network rm`, a compose down): containers on it keep its old ID */
  removeNetwork(name: string): void { this.networks.delete(name); this.networkIds.delete(name); }
  /** volumes' driver options (`size`: the disk quota) */
  readonly volumeOpts = new Map<string, Record<string, string>>();
  /** Docker's data root is on XFS with pquota (the local driver's `size` works) */
  quotaSupport = true;
    /** the daemon's OCI runtimes (`GET /info`); null: the proxy refuses /info (403) */
  runtimes: Record<string, unknown> | null = { runc: {}, runsc: {} };
  /** a job container (backup/restore) was started: run its script, return its exit code */
  onJob: (c: FakeContainer) => Promise<number> = async () => 0;
  /** the next call to this path prefix fails with this status */
  failNext: { prefix: string; status: number } | null = null;
  /** what `GET /events` tells of (`tell`); a status: the proxy refuses it (EVENTS=0) */
  events: { at: number; action: string; container: string; labels: Record<string, string> }[] | number = [];
  /** one event of a container, at a time (ms) */
  tell(name: string, action: string, at: number): void {
    const c = this.containers.get(name)!;
    if (Array.isArray(this.events)) this.events.push({ at, action, container: c.id, labels: c.spec.Labels ?? {} });
  }
  private n = 0;

  fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method ?? 'GET').toUpperCase();
    const path = decodeURIComponent(url.pathname);
    this.calls.push(`${method} ${path}`);
    if (this.failNext && path.startsWith(this.failNext.prefix)) {
      const s = this.failNext.status; this.failNext = null;
      return this.json(s, { message: 'injected failure' });
    }
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    let m: RegExpExecArray | null;

    if (method === 'GET' && path === '/containers/json') {
      const label = (JSON.parse(url.searchParams.get('filters') ?? '{}') as { label?: string[] }).label?.[0];
      const list = [...this.containers.values()].filter((c) => !label || (c.spec.Labels ?? {})[label] !== undefined);
      return this.json(200, list.map((c) => ({ Id: c.id, Names: [`/${c.name}`], State: c.status, Labels: c.spec.Labels ?? {} })));
    }
    if (method === 'POST' && path === '/containers/create') {
      const name = url.searchParams.get('name')!;
      if (this.containers.has(name)) return this.json(409, { message: `Conflict. The container name "/${name}" is already in use` });
      if (!this.images.has(body.Image)) return this.json(404, { message: `No such image: ${body.Image}` });
      const rt = (body as ContainerSpec).HostConfig.Runtime;
      if (rt && rt !== 'runc' && !(rt in (this.runtimes ?? { runsc: {} }))) return this.json(400, { message: `unknown or invalid runtime name: ${rt}` });
      for (const mt of (body as ContainerSpec).HostConfig.Mounts ?? []) if (mt.Type === 'volume' && !this.volumes.has(mt.Source)) this.volumes.set(mt.Source, {});
      const mode = (body as ContainerSpec).HostConfig.NetworkMode;
      const nets = mode && this.networkIds.has(mode) ? { [mode]: this.networkIds.get(mode)! } : {};
      const c: FakeContainer = { id: `ctr${++this.n}`, name, spec: body, status: 'created', exitCode: 0, nets };
      this.containers.set(name, c);
      return this.json(201, { Id: c.id });
    }
    if ((m = /^\/containers\/([^/]+)\/json$/.exec(path)) && method === 'GET') {
      const c = this.containers.get(m[1]!);
      if (!c) return this.json(404, { message: 'No such container' });
      return this.json(200, {
        Id: c.id, Name: `/${c.name}`, State: { Status: c.status, Running: c.status === 'running', ExitCode: c.exitCode },
        Config: { Image: c.spec.Image, Env: c.spec.Env ?? [], Labels: c.spec.Labels ?? {} },
        HostConfig: { NanoCpus: c.spec.HostConfig.NanoCpus, Memory: c.spec.HostConfig.Memory },
        NetworkSettings: { Networks: Object.fromEntries(Object.entries(c.nets).map(([k, v]) => [k, { NetworkID: v }])) },
      });
    }
    if ((m = /^\/containers\/([^/]+)\/(start|stop|wait|update)$/.exec(path)) && method === 'POST') {
      const c = this.containers.get(m[1]!);
      if (!c) return this.json(404, { message: 'No such container' });
      if (m[2] === 'start') {
        if (c.status === 'running') return new Response(null, { status: 304 });
        // Docker 28 on host1: a container whose network's ID is gone can't start, whatever has that name now
        for (const [name, nid] of Object.entries(c.nets)) {
          if (this.networkIds.get(name) !== nid) return this.json(404, { message: `failed to set up container networking: network ${nid} not found` });
        }
        c.status = 'running';
        if (c.spec.Labels?.['labib.job']) { c.exitCode = await this.onJob(c); c.status = 'exited'; }
        return new Response(null, { status: 204 });
      }
      if (m[2] === 'stop') {
        if (c.status !== 'running') return new Response(null, { status: 304 });
        c.status = 'exited'; return new Response(null, { status: 204 });
      }
      if (m[2] === 'wait') return this.json(200, { StatusCode: c.exitCode });
      Object.assign(c.spec.HostConfig, body);
      return this.json(200, { Warnings: [] });
    }
    if ((m = /^\/containers\/([^/]+)$/.exec(path)) && method === 'DELETE') {
      return new Response(null, { status: this.containers.delete(m[1]!) ? 204 : 404 });
    }
    if (method === 'POST' && path === '/volumes/create') {
      if (body.DriverOpts?.size && !this.quotaSupport) return this.json(500, { message: 'quota size requested but no quota support' });
      this.volumes.set(body.Name, body.Labels ?? {});
      if (body.DriverOpts) this.volumeOpts.set(body.Name, body.DriverOpts);
      return this.json(201, { Name: body.Name });
    }
    if ((m = /^\/volumes\/([^/]+)$/.exec(path)) && method === 'DELETE') return new Response(null, { status: this.volumes.delete(m[1]!) ? 204 : 404 });
    if ((m = /^\/images\/(.+)\/json$/.exec(path)) && method === 'GET') return this.images.has(m[1]!) ? this.json(200, { Id: 'sha256:x' }) : this.json(404, { message: 'No such image' });
    if ((m = /^\/networks\/([^/]+)$/.exec(path)) && method === 'GET') return this.networks.has(m[1]!) ? this.json(200, { Name: m[1], Id: this.networkIds.get(m[1]!), Options: this.networks.get(m[1]!) }) : this.json(404, { message: 'not found' });
    if (method === 'POST' && path === '/networks/create') {
      if (this.networks.has(body.Name)) return this.json(409, { message: `network with name ${body.Name} already exists` });
      const id = `net-${++this.n}`;
      this.networks.set(body.Name, body.Options ?? {}); this.networkIds.set(body.Name, id);
      return this.json(201, { Id: id });
    }
    if ((m = /^\/networks\/([^/]+)\/(connect|disconnect)$/.exec(path)) && method === 'POST') {
      const id = this.networkIds.get(m[1]!);
      if (!id) return this.json(404, { message: `network ${m[1]} not found` });
      const c = this.containers.get(body.Container);
      if (!c) return this.json(404, { message: 'No such container' });
      if (m[2] === 'connect') {
        if (c.nets[m[1]!]) return this.json(403, { message: `endpoint with name ${c.name} already exists in network ${m[1]}` });
        c.nets[m[1]!] = id;
      } else {
        if (!c.nets[m[1]!]) return this.json(400, { message: `container ${c.name} is not connected to network ${m[1]}` });
        if (c.nets[m[1]!] !== id && !body.Force) return this.json(500, { message: 'endpoint of a removed network: force needed' });
        delete c.nets[m[1]!];
      }
      return new Response(null, { status: 200 });
    }
    if (method === 'GET' && path === '/events') {
      if (!Array.isArray(this.events)) return this.json(this.events, { message: 'forbidden' });
      const q = (k: string) => Number(url.searchParams.get(k)) * 1000;
      const f = JSON.parse(url.searchParams.get('filters')!) as { event: string[]; label: string[] };
      const told = this.events.filter((e) => e.at >= q('since') && e.at <= q('until') && f.event.includes(e.action) && f.label.every((l) => l in e.labels));
      return new Response(told.map((e) => `${JSON.stringify({ Type: 'container', Action: e.action, Actor: { ID: e.container, Attributes: { ...e.labels, image: 'x' } }, time: Math.floor(e.at / 1000), timeNano: e.at * 1e6 })}\n`).join(''));
    }
    if (method === 'GET' && path === '/info') return this.runtimes ? this.json(200, { Runtimes: this.runtimes }) : this.json(403, { message: 'forbidden' });
    return this.json(404, { message: `fake docker: no route ${method} ${path}` });
  };

  private json(status: number, v: unknown): Response {
    return new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
  }
}

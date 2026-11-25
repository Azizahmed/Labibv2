/** VmdClient: speaks labib-vmd's JSON-RPC 2.0 (newline-delimited) over a Transport, and types its methods. */
import { spawn, type ChildProcess } from 'node:child_process';
import type {
  DoorAnswer, Driver, Frame, FramesOptions, Hello, InputOptions, Listing, RunOptions, RunResult, ScreenInfo, ShotOptions,
  ShotResult, VmInput, VmSettings, VmStatus, VmdEvents,
} from './types';
import { PROTOCOL_VERSION } from './types';

/** The one line size labib-vmd and this client both refuse to pass (the plugin framing's limit). */
export const MAX_LINE_BYTES = 1_048_576;

/** An error labib-vmd answered with. `kind` is its stable word for programs (`not_set_up`, `no_kvm`, `person_drives`, ...). */
export class VmdError extends Error {
  constructor(message: string, readonly code: number, readonly kind?: string, readonly data?: unknown) {
    super(message);
    this.name = 'VmdError';
  }
}

/** Where lines go and come from: labib-vmd's stdio, or an in-memory fake in tests. */
export interface Transport {
  /** one JSON message; the transport adds the newline */
  send(line: string): void;
  onLine(fn: (line: string) => void): void;
  /** the other side ended */
  onClose(fn: (info: { code: number | null; signal: string | null; stderr: string }) => void): void;
  /** ends the transport (stdin closed, the process left to exit) */
  end(): void;
  /** ends it now */
  kill(): void;
}

type Listener<K extends keyof VmdEvents> = (payload: VmdEvents[K]) => void;

/** Per-method wait (ms) before a request fails; 0 waits for ever. A set-up downloads 300 MB and installs a desktop. */
const TIMEOUTS: Record<string, number> = {
  setup: 0,
  start: 10 * 60_000,
  stop: 3 * 60_000,
  remove: 3 * 60_000,
  shutdown: 3 * 60_000,
  'screen.open': 90_000,
  run: 11 * 60_000,
  'files.copy_in': 30 * 60_000,
  'files.copy_out': 30 * 60_000,
};
const DEFAULT_TIMEOUT = 30_000;

interface Pending { resolve(v: unknown): void; reject(e: Error): void; timer?: ReturnType<typeof setTimeout>; method: string }

export class VmdClient {
  private next = 1;
  private pending = new Map<number, Pending>();
  private listeners = new Map<string, Set<(p: never) => void>>();
  private closed: Error | null = null;

  constructor(private transport: Transport, private opts: { timeoutMs?: number } = {}) {
    transport.onLine((line) => this.onLine(line));
    transport.onClose((info) => {
      const why = `labib-vmd ended (${info.signal ?? `code ${info.code}`})${info.stderr ? `: ${info.stderr.trim().split('\n').slice(-3).join(' | ')}` : ''}`;
      this.closed = new VmdError(why, -32099, 'closed');
      for (const [, p] of this.pending) { if (p.timer) clearTimeout(p.timer); p.reject(this.closed); }
      this.pending.clear();
      this.emit('close', info);
    });
  }

  /** Spawns labib-vmd (see `spawnTransport`) and says hello; fails when it speaks another protocol. */
  static async spawn(o: SpawnOptions): Promise<VmdClient> {
    const client = new VmdClient(spawnTransport(o));
    try {
      const hello = await client.hello();
      if (hello.protocol_version !== PROTOCOL_VERSION) throw new VmdError(`labib-vmd speaks protocol ${hello.protocol_version}, not ${PROTOCOL_VERSION}`, -32600, 'protocol');
    } catch (e) {
      client.transport.kill();
      throw e;
    }
    return client;
  }

  on<K extends keyof VmdEvents>(event: K, fn: Listener<K>): () => void {
    let set = this.listeners.get(event);
    if (!set) this.listeners.set(event, (set = new Set()));
    set.add(fn as (p: never) => void);
    return () => { set!.delete(fn as (p: never) => void); };
  }

  private emit<K extends keyof VmdEvents>(event: K, payload: VmdEvents[K]): void {
    for (const fn of this.listeners.get(event) ?? []) {
      try { (fn as Listener<K>)(payload); } catch { /* a listener's failure is not the protocol's */ }
    }
  }

  get isClosed(): boolean { return this.closed !== null; }

  private onLine(line: string): void {
    if (!line.trim()) return;
    let msg: { id?: unknown; method?: string; params?: unknown; result?: unknown; error?: { code: number; message: string; data?: { kind?: string } } };
    try { msg = JSON.parse(line); } catch { return; }
    if (typeof msg.method === 'string' && msg.id === undefined) {
      const event = msg.method === 'status.changed' ? 'status' : msg.method;
      this.emit(event as keyof VmdEvents, msg.params as never);
      return;
    }
    if (typeof msg.id !== 'number') return;
    const p = this.pending.get(msg.id);
    if (!p) return;
    this.pending.delete(msg.id);
    if (p.timer) clearTimeout(p.timer);
    if (msg.error) p.reject(new VmdError(msg.error.message, msg.error.code, msg.error.data?.kind, msg.error.data));
    else p.resolve(msg.result);
  }

  /** One request; the answer's `result`, or a VmdError. */
  request<T = unknown>(method: string, params: Record<string, unknown> = {}, timeoutMs?: number): Promise<T> {
    if (this.closed) return Promise.reject(this.closed);
    const id = this.next++;
    const wait = timeoutMs ?? this.opts.timeoutMs ?? TIMEOUTS[method] ?? DEFAULT_TIMEOUT;
    return new Promise<T>((resolve, reject) => {
      const p: Pending = { method, resolve: resolve as (v: unknown) => void, reject };
      if (wait > 0) p.timer = setTimeout(() => { this.pending.delete(id); reject(new VmdError(`${method} did not answer in ${Math.round(wait / 1000)} s`, -32098, 'timeout')); }, wait);
      this.pending.set(id, p);
      try { this.transport.send(JSON.stringify({ jsonrpc: '2.0', id, method, params })); }
      catch (e) { this.pending.delete(id); if (p.timer) clearTimeout(p.timer); reject(e instanceof Error ? e : new Error(String(e))); }
    });
  }

  // ---- the computer's life

  hello(): Promise<Hello> { return this.request('hello'); }
  status(): Promise<VmStatus> { return this.request('status'); }
  /** Sets the machine up (image download, disk, first boot, desktop); progress comes as `setup.progress` events. */
  async setup(): Promise<void> { await this.request('setup'); }
  async cancelSetup(): Promise<void> { await this.request('setup.cancel'); }
  async start(): Promise<void> { await this.request('start'); }
  async sleep(): Promise<void> { await this.request('sleep'); }
  async stop(): Promise<void> { await this.request('stop'); }
  async remove(): Promise<void> { await this.request('remove'); }
  getSettings(): Promise<VmSettings> { return this.request('settings.get'); }
  setSettings(change: Partial<VmSettings>): Promise<VmSettings> { return this.request('settings.set', change); }

  // ---- screens

  openScreen(screen: string): Promise<ScreenInfo> { return this.request('screen.open', { screen }); }
  async closeScreen(screen: string): Promise<void> { await this.request('screen.close', { screen }); }
  /** The newest picture; with `after`, only when it is newer than that sequence number (else `{unchanged: true}`). */
  shot(screen: string, o: ShotOptions & { after?: number } = {}): Promise<ShotResult> { return this.request('screen.shot', { screen, ...o }); }
  /** Pictures as notifications (`screen.frame` events) while they change; `unsubscribe` stops them. */
  async subscribeFrames(screen: string, o: FramesOptions = {}, onFrame?: (f: Frame) => void): Promise<() => Promise<void>> {
    const off = onFrame ? this.on('screen.frame', (f) => { if (f.screen === screen) onFrame(f); }) : () => undefined;
    try { await this.request('screen.frames', { screen, enable: true, ...o }); }
    catch (e) { off(); throw e; }
    return async () => { off(); await this.request('screen.frames', { screen, enable: false }).catch(() => undefined); };
  }
  async control(screen: string, driver: Driver): Promise<void> { await this.request('screen.control', { screen, driver }); }
  async input(screen: string, input: VmInput, o: InputOptions = {}): Promise<{ seq: number }> {
    return this.request('input', { screen, ...input, ...o });
  }

  // ---- commands and files

  run(command: string, o: RunOptions = {}): Promise<RunResult> {
    // the request waits for the command's own time (60 s by default) and a margin
    const timeout = ((o.timeout_s ?? 60) + 60) * 1000;
    return this.request('run', { command, ...o }, timeout);
  }
  listFiles(path: string): Promise<Listing> { return this.request('files.list', { path }); }
  /** At most 700 KiB inline (`truncated` says when more was there); use `copyOut` for a big file. */
  async readFile(path: string, max?: number): Promise<{ size: number; data: Buffer; truncated: boolean }> {
    const r = await this.request<{ size: number; data: string; truncated: boolean }>('files.read', { path, ...(max !== undefined ? { max } : {}) });
    return { size: r.size, data: Buffer.from(r.data, 'base64'), truncated: r.truncated };
  }
  async writeFile(path: string, data: Uint8Array | string): Promise<number> {
    const bytes = typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data);
    return (await this.request<{ size: number }>('files.write', { path, data: bytes.toString('base64') })).size;
  }
  /** Copies one of the person's files (absolute path) into the machine's /workspace. */
  async copyIn(from: string, to: string): Promise<number> { return (await this.request<{ size: number }>('files.copy_in', { from, to })).size; }
  /** Copies a file of /workspace to the person's computer (absolute path); `max` bytes at most (2 GiB by default). */
  async copyOut(from: string, to: string, max?: number): Promise<number> {
    return (await this.request<{ size: number }>('files.copy_out', { from, to, ...(max !== undefined ? { max } : {}) })).size;
  }

  // ---- the door

  /** Answers a `door.request` event: the machine reaches the host only when this says allow. */
  async decideDoor(id: number, answer: DoorAnswer): Promise<void> { await this.request('door.decide', { id, ...answer }); }

  /** Stops the machine and ends labib-vmd; resolves when it has ended (or after `graceMs`, when it is killed). */
  async close(graceMs = 10_000): Promise<void> {
    if (this.closed) return;
    const ended = new Promise<void>((resolve) => { this.on('close', () => resolve()); });
    try { await this.request('shutdown'); } catch { /* it may be gone already */ }
    this.transport.end();
    const timer = setTimeout(() => this.transport.kill(), graceMs);
    await ended;
    clearTimeout(timer);
  }
}

export interface SpawnOptions {
  /** the labib-vmd program (see `locateVmd`) */
  binary: string;
  /** Labib's data folder: the machine lives in `<dataDir>/computer/` */
  dataDir: string;
  /** the fake hypervisor: no machine boots (tests) */
  fake?: boolean;
  /** extra labib-vmd options (`--fake-boot-ms 50`, ...) */
  args?: string[];
  env?: Record<string, string | undefined>;
}

/** labib-vmd as a child process: JSON-RPC on its stdin and stdout, its stderr kept (the last 8 KiB) for an error. */
export function spawnTransport(o: SpawnOptions): Transport {
  const args = ['--data', o.dataDir, ...(o.fake ? ['--fake'] : []), ...(o.args ?? [])];
  const child: ChildProcess = spawn(o.binary, args, { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ...o.env } });
  let lineFn: (line: string) => void = () => undefined;
  let closeFn: (info: { code: number | null; signal: string | null; stderr: string }) => void = () => undefined;
  let buffered = '';
  let stderrTail = '';
  let spawnError: string | null = null;
  child.stdout!.setEncoding('utf8');
  child.stdout!.on('data', (chunk: string) => {
    buffered += chunk;
    let i: number;
    while ((i = buffered.indexOf('\n')) >= 0) {
      const line = buffered.slice(0, i);
      buffered = buffered.slice(i + 1);
      lineFn(line);
    }
    // a line that never ends is a program gone wrong, not a message
    if (buffered.length > 2 * MAX_LINE_BYTES) { buffered = ''; child.kill('SIGKILL'); }
  });
  child.stderr!.setEncoding('utf8');
  child.stderr!.on('data', (chunk: string) => { stderrTail = (stderrTail + chunk).slice(-8192); });
  child.stdin!.on('error', () => undefined);
  // a program that could not start gives 'error' and maybe no 'close'
  let ended = false;
  const finish = (code: number | null, signal: string | null): void => {
    if (ended) return;
    ended = true;
    closeFn({ code, signal, stderr: spawnError ?? stderrTail });
  };
  child.on('error', (e) => { spawnError = e.message; finish(null, null); });
  child.on('close', (code, signal) => finish(code, signal));
  return {
    send: (line) => { child.stdin!.write(line + '\n'); },
    onLine: (fn) => { lineFn = fn; },
    onClose: (fn) => { closeFn = fn; },
    end: () => { child.stdin!.end(); },
    kill: () => { child.kill('SIGKILL'); },
  };
}

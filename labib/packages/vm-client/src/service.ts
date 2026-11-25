/**
 * VmService: runs labib-vmd for the app (PLAN.md 7.2's `vmService`). It starts the sidecar on first use, starts it again
 * after it ends, answers the machine's door requests through the handler the app gives (fail closed: no handler, or a
 * handler that fails, is a no), hands out the `VmBackend` and the `ScreenSource`, and stops the machine on `dispose`.
 */
import { VmdClient, VmdError, type SpawnOptions } from './client';
import { locateVmd, locateVz, vmdCandidates, type LocateOptions } from './locate';
import { VmBackend, type VmBackendOptions } from './backend';
import { VmScreenSource } from './screenSource';
import type { DoorAnswer, DoorRequest, VmStatus, VmdEvents } from './types';

export type DoorHandler = (req: DoorRequest) => Promise<DoorAnswer | boolean> | DoorAnswer | boolean;

export interface VmServiceOptions {
  /** Labib's data folder (the machine is in `<dataDir>/computer/`) */
  dataDir: string;
  /** where to look for labib-vmd (see `locateVmd`) */
  locate?: LocateOptions;
  /** the fake hypervisor (tests, demos): no machine boots */
  fake?: boolean;
  /** extra labib-vmd options */
  args?: string[];
  env?: Record<string, string | undefined>;
  /** the person's yes or no for a door request (a card in the app); without one, every request is refused */
  onDoorRequest?: DoorHandler;
  /** replaces the process spawn (tests) */
  spawn?: (o: SpawnOptions) => Promise<VmdClient>;
  log?: (level: 'info' | 'warn', msg: string) => void;
}

const FORWARDED: Array<keyof VmdEvents> = ['status', 'setup.progress', 'door.request', 'screen.frame', 'screen.driver', 'screen.ended', 'close'];

export class VmService {
  private current: Promise<VmdClient> | null = null;
  /** the client `current` resolved to */
  private live: VmdClient | null = null;
  private listeners = new Map<string, Set<(p: never) => void>>();
  private disposed = false;

  constructor(private opts: VmServiceOptions) {}

  /** The running labib-vmd; starts it when it is not (or ended). Fails with kind `missing_binary` when it is not with this copy. */
  client(): Promise<VmdClient> {
    if (this.disposed) return Promise.reject(new VmdError('the computer service was disposed', -32099, 'closed'));
    if (!this.current) {
      const p = this.start();
      this.current = p;
      p.catch(() => { if (this.current === p) this.current = null; });
    }
    return this.current;
  }

  private async start(): Promise<VmdClient> {
    const binary = locateVmd(this.opts.locate);
    if (!binary && !this.opts.spawn) {
      throw new VmdError(`labib-vmd is not with this copy of Labib (looked in ${vmdCandidates(this.opts.locate).join(', ')})`, -32001, 'missing_binary');
    }
    // On a Mac, labib-vmd drives Virtualization.framework through labib-vz: say where it is (labib-vmd also looks beside
    // itself; an explicit LABIB_VZ from the app's own environment wins).
    const vz = locateVz(this.opts.locate);
    const env = vz && !this.opts.env?.LABIB_VZ ? { ...this.opts.env, LABIB_VZ: vz } : this.opts.env;
    const so: SpawnOptions = { binary: binary ?? '', dataDir: this.opts.dataDir, ...(this.opts.fake ? { fake: true } : {}), ...(this.opts.args ? { args: this.opts.args } : {}), ...(env ? { env } : {}) };
    const client = await (this.opts.spawn ? this.opts.spawn(so) : VmdClient.spawn(so));
    this.opts.log?.('info', `labib-vmd started${binary ? ` (${binary})` : ''}`);
    for (const event of FORWARDED) {
      client.on(event, ((payload: never) => this.forward(event, payload)) as never);
    }
    client.on('door.request', (req) => { void this.answerDoor(client, req); });
    client.on('close', (info) => {
      this.opts.log?.('warn', `labib-vmd ended (${info.signal ?? `code ${info.code}`})`);
      // the next use starts it again
      if (this.live === client) { this.live = null; this.current = null; }
    });
    this.live = client;
    return client;
  }

  private forward(event: string, payload: unknown): void {
    for (const fn of this.listeners.get(event) ?? []) {
      try { (fn as (p: unknown) => void)(payload); } catch { /* a listener's failure is not ours */ }
    }
  }

  /** Hears an event of whichever labib-vmd is running (it survives a restart). Returns the unsubscribe. */
  on<K extends keyof VmdEvents>(event: K, fn: (payload: VmdEvents[K]) => void): () => void {
    let set = this.listeners.get(event);
    if (!set) this.listeners.set(event, (set = new Set()));
    set.add(fn as (p: never) => void);
    return () => { set!.delete(fn as (p: never) => void); };
  }

  private async answerDoor(client: VmdClient, req: DoorRequest): Promise<void> {
    let answer: DoorAnswer = { allow: false, reason: 'nobody was there to ask' };
    const handler = this.opts.onDoorRequest;
    if (handler) {
      try {
        const r = await handler(req);
        answer = typeof r === 'boolean' ? { allow: r } : r;
      } catch {
        answer = { allow: false, reason: 'Labib could not ask' };
      }
    }
    try { await client.decideDoor(req.id, answer); }
    catch (e) { this.opts.log?.('warn', `door answer failed: ${e instanceof Error ? e.message : String(e)}`); }
  }

  /**
   * The computer's status for the app's pages. A labib-vmd that is missing or cannot start reads as `not_available`
   * (`missing_tool`), not as an error: the Settings page says why.
   */
  async status(): Promise<VmStatus> {
    try {
      return await (await this.client()).status();
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      return {
        status: 'not_available', set_up: false, hypervisor: 'none', reason: why, unavailable: 'missing_tool',
        settings: { on: true, cpus: 2, memory_mib: 4096, disk_gib: 32, sleep_after_min: 20 },
        plan: { image: '', image_bytes: 0, packages: [], hosts: [] }, screens: [],
      };
    }
  }

  /** The computer as AppuBot's computer-use backend (`CoreDeps.computerBackends`). */
  backend(o?: VmBackendOptions): VmBackend { return new VmBackend(() => this.client(), o); }

  /** The computer's screen for live view (`CoreDeps.liveScreen`). */
  screenSource(screen?: string): VmScreenSource { return new VmScreenSource(() => this.client(), screen); }

  /** Stops the machine and labib-vmd. The service cannot be used after. */
  async dispose(): Promise<void> {
    this.disposed = true;
    const p = this.current;
    this.current = null;
    if (!p) return;
    try { await (await p).close(); } catch { /* it ended already */ }
  }
}

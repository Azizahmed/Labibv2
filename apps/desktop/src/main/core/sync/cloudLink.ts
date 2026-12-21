/**
 * LABIB: the person's computer keeping their cloud computer's copy up to date (docs/SYNC-PLAN.md, Phase 2). The
 * computer drives: it opens its own connection to the cloud computer (the same end-to-end channel and pairing as the
 * window's, `cloudAccount.connection`), runs one round (peer.ts `syncWith`) and closes it again.
 *
 * When: often while the cloud computer is awake anyway (`awakeEveryMs`, when something changed on either side), and it
 * is woken only now and then to catch up (`asleepEveryMs`, and only with changes to bring). A round isn't a person using
 * it (gateway `onlineDevices`), so it still sleeps after its 15 idle minutes. Once more as Labib quits (`final`), if it
 * is awake: waking it takes longer than quitting may.
 */
import { WebSocket } from 'ws';
import { CLOUD_READY_TIMEOUT_MS, GatewayClient, cloudDirectUrl, directSession, pathOfUrl } from '@appubot/client';
import { fromBase64Url, type CloudConnection, type MethodName } from '@appubot/protocol';
import type { CoreCtx } from '../context';
import { errMsg } from '../util';
import type { Op } from './ops';
import { syncWith, type SyncPeer, type SyncReport } from './peer';
import type { SyncOps } from './syncOps';

export interface CloudSyncTiming {
  /** while the cloud computer is awake: a round this often when something changed */
  awakeEveryMs: number;
  /** while it is awake and nothing changed here: a round this often for what changed there */
  awakeQuietMs: number;
  /** while it sleeps: woken for a round this often, when something changed here */
  asleepEveryMs: number;
  /** how often whether a round is due is looked at */
  checkEveryMs: number;
}

export const DEFAULT_TIMING: CloudSyncTiming = {
  awakeEveryMs: 60_000,
  awakeQuietMs: 10 * 60_000,
  asleepEveryMs: 6 * 60 * 60_000,
  checkEveryMs: 30_000,
};

/** A connection to the cloud computer as a peer, closed when the round is over. */
export interface PeerLink { peer: SyncPeer; close(): void }
/** who this computer says it is on that connection */
export interface PeerDevice { name: string; version: string }
export type OpenPeer = (info: CloudConnection, device: PeerDevice) => Promise<PeerLink>;

export class CloudSyncLink {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running: Promise<SyncReport | null> | null = null;
  private lastRound = 0;
  /** the log's length and the files waited for at the end of the last round: what "something changed" is measured by */
  private lastSize = -1;
  private failures = 0;
  private nextTry = 0;

  constructor(
    private ctx: CoreCtx,
    private sync: SyncOps,
    private timing: CloudSyncTiming = DEFAULT_TIMING,
    private openPeer: OpenPeer = openCloudPeer,
    private now: () => number = Date.now,
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => { void this.maybeRound(); }, this.timing.checkEveryMs);
    this.timer.unref?.();
    void this.maybeRound();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** The cloud computer this computer is paired with, or null (not signed in, no cloud computer, or this is it). */
  private connection(): CloudConnection | null {
    try { return this.ctx.s.cloudAccount?.connection() ?? null; } catch { return null; }
  }

  /** `fresh`: read now (it may have gone to sleep since the last look, and a round would wake it) */
  private async cloudAwake(fresh = false): Promise<boolean> {
    try { return (await this.ctx.s.cloudAccount.status(fresh)).computer?.state === 'running'; } catch { return false; }
  }

  private changedHere(): boolean {
    return this.sync.oplog.size !== this.lastSize || this.sync.wanted().length > 0;
  }

  /** Whether a round is due now (see the top of this file). */
  async due(): Promise<boolean> {
    const t = this.now();
    if (t < this.nextTry || !this.connection()) return false;
    const since = t - this.lastRound;
    const changed = this.changedHere();
    if (changed && since >= this.timing.asleepEveryMs) return true;
    return since >= (changed ? this.timing.awakeEveryMs : this.timing.awakeQuietMs) && (await this.cloudAwake()) && (await this.cloudAwake(true));
  }

  private async maybeRound(): Promise<void> {
    if (this.running || !(await this.due())) return;
    await this.round('timer');
  }

  /** One round now (one already running is joined); null when there is no cloud computer to sync with or it failed. */
  round(reason: string): Promise<SyncReport | null> {
    if (this.running) return this.running;
    this.running = this.runRound(reason).finally(() => { this.running = null; });
    return this.running;
  }

  /** The last round as Labib quits, given at most `timeoutMs`. */
  async final(timeoutMs = 20_000): Promise<void> {
    if (!this.connection() || !this.changedHere()) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const last = async () => { if (this.running || (await this.cloudAwake(true))) await this.round('quit'); };
    await Promise.race([last(), new Promise((r) => { timer = setTimeout(r, timeoutMs); })]);
    clearTimeout(timer);
  }

  private async runRound(reason: string): Promise<SyncReport | null> {
    const info = this.connection();
    if (!info) return null;
    const started = this.now();
    let link: PeerLink | null = null;
    try {
      link = await this.openPeer(info, { name: this.ctx.deps.hostName, version: this.ctx.deps.version });
      const r = await syncWith(this.sync, link.peer);
      this.lastRound = this.now();
      this.lastSize = this.sync.oplog.size;
      this.failures = 0;
      this.nextTry = 0;
      if (r.sent || r.received || r.fetched || r.given || r.missingThere.length) {
        this.ctx.log.info(`sync: ${reason} round with the cloud computer in ${this.now() - started} ms: ${r.sent} changes sent, ${r.received} taken, ${r.fetched} files fetched, ${r.given} given${r.missingThere.length ? `, ${r.missingThere.length} files it doesn't have` : ''}`);
      }
      return r;
    } catch (e) {
      // tried again later, waiting longer each time (1, 2, 4… minutes, at most an hour)
      this.failures++;
      this.nextTry = this.now() + Math.min(60, 2 ** (this.failures - 1)) * 60_000;
      this.ctx.log.warn(`sync: ${reason} round with the cloud computer failed (${this.failures} in a row)`, errMsg(e));
      return null;
    } finally {
      link?.close();
    }
  }
}

/** This computer's own connection to the cloud computer: the window's pairing, its own socket. */
export async function openCloudPeer(info: CloudConnection, device: PeerDevice): Promise<PeerLink> {
  const macKey = fromBase64Url(info.key);
  if (!macKey || macKey.length !== 32) throw new Error('the cloud computer\'s key is missing');
  const session = directSession({ url: cloudDirectUrl(info.publicUrl), macKey, cloud: true, WebSocketImpl: WebSocket as never });
  const client = new GatewayClient({
    baseUrl: info.publicUrl,
    token: info.token,
    device: { id: info.deviceId, name: device.name, platform: 'desktop', appVersion: device.version },
    connectTimeoutMs: CLOUD_READY_TIMEOUT_MS + 10_000,
    callTimeoutMs: 120_000,
    openSocket: (u) => session.openSocket(pathOfUrl(u)),
  });
  const close = () => { client.close(); session.close(); };
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => { off(); reject(new Error('the cloud computer didn\'t answer')); }, CLOUD_READY_TIMEOUT_MS + 20_000);
      const off = client.onState((s, err) => {
        if (s === 'connected') { clearTimeout(timer); off(); resolve(); }
        else if (s === 'unauthorized' || s === 'incompatible' || s === 'closed') { clearTimeout(timer); off(); reject(new Error(err ?? s)); }
      });
      client.connect();
    });
  } catch (e) {
    close(); // a client left trying again would keep the cloud computer awake
    throw e;
  }
  return { peer: gatewayPeer(client), close };
}

/** A copy on the other end of a gateway connection, through its sync methods (handlers.ts). */
export function gatewayPeer(client: Pick<GatewayClient, 'call'>): SyncPeer {
  const call = <M extends MethodName>(m: M, p: unknown) => client.call(m, p as never);
  return {
    hello: () => call('sync.hello', {}),
    receive: async (ops) => call('sync.receive', { ops }),
    missing: async (vector, limit) => {
      const r = await call('sync.missing', { vector, limit });
      return { ops: r.ops as Op[], more: r.more };
    },
    wanted: () => call('sync.wanted', {}),
    blob: (sha, at, len) => call('sync.blob', { sha, at, len }),
    putBlob: (sha, at, total, data) => call('sync.putBlob', { sha, at, total, data }),
  };
}

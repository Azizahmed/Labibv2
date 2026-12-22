/**
 * LABIB: the person's computer keeping their cloud computer's copy up to date (docs/SYNC-PLAN.md, Phase 2). The
 * computer drives: it opens its own connection to the cloud computer (the same end-to-end channel and pairing as the
 * window's, `cloudAccount.connection`), runs one round (peer.ts `syncWith`) and closes it again.
 *
 * When: often while the cloud computer is awake anyway (`awakeEveryMs`, when something changed on either side), and it
 * is woken only now and then to catch up (`asleepEveryMs`, and only with changes to bring), or soon for what it has to
 * know to take over well (`soon`: a routine or goal made or changed, a chat channel connected). A round isn't a person using
 * it (gateway `onlineDevices`), so it still sleeps after its 15 idle minutes. Once more as Labib quits (`final`), if it
 * is awake: waking it takes longer than quitting may.
 *
 * The person's own cloud computer this computer isn't paired with yet is paired by itself (Phase 5): with one Labib there
 * is no second set of agents for the window to open and pair with. So is one that refused this computer (it made room for
 * another device, or was made new).
 *
 * With the home elsewhere (docs/HOME-DESIGN.md) what this computer holds is a copy to read: one round a day, which wakes
 * the cloud computer if need be, and no other. A move has rounds of its own (`own`, driven by sync/home.ts). With the
 * home in the cloud and a cloud computer that isn't the one last swapped with (made new: it holds nothing), the round is
 * due at once.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { workingClouds } from '@appubot/chat-core';
import { CLOUD_READY_TIMEOUT_MS, GatewayClient, cloudDirectUrl, directSession, pathOfUrl } from '@appubot/client';
import { fromBase64Url, type CloudConnection, type MethodName } from '@appubot/protocol';
import type { CoreCtx } from '../context';
import { writeFileAtomic } from '../store';
import { errMsg } from '../util';
import type { Op } from './ops';
import { syncWith, type SyncPeer, type SyncReport } from './peer';
import { SYNC_DIR, type SyncOps } from './syncOps';

export interface CloudSyncTiming {
  /** while the cloud computer is awake: a round this often when something changed */
  awakeEveryMs: number;
  /** while it is awake and nothing changed here: a round this often for what changed there */
  awakeQuietMs: number;
  /** while it sleeps: woken for a round this often, when something changed here */
  asleepEveryMs: number;
  /** after a change the cloud computer has to know soon: a round this long after the last of them, awake or not */
  soonAfterMs: number;
  /** how often whether a round is due is looked at */
  checkEveryMs: number;
}

export const DEFAULT_TIMING: CloudSyncTiming = {
  awakeEveryMs: 60_000,
  awakeQuietMs: 10 * 60_000,
  asleepEveryMs: 6 * 60 * 60_000,
  soonAfterMs: 20_000,
  checkEveryMs: 30_000,
};

/** A connection to the cloud computer as a peer, closed when the round is over. */
export interface PeerLink {
  peer: SyncPeer;
  close(): void;
  /** the phones the person removed on the cloud computer, by the id each paired as there */
  phonesRemoved?(): Promise<string[]>;
}
/** who this computer says it is on that connection */
export interface PeerDevice { name: string; version: string }
export type OpenPeer = (info: CloudConnection, device: PeerDevice) => Promise<PeerLink>;

/** the cloud computer doesn't know this computer any more */
export class PairingRefused extends Error {}

/** how often the copy of a home that is elsewhere is brought up to date */
export const HOME_COPY_EVERY_MS = 24 * 60 * 60_000;

/** what a move's own round adds: the peer as it is to be used, and more asked of it on the same connection */
export interface OwnRound { wrap?: (peer: SyncPeer) => SyncPeer; then?: (peer: SyncPeer) => Promise<void> }

export class CloudSyncLink {
  /** it refused this computer: paired again before the next round */
  private refused = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private running: Promise<SyncReport | null> | null = null;
  private lastRound = 0;
  /** the log's length and the files waited for at the end of the last round: what "something changed" is measured by */
  private lastSize = -1;
  /** the address of the cloud computer the last round was with: one made new has another */
  private with: string | undefined;
  private failures = 0;
  private lastTry = 0;
  private nextTry = 0;
  private lastError: unknown;
  /** why the copies haven't met yet (firstMerge.ts), for the app to say */
  waiting: 'busy' | 'cloud' | null = null;
  /** told after each round */
  onRound: (() => void) | null = null;
  /** when the last change the cloud computer has to know soon was made; null: it knows them all */
  private soonAt: number | null = null;
  /** routines and workflows sent, by `<collection>/<id>`, with when: not yet looked at for a run nobody made */
  private sent = new Map<string, number>();
  private readonly file: string;

  constructor(
    private ctx: CoreCtx,
    private sync: SyncOps,
    private timing: CloudSyncTiming = DEFAULT_TIMING,
    private openPeer: OpenPeer = openCloudPeer,
    private now: () => number = Date.now,
  ) {
    // kept over a restart, or every start of Labib would wake the cloud computer
    this.file = join(sync.dataDir, SYNC_DIR, 'round.json');
    try {
      const r = JSON.parse(readFileSync(this.file, 'utf8')) as { at?: number; size?: number; soonAt?: number | null; with?: string; sent?: Record<string, number> };
      this.sent = new Map(Object.entries(r.sent ?? {}));
      if (typeof r.with === 'string') this.with = r.with;
      if (typeof r.at === 'number' && r.at <= this.now()) this.lastRound = r.at;
      if (typeof r.size === 'number') this.lastSize = r.size;
      if (typeof r.soonAt === 'number') this.soonAt = r.soonAt;
    } catch { /* no round yet */ }
  }

  private keep(): void {
    try { writeFileAtomic(this.file, JSON.stringify({ at: this.lastRound, size: this.lastSize, soonAt: this.soonAt, ...(this.with ? { with: this.with } : {}), ...(this.sent.size ? { sent: Object.fromEntries(this.sent) } : {}) })); } catch (e) { this.ctx.log.warn('sync: could not note the last round', errMsg(e)); }
  }

  /**
   * What the other copy is given is noted as it goes: it may not have had these when their time came, while it told the
   * lease that everything due was run (a computer that was offline). Looked at once a round has brought back what it did
   * run (`services/routines.ts` `unheard`), unless this computer may run nothing now.
   */
  private noting(peer: SyncPeer): SyncPeer {
    return {
      ...peer,
      receive: (ops) => {
        const at = Date.now();
        let noted = false;
        for (const op of ops) if (op.c === 'routines' || op.c === 'workflows') { this.sent.set(`${op.c}/${op.k}`, at); noted = true; }
        if (noted) this.keep();
        return peer.receive(ops);
      },
    };
  }

  private madeNowhere(): void {
    const { home, routines, workflows } = this.ctx.s;
    if (!this.sent.size || home?.quiet) return;
    const of = (c: string) => new Map([...this.sent].filter(([k]) => k.startsWith(`${c}/`)).map(([k, at]) => [k.slice(c.length + 1), at]));
    routines?.unheard(of('routines'));
    workflows?.unheard(of('workflows'));
    this.sent.clear();
  }

  /** Something changed here the cloud computer has to know soon, asleep or not. */
  soon(): void {
    this.soonAt = this.now();
    this.keep();
  }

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

  /** where the account says the person's cloud computer is, as last read */
  private cloudUrl(): string | undefined {
    return this.ctx.s.cloudAccount?.current?.().computer?.computer?.publicUrl;
  }

  /** Signed in, with a cloud computer of their own that can work, and not paired with it yet. */
  private async toPair(): Promise<boolean> {
    if (!this.ctx.s.firstMerge) return false;
    try {
      const view = await this.ctx.s.cloudAccount.status();
      return view.signedIn && !view.paired && workingClouds(view).some((c) => !c.team);
    } catch { return false; }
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
    const home = this.ctx.s.home;
    // a move drives its own rounds, and nothing else goes while this computer is latched
    if (t < this.nextTry || home?.latched) return false;
    if (!this.connection()) return this.toPair();
    const since = t - this.lastRound;
    // the first merge is done as soon as it can be; a cloud computer that keeps refusing isn't woken every hour for it
    const merge = this.ctx.s.firstMerge;
    if (merge && !merge.done) return this.failures < 3 || t - this.lastTry >= this.timing.asleepEveryMs || this.cloudAwake();
    // LABIB: the daily copy, while the cloud computer can work; a plan that is over is the move back's (sync/home.ts)
    if (home?.known) {
      if (!(await this.cloudWorks())) return false;
      const url = this.cloudUrl();
      // the home is there and holds nothing of this copy's (made new, or it no longer knows this computer)
      if (home.where === 'cloud' && (this.refused || (!!url && url !== this.with))) return true;
      if (home.elsewhere) return since >= HOME_COPY_EVERY_MS;
    }
    const changed = this.changedHere();
    if (this.soonAt !== null && t - this.soonAt >= this.timing.soonAfterMs) return true;
    if (changed && since >= this.timing.asleepEveryMs) return true;
    return since >= (changed ? this.timing.awakeEveryMs : this.timing.awakeQuietMs) && (await this.cloudAwake()) && (await this.cloudAwake(true));
  }

  private async cloudWorks(): Promise<boolean> {
    try { return workingClouds(await this.ctx.s.cloudAccount.status()).some((c) => !c.team); } catch { return false; }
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

  /** A round of a move's own, after one already running: none joined. Throws when it didn't get through. */
  async own(o: OwnRound): Promise<SyncReport> {
    while (this.running) await this.running;
    this.lastError = undefined;
    this.running = this.runRound('move', o).finally(() => { this.running = null; });
    const r = await this.running;
    if (r) return r;
    throw this.lastError ?? new Error(this.waiting === 'busy' ? 'Agents are still working here' : 'The cloud computer couldn\u2019t be reached');
  }

  /** when the copies last swapped changes */
  get lastAt(): number | undefined { return this.lastRound || undefined; }

  /** The last round as Labib quits, given at most `timeoutMs`. */
  async final(timeoutMs = 20_000): Promise<void> {
    // (never the first one: a merge isn't begun with seconds to go; nor while the home is elsewhere: once a day)
    if (this.ctx.s.home?.elsewhere || this.ctx.s.home?.latched || !this.connection() || !this.changedHere() || (this.ctx.s.firstMerge && !this.ctx.s.firstMerge.done)) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const last = async () => { if (this.running || (await this.cloudAwake(true))) await this.round('quit'); };
    await Promise.race([last(), new Promise((r) => { timer = setTimeout(r, timeoutMs); })]);
    clearTimeout(timer);
  }

  private async runRound(reason: string, own?: OwnRound): Promise<SyncReport | null> {
    // a move pairs with a kept cloud computer too, which isn't one that works
    if (!this.connection() && !own && !(await this.toPair())) return null;
    const merge = this.ctx.s.firstMerge;
    if (merge && !merge.done && merge.busy()) return this.wait();
    const started = this.now();
    this.lastTry = started;
    const soonAt = this.soonAt;
    let link: PeerLink | null = null;
    try {
      const url = this.cloudUrl();
      // a cloud computer made new: the pairing kept here is the old one's
      const stale = !!url && !!this.with && url !== this.with && this.connection()?.publicUrl !== url;
      if (!this.connection() || this.refused || stale) await this.ctx.s.cloudAccount.pair();
      this.refused = false;
      const info = this.connection();
      if (!info) throw new Error('the cloud computer could not be paired with');
      link = await this.openPeer(info, { name: this.ctx.deps.hostName, version: this.ctx.deps.version });
      // (before the rest, which may fail; a cloud computer from before this has no such list)
      if (link.phonesRemoved) this.ctx.s.cloudAccount.phonesRemovedThere(await link.phonesRemoved().catch(() => []));
      const peer = this.noting(own?.wrap ? own.wrap(link.peer) : link.peer);
      if (merge && !(await merge.ready(peer))) return this.wait();
      const r = await syncWith(this.sync, peer);
      await own?.then?.(peer);
      this.waiting = null;
      this.lastRound = this.now();
      this.lastSize = this.sync.oplog.size;
      if (url) this.with = url;
      this.failures = 0;
      this.nextTry = 0;
      if (this.soonAt === soonAt) this.soonAt = null;
      try { this.madeNowhere(); } catch (e) { this.ctx.log.warn('sync: a missed run could not be started', errMsg(e)); }
      this.keep();
      if (r.sent || r.received || r.fetched || r.given || r.missingThere.length) {
        this.ctx.log.info(`sync: ${reason} round with the cloud computer in ${this.now() - started} ms: ${r.sent} changes sent, ${r.received} taken, ${r.fetched} files fetched, ${r.given} given${r.missingThere.length ? `, ${r.missingThere.length} files it doesn't have` : ''}`);
      }
      return r;
    } catch (e) {
      // tried again later, waiting longer each time (1, 2, 4… minutes, at most an hour)
      this.failures++;
      this.lastError = e;
      if (e instanceof PairingRefused) this.refused = true;
      if (merge && !merge.done) this.waiting = 'cloud';
      this.nextTry = this.now() + Math.min(60, 2 ** (this.failures - 1)) * 60_000;
      this.ctx.log.warn(`sync: ${reason} round with the cloud computer failed (${this.failures} in a row)`, errMsg(e));
      return null;
    } finally {
      link?.close();
      this.onRound?.();
    }
  }

  /** The first merge waits until nobody works here. */
  private wait(): null {
    this.waiting = 'busy';
    this.nextTry = this.now() + this.timing.awakeEveryMs;
    this.onRound?.();
    return null;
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
        else if (s === 'unauthorized' || s === 'incompatible' || s === 'closed') { clearTimeout(timer); off(); reject(s === 'unauthorized' ? new PairingRefused(err ?? s) : new Error(err ?? s)); }
      });
      client.connect();
    });
  } catch (e) {
    close(); // a client left trying again would keep the cloud computer awake
    throw e;
  }
  return { peer: gatewayPeer(client), close, phonesRemoved: () => client.call('sync.phonesRemoved', {}) };
}

/** A copy on the other end of a gateway connection, through its sync methods (handlers.ts). */
export function gatewayPeer(client: Pick<GatewayClient, 'call'>): SyncPeer {
  const call = <M extends MethodName>(m: M, p: unknown) => client.call(m, p as never);
  return {
    hello: () => call('sync.hello', {}),
    keys: async (keys) => (await call('sync.keys', { keys })).keys,
    receive: async (ops) => call('sync.receive', { ops }),
    missing: async (vector, limit) => {
      const r = await call('sync.missing', { vector, limit });
      return { ops: r.ops as Op[], more: r.more };
    },
    wanted: () => call('sync.wanted', {}),
    digest: () => call('sync.digest', {}),
    blob: (sha, at, len) => call('sync.blob', { sha, at, len }),
    putBlob: (sha, at, total, data) => call('sync.putBlob', { sha, at, total, data }),
  };
}

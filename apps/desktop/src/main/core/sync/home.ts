/**
 * LABIB: where the person's one Labib works, as their computer knows it (docs/HOME-DESIGN.md): in the cloud while they
 * subscribe, on their computer otherwise. The backend keeps it; this follows it, keeps the last word on disk, and makes
 * the moves.
 *
 * The last word (`sync/home.json`) is read as this is made, before anything starts here, and only another word changes
 * it: a backend that can't be asked, or an answer that names no home, changes nothing. It belongs to the account it was
 * said of. Signed out, it holds: the account signs in again and finds everything, and until then nothing runs that might
 * run in the cloud too. Another account signed in starts nothing by itself here while these are still the first one's
 * agents (they may be running in its cloud), but what the person does by hand works.
 *
 * A move is latched (`away`) while the two copies are compared and the backend is asked. An ask that got no answer
 * keeps the latch, over a restart too, until the backend says where the home is: it may have been moved.
 *
 * A computer that never merged holds none of the account's Labib, only its own: the word doesn't stop it, or show it as
 * moved, until its first merge (cloudLink.ts does that at once).
 *
 * An account with synced copies may have no home though its plan is over: someone who subscribed on a phone or in the
 * browser and never opened Labib on a computer. What their kept cloud computer holds comes down as any move back does,
 * and this computer, which goes on working meanwhile, is the home. An account without synced copies has no home.
 */
import { readFileSync } from 'node:fs';
import { statfs } from 'node:fs/promises';
import { join } from 'node:path';
import { CloudApiError } from '@appubot/client';
import { canWork, cloudPhase } from '@appubot/chat-core';
import type { CloudHome, CloudHomeRequest, CloudHomeResponse, CloudRunner, SyncStatus } from '@appubot/protocol';
import type { CoreCtx } from '../context';
import { writeFileAtomic } from '../store';
import { RpcError, errMsg, type Logger } from '../util';
import { digestOf, type Digest } from './digest';
import type { SyncPeer } from './peer';
import { atWork } from './switch';
import { SYNC_DIR, type SyncOps } from './syncOps';

export const HOME_TICK_MS = 30_000;
/** an ask that got no answer is looked into only this long after: by then it has arrived or never will */
export const HOME_GRACE_MS = 60_000;
/** rounds in one go before the next look goes on (this computer works meanwhile, so there may always be more) */
const ROUNDS = 5;
/** what a move leaves free where it writes */
const SPARE_BYTES = 200 * 1024 * 1024;

/** the person's own cloud computer: it works, its plan is over (kept), there is none, or it can't be told yet */
export type CloudStanding = 'works' | 'over' | 'none' | 'unknown';

/** not enough space where a move writes; `needs`: the bytes it has to bring */
export class NoRoom extends Error {
  constructor(public needs: number) { super('There isn’t enough space'); }
}

/** What `Home` asks of the rest of Labib (`coreWorld` here; a stand-in in tests). */
export interface HomeWorld {
  account(): { signedIn: boolean; id?: string };
  /** this computer's data is one with the signed-in account's (firstMerge.ts) */
  merged(): boolean;
  /** the signed-in account has one synced Labib, as it was last read: only such a one has a home to make */
  synced(): boolean;
  cloud(): Promise<CloudStanding>;
  /** asks the backend afresh; undefined: it can't be asked; null: it names no home */
  where(): Promise<CloudHome | null | undefined>;
  /** `POST /v1/home`; null: this backend has no homes */
  ask(req: CloudHomeRequest): Promise<CloudHomeResponse | null>;
  /** a cloud computer kept after its plan: open for the copy. False: not yet */
  openCopy(): Promise<boolean>;
  /** one round of this move's own; `quiet`: there was nothing to swap; `files`: a file's bytes moved. Throws when it didn't get through */
  round(): Promise<{ quiet: boolean; files?: boolean }>;
  /** one more round, then both digests: a mark of this copy as compared, or null when the two differ */
  check(): Promise<number | null>;
  /** the mark as this copy stands now */
  mark(): number;
  /** someone or something works here */
  busy(): boolean;
  /** nothing starts from here on, and the lease covers no more than the moment answered */
  hold(at?: number): Promise<number>;
  /** this computer goes on after all */
  release(): void;
  /** latched: what this computer carried is left for the home */
  latched(): Promise<void>;
  /** the home has moved: the lease as it is now */
  arrived(to: 'cloud' | 'computer', runner: CloudRunner | null): void;
  /** a move this copy took part in: each chat says so, at the backend's `since` */
  moved(to: 'cloud' | 'computer', at: number): void;
  work(): { nextDueAt: number | null; working: boolean };
}

interface Latch { to: 'cloud' | 'computer'; account?: string; covered: number; sent: number }
interface Kept { account?: string; home?: CloudHome; latch?: Latch }

type Move = NonNullable<SyncStatus['move']>;

export class Home {
  private kept: Kept = {};
  /** a move's latch before the backend is asked (after that it is in `kept`, on disk) */
  private latching: 'cloud' | 'computer' | null = null;
  private moving: Move | undefined;
  /** the person said this computer takes another's place */
  private yes = false;
  private failures = 0;
  private nextTry = 0;
  /** the backend has no such thing as a home */
  private unsupported = false;
  private running: Promise<void> | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private started = false;
  private stopped = false;
  private listeners = new Set<() => void>();
  private said: string;
  private readonly file: string;

  constructor(private o: { dir: string; copy: string; name: string; world: HomeWorld; log: Logger; now?: () => number }) {
    this.file = join(o.dir, SYNC_DIR, 'home.json');
    try {
      const k = JSON.parse(readFileSync(this.file, 'utf8')) as Kept;
      if (k && typeof k === 'object') this.kept = k;
    } catch { /* never moved */ }
    this.said = this.signature();
  }

  private now(): number { return this.o.now?.() ?? Date.now(); }

  private keep(): void {
    try { writeFileAtomic(this.file, JSON.stringify(this.kept), 0o600); } catch (e) { this.o.log.warn('home: could not note where Labib works', errMsg(e)); }
  }

  /* ------------------------------------------------------------------------------------------------ what holds now */

  private placeElsewhere(): boolean {
    const h = this.kept.home;
    return !!h && (h.where === 'cloud' || h.copy !== this.o.copy);
  }

  /** another account is signed in than the one the last word was said of */
  private otherAccount(): boolean {
    const a = this.o.world.account();
    return a.signedIn && !!a.id && !!this.kept.account && a.id !== this.kept.account;
  }

  /** the last word puts the home in another place than this computer, which is a copy of that Labib */
  get elsewhere(): boolean { return this.placeElsewhere() && !this.otherAccount() && this.o.world.merged(); }

  /** the home as it concerns this computer: none of another account's, nor before this computer is one of its copies */
  private shown(): CloudHome | undefined {
    const h = this.kept.home;
    if (!h || this.otherAccount()) return undefined;
    return this.o.world.merged() || (h.where === 'computer' && h.copy === this.o.copy) ? h : undefined;
  }

  /** the home is elsewhere: this computer starts no turn, routine, workflow or chat channel (`SystemService.cloudWorking`) */
  get away(): boolean { return this.latching !== null || !!this.kept.latch || this.elsewhere; }

  /**
   * Nothing starts by itself here: away, or these are still another account's agents, whose Labib works elsewhere. What
   * the signed-in person does by hand isn't held back by the second.
   */
  get quiet(): boolean { return this.away || (this.placeElsewhere() && this.otherAccount() && !this.o.world.merged()); }

  /** a move has this computer latched */
  get latched(): { covered?: number } | null { return this.kept.latch ? { covered: this.kept.latch.covered } : this.latching ? {} : null; }

  /** this account has a home: the old choices about where to run (Only in the cloud) are gone */
  get known(): boolean { return !!this.shown(); }

  /** where it is */
  get where(): CloudHome['where'] | undefined { return this.shown()?.where; }

  /** why nothing runs here, in one line */
  refusal(): RpcError {
    const h = this.kept.home;
    const why = this.latching || this.kept.latch ? 'Labib is moving. Try again in a moment.'
      : h?.where === 'computer' ? `Your Labib works on ${h.name ?? 'another computer'} now.` : 'Your Labib works in the cloud now.';
    return new RpcError('home_elsewhere', why);
  }

  /** a person or an API client asks this computer to run something */
  check(): void { if (this.away) throw this.refusal(); }

  status(): Pick<SyncStatus, 'home' | 'move'> {
    const h = this.shown();
    const mine = h?.where === 'computer' && h.copy === this.o.copy;
    return {
      ...(h ? { home: { where: h.where, here: mine && !this.away, ...(h.where === 'computer' && !mine && h.name ? { name: h.name } : {}) } } : {}),
      ...(this.moving ? { move: this.moving } : {}),
    };
  }

  onChange(fn: () => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  /** what the getters answer may have changed (the first merge is done) */
  look(): void {
    this.changed();
    this.kick();
  }

  private note(home: CloudHome): void {
    if (!this.o.world.merged()) return;
    try { this.o.world.moved(home.where, home.since); } catch (e) { this.o.log.warn('home: the chats couldn\u2019t be told of the move', errMsg(e)); }
  }

  private signature(): string { return JSON.stringify([this.away, this.quiet, this.known, this.status()]); }

  private changed(): void {
    const now = this.signature();
    if (now === this.said) return;
    this.said = now;
    for (const l of this.listeners) { try { l(); } catch (e) { this.o.log.warn('home: following it failed', errMsg(e)); } }
  }

  /* ---------------------------------------------------------------------------------------------- what is said */

  /**
   * The backend's word, from the account or the lease. None changes nothing: a home is never taken back, only moved.
   * `since` keeps an answer that was on its way before a move from undoing it.
   */
  heard(home: CloudHome | null | undefined, account: string | undefined = this.o.world.account().id): void {
    if (!home) return;
    const same = !account || !this.kept.account || account === this.kept.account;
    if (same && this.kept.home && home.since < this.kept.home.since) return;
    const latch = same ? this.kept.latch : undefined;
    const mine = (h: CloudHome) => h.where === 'computer' && h.copy === this.o.copy;
    const landed = !!latch && latch.to === home.where && (home.where === 'cloud' || mine(home));
    const was = same ? this.kept.home : undefined;
    // from here, or to here: another computer that only stays away saw no move of its own
    const moved = landed || (!!was && (was.where !== home.where || was.copy !== home.copy) && (mine(was) || mine(home)));
    const next: Kept = { ...(account ?? this.kept.account ? { account: account ?? this.kept.account } : {}), home, ...(latch && !landed ? { latch } : {}) };
    if (JSON.stringify(next) !== JSON.stringify(this.kept)) {
      if (!same || JSON.stringify(home) !== JSON.stringify(this.kept.home)) this.o.log.info(`home: ${home.where === 'cloud' ? 'the cloud' : home.copy === this.o.copy ? 'this computer' : 'another computer'}`);
      this.kept = next;
      this.keep();
    }
    if (landed) this.moving = undefined;
    if (moved) this.note(home);
    this.changed();
    // an ask whose answer was lost, learnt of here: the lease held for it is let go as for an answered one
    if (landed) this.o.world.arrived(home.where, null);
    this.kick();
  }

  /** signed in or out */
  accountChanged(): void {
    this.settle();
    this.moving = undefined;
    this.yes = false;
    this.failures = 0;
    this.nextTry = 0;
    this.changed();
    this.kick();
  }

  /** the data here has become another account's: the first one's word goes with its agents */
  private settle(): void {
    if (!this.otherAccount()) return;
    const latch = this.kept.latch;
    // a move of the first account's that may have happened: taken to have, until that account says otherwise
    if (latch) this.kept = { account: this.kept.account, home: latch.to === 'cloud' ? { where: 'cloud', since: 0 } : this.kept.home };
    if (this.o.world.merged()) this.kept = { account: this.o.world.account().id };
    this.keep();
    // the latch is gone, so is the hold made for it (what may not run here is `quiet`'s to say)
    if (latch) this.o.world.release();
  }

  /* ----------------------------------------------------------------------------------------------------- moving */

  start(): void {
    if (this.timer || this.stopped) return;
    this.started = true;
    this.timer = setInterval(() => { void this.tick(); }, HOME_TICK_MS);
    this.timer.unref?.();
    this.kick();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private kick(): void {
    if (this.started && !this.stopped) setImmediate(() => { void this.tick(); });
  }

  /** "Make this computer Labib's home" (`here`), or a failed move tried again now */
  again(here?: boolean): void {
    this.failures = 0;
    this.nextTry = 0;
    if (here && this.moving?.step === 'ask') {
      this.yes = true;
      this.moving = { to: this.moving.to, step: 'waiting' };
      this.changed();
    }
    this.kick();
  }

  /** one look at where things stand, and the next step of a move; one at a time */
  tick(): Promise<void> {
    this.running ??= this.step()
      .catch((e) => this.fail(e))
      .finally(() => { this.running = null; });
    return this.running;
  }

  private say(move: Move | undefined): void {
    this.moving = move;
    this.changed();
  }

  private unlatch(): void {
    if (!this.latching && !this.kept.latch) return;
    this.latching = null;
    if (this.kept.latch) { delete this.kept.latch; this.keep(); }
    this.o.world.release();
    this.changed();
  }

  private fail(e: unknown): void {
    const to = this.latching ?? this.kept.latch?.to ?? this.moving?.to ?? 'cloud';
    // one whose ask may have arrived stays latched
    if (!this.kept.latch) this.unlatch();
    this.failures++;
    this.nextTry = this.now() + Math.min(60, 2 ** (this.failures - 1)) * 60_000;
    this.o.log.warn(`home: the move to ${to === 'cloud' ? 'the cloud' : 'this computer'} didn't go through (${this.failures} in a row)`, errMsg(e));
    this.say(e instanceof NoRoom ? { to, step: 'room', needs: e.needs } : { to, step: 'failed', error: errMsg(e) });
  }

  private async step(): Promise<void> {
    if (this.stopped || this.unsupported) return;
    this.settle();
    if (!this.o.world.account().signedIn) { this.say(undefined); return; }
    if (this.kept.latch) { await this.resolve(this.kept.latch); return; }
    const cloud = await this.o.world.cloud();
    if (cloud === 'unknown' || this.stopped) return;
    const home = this.otherAccount() ? undefined : this.kept.home;
    const mine = home?.where === 'computer' && home.copy === this.o.copy;
    const other = home?.where === 'computer' && !mine;
    // these are another account's agents still: the first merge comes first (cloudLink.ts)
    if (this.placeElsewhere() && this.otherAccount()) { this.say(undefined); return; }
    const to = cloud === 'works' ? 'cloud' : 'computer';
    // never moved: an account without synced copies has no home to make; and after a plan's end there is something to
    // take only while its cloud computer is kept
    const nothing = !home && (!this.o.world.synced() || cloud === 'none');
    // already where it belongs
    if (nothing || (to === 'cloud' ? home?.where === 'cloud' : mine)) { this.yes = false; this.failures = 0; this.say(undefined); return; }
    // another computer's: only the person says this one takes its place (and so for a computer that holds no copy)
    if (!this.yes && (other || (cloud === 'none' && !this.o.world.merged()))) { this.say({ to, step: 'ask' }); return; }
    if (this.now() < this.nextTry) return;
    if (to === 'cloud') await this.moveUp(other);
    else await this.moveBack(cloud === 'over', other || this.yes);
  }

  /**
   * Rounds until there is nothing left to swap; false: still coming, the next look goes on. Something written all the time
   * (someone typing) never leaves a round with nothing: once no file moves any more, that is enough to latch, which stops
   * the writing, and the check after it has to find the two the same.
   */
  private async copy(to: Move['to']): Promise<boolean> {
    this.say({ to, step: 'copying' });
    let files = true;
    for (let i = 0; i < ROUNDS && !this.stopped; i++) {
      const r = await this.o.world.round();
      if (r.quiet) return !this.stopped;
      files = r.files ?? true;
    }
    return !this.stopped && !files;
  }

  private async moveUp(instead: boolean): Promise<void> {
    // the first merge waits until nobody works here, and isn't a failure meanwhile
    if (!this.o.world.merged() && this.o.world.busy()) { this.say({ to: 'cloud', step: 'waiting' }); return; }
    if (!(await this.copy('cloud'))) return;
    if (this.o.world.busy()) { this.say({ to: 'cloud', step: 'waiting' }); return; }
    const covered = await this.o.world.hold();
    this.latching = 'cloud';
    this.say({ to: 'cloud', step: 'checking' });
    await this.o.world.latched();
    if (this.stopped) return;
    // something came in as it latched
    if (this.o.world.busy()) { this.unlatch(); this.say({ to: 'cloud', step: 'waiting' }); return; }
    const mark = await this.o.world.check();
    if (mark === null) throw new Error('The cloud doesn’t hold everything yet');
    if (this.stopped) return;
    if (this.o.world.busy() || this.o.world.mark() !== mark) { this.unlatch(); this.say({ to: 'cloud', step: 'waiting' }); return; }
    await this.send('cloud', covered, instead);
  }

  private async moveBack(kept: boolean, instead: boolean): Promise<void> {
    // no cloud computer any more: the last copy is what there is
    if (kept) {
      // a computer that still works (it isn't away: no home yet, or it is still its own) isn't merged or compared while
      // someone does
      const atWork = () => !this.away && this.o.world.busy();
      this.say({ to: 'computer', step: 'waiting' });
      if (atWork()) return;
      if (!(await this.o.world.openCopy()) || this.stopped) return;
      if (!(await this.copy('computer'))) return;
      if (atWork()) { this.say({ to: 'computer', step: 'waiting' }); return; }
      this.say({ to: 'computer', step: 'checking' });
      if ((await this.o.world.check()) === null) throw new Error('This computer doesn’t hold everything yet');
      if (this.stopped) return;
    }
    // nothing was started here, so nothing is said to be covered
    await this.send('computer', 0, instead);
  }

  private async send(to: Move['to'], covered: number, instead: boolean): Promise<void> {
    const account = this.o.world.account().id;
    // on disk first: an ask that arrives after Labib has stopped must be found at the next start
    this.kept.latch = { to, ...(account ? { account } : {}), covered, sent: this.now() };
    writeFileAtomic(this.file, JSON.stringify(this.kept), 0o600);
    this.latching = null;
    this.changed();
    let res: CloudHomeResponse | null;
    try {
      res = await this.o.world.ask({ to, copy: this.o.copy, name: this.o.name.slice(0, 80), coveredTo: covered, ...this.o.world.work(), ...(instead ? { instead: true } : {}) });
    } catch (e) {
      // no answer (or one that says nothing of whether it was done): the latch stays
      if (e instanceof CloudApiError && (e.code === 'network' || e.code === 'bad_answer' || e.status >= 500)) {
        this.o.log.warn('home: no answer to the move; waiting to hear where Labib works', errMsg(e));
        this.say({ to, step: 'waiting' });
        return;
      }
      this.unlatch();
      // after a plan's end the cloud computer may still be finishing its last task: the move back waits for it
      const early = to === 'computer' && e instanceof CloudApiError && e.status === 409;
      if (!early) this.yes = false;
      // refused: another computer may have taken it first
      this.heard(await this.o.world.where().catch(() => undefined), account);
      if (!early) throw e;
      this.nextTry = this.now() + HOME_GRACE_MS;
      this.say({ to, step: 'waiting' });
      return;
    }
    if (!res) {
      this.unsupported = true;
      this.unlatch();
      this.say(undefined);
      return;
    }
    delete this.kept.latch;
    this.yes = false;
    this.failures = 0;
    this.nextTry = 0;
    this.moving = undefined;
    this.kept = { ...(account ? { account } : {}), home: res.home };
    this.keep();
    this.o.log.info(`home: moved to ${to === 'cloud' ? 'the cloud' : 'this computer'}`);
    this.note(res.home);
    this.changed();
    this.o.world.arrived(to, res.runner);
  }

  /** an ask that got no answer: where is the home now? */
  private async resolve(latch: Latch): Promise<void> {
    if (this.now() - latch.sent < HOME_GRACE_MS || this.now() < this.nextTry) { this.say({ to: latch.to, step: 'waiting' }); return; }
    const home = await this.o.world.where();
    if (home === undefined) { this.say({ to: latch.to, step: 'waiting' }); return; }
    if (home && home.where === latch.to && (home.where === 'cloud' || home.copy === this.o.copy)) {
      this.heard(home);
      // (older than the last word heard: `heard` left the latch)
      if (this.kept.latch) { delete this.kept.latch; this.keep(); this.o.world.arrived(latch.to, null); }
      this.say(undefined);
      return;
    }
    // it never arrived
    this.unlatch();
    this.heard(home);
    this.say(undefined);
  }
}

/* ------------------------------------------------------------------------------------------------ in this core */

/** the bytes of the files this copy waits for, by what its records say of them */
export function waitingBytes(sync: SyncOps, wanted: readonly string[] = sync.wanted()): number {
  const want = new Set(wanted);
  const sizes = new Map<string, number>();
  const note = (sha: unknown, size: unknown) => { if (typeof sha === 'string' && want.has(sha) && typeof size === 'number') sizes.set(sha, size); };
  for (const k of sync.state.keys('files')) { const f = sync.state.live('files', k)!; note(f.get('sha256'), f.get('size')); }
  for (const k of sync.state.keys('folder')) for (const v of sync.state.live('folder', k)!.values()) { const f = v as { sha256?: string; size?: number }; note(f.sha256, f.size); }
  return [...sizes.values()].reduce((n, s) => n + s, 0);
}

export function sameDigest(a: Digest, b: Digest): boolean {
  if (a.wanted || b.wanted) return false;
  const keys = Object.keys(a.collections);
  return keys.length === Object.keys(b.collections).length
    && keys.every((c) => a.collections[c]!.count === b.collections[c]?.count && a.collections[c]!.hash === b.collections[c]?.hash);
}

/** `Home`'s world in a running core: the account, the connection to the cloud computer, the lease, what works here. */
export function coreWorld(ctx: CoreCtx, sync: SyncOps, o: { free?: () => Promise<number> } = {}): HomeWorld {
  const { s } = ctx;
  const free = o.free ?? (async () => {
    const st = await (ctx.deps.statfs ?? statfs)(sync.dataDir);
    return Number(st.bavail) * Number(st.bsize);
  });

  const view = async () => {
    const v = s.cloudAccount.current();
    // the last run's copy says nothing of now
    return v.readAt && v.readAt >= ctx.startedAt && !v.error ? v : s.cloudAccount.status(true);
  };

  /** a round of the move's own, with room checked before the first file comes or goes */
  const round = async (then?: (peer: SyncPeer) => Promise<void>) => {
    const link = s.cloudSync;
    if (!link) throw new Error('Sync is off on this computer.');
    let looked = false;
    const r = await link.own({
      wrap: (peer) => ({
        ...peer,
        blob: async (sha, at, len) => {
          if (!looked) {
            looked = true;
            const needs = waitingBytes(sync);
            if (needs + SPARE_BYTES > (await free())) throw new NoRoom(needs);
          }
          return peer.blob(sha, at, len);
        },
        putBlob: async (sha, at, total, data) => {
          try { return await peer.putBlob(sha, at, total, data); } catch (e) {
            if (/ENOSPC|no space/i.test(errMsg(e))) throw new NoRoom(waitingBytes(sync, await peer.wanted().catch(() => [])) || total);
            throw e;
          }
        },
      }),
      ...(then ? { then } : {}),
    }).catch((e) => {
      // (this computer's disk filled as a file was written: said with how much there is to bring)
      if (!(e instanceof NoRoom) && /ENOSPC|no space/i.test(errMsg(e))) throw new NoRoom(waitingBytes(sync) || SPARE_BYTES);
      throw e;
    });
    return r;
  };

  /** the kept cloud computer was asked to open for the copy, and hasn't yet */
  let opening = false;

  /** the agents' folders read again: a file changed by hand is in no write of the store's */
  const scan = () => { for (const b of ctx.store.bots.get()) sync.scanAgent(b); };

  return {
    account: () => {
      const signedIn = !!s.cloudAccount?.signedInNow();
      const id = signedIn ? s.cloudAccount.accountId() : undefined;
      return { signedIn, ...(id ? { id } : {}) };
    },
    merged: () => !!s.firstMerge?.done,
    synced: () => s.cloudAccount.current().account?.sync === true,
    cloud: async () => {
      const v = await view();
      if (!v.signedIn || !v.readAt || v.error) return 'unknown';
      const state = v.computer?.state ?? 'none';
      const status = v.account?.status;
      const works = !!v.computer?.computer && canWork(cloudPhase(v));
      // paid: the computer works, or is on its way
      if (status === 'active' || status === 'cancelling' || status === 'past_due') return works ? 'works' : 'unknown';
      if (state === 'none' || state === 'deleted') return 'none';
      // a plan that ended is over at once, though the computer may run on to finish its last task
      if (state === 'on-hold' || state === 'export-only' || status === 'ended' || status === 'on_hold') return 'over';
      return works ? 'works' : 'unknown';
    },
    where: async () => {
      const since = Date.now();
      const v = await s.cloudAccount.refresh();
      return !v.signedIn || v.error || !v.readAt || v.readAt < since ? undefined : v.account?.home ?? null;
    },
    ask: (req) => s.cloudAccount.home(req),
    openCopy: async () => {
      const state = () => s.cloudAccount.current().computer?.copy?.state;
      if (state() === 'starting') await s.cloudAccount.status(true);
      // closed again after it was asked: the backend gave up. Said as a failed move (tried again later), not waited on
      if (opening && state() === 'closed') {
        opening = false;
        throw new Error(s.cloudAccount.current().computer?.message ?? 'The cloud computer couldn’t be opened this time');
      }
      if (state() !== 'starting' && state() !== 'ready') await s.cloudAccount.exportStart();
      opening = state() === 'starting';
      return state() === 'ready';
    },
    round: async () => {
      const r = await round();
      return { quiet: !r.sent && !r.received && !r.fetched && !r.given, files: !!(r.fetched || r.given) };
    },
    check: async () => {
      let same = false;
      let mark = 0;
      scan(); // (the other side reads its own as it answers: handlers.ts `sync.digest`)
      await round(async (peer) => {
        const theirs = await peer.digest();
        same = sameDigest(digestOf(sync), theirs);
        mark = sync.oplog.size;
      });
      return same ? mark : null;
    },
    mark: () => { scan(); sync.settle(); return sync.oplog.size; },
    busy: () => atWork(ctx) || s.chat.busyThreads() > 0,
    hold: async (at) => (s.runner ? s.runner.hold(at) : at ?? Date.now()),
    release: () => { s.runner?.release(); },
    latched: async () => {
      s.workflows.handOver();
      await s.channels.homeMoved();
    },
    arrived: (to, runner) => {
      // a run another copy had under way when its plan ended: nobody there goes on with it
      if (to === 'computer') s.workflows.orphaned();
      void (async () => {
        if (runner) await s.runner?.told(runner);
        s.runner?.release();
        // with nothing to share the lease with, nothing else says to catch up
        if (to === 'computer' && (!s.runner || s.runner.alone)) { s.routines.takeOver(null); s.workflows.takeOver(null); s.goals.takeOver(); s.groups.takeOver(); }
        else void s.runner?.tick();
      })().catch((e) => ctx.log.warn('home: taking up after the move failed', errMsg(e)));
    },
    moved: (to, at) => { s.chat.noteMove(to, at); },
    work: () => s.runner?.doing() ?? { nextDueAt: null, working: false },
  };
}

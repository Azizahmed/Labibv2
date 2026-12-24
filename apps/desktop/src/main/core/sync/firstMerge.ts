/**
 * LABIB: the first time a computer meets its cloud computer (docs/SYNC-PLAN.md, Phase 5). Until then each has a Labib of
 * its own; from then on there is one. Before the first swap of changes (the owner's decision, 2026-12-22):
 *
 * - both sets stay, on both (bothSets.ts);
 * - a cloud computer with only what Labib makes by itself takes this computer's.
 *
 * Until it is done this computer is no copy: it runs its own routines, takes no lease (runner.ts), and neither reads nor
 * writes the sealed shelf. It waits for a moment when nobody works here.
 *
 * Another account's data never mixes. Signed in later, its cloud computer's agents come and this computer's make way for
 * them, after a backup (mergeBackup.ts) they can be brought back from, and nothing of the first account's goes there:
 * passwords, keys and connections neither, nor tasks, notes, workflows and characters. It checks that nothing changed
 * during the backup. The same account's cloud computer made new: this computer's goes there again.
 */
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import type { Group, SyncStatus } from '@appubot/protocol';
import type { CoreCtx } from '../context';
import { writeFileAtomic } from '../store';
import { errMsg } from '../util';
import { STARTERS, apartChannels, changedBy, keepBeside, keepValues, planBoth, tidyBoth, type Tidy } from './bothSets';
import { bringBack, writeMergeBackup, type MergeBackup } from './mergeBackup';
import { OpState, type Op } from './ops';
import { PAGE, type SyncPeer } from './peer';
import { atWork } from './switch';
import { SYNC_DIR, officeManagerOf, type SyncChange, type SyncOps } from './syncOps';

/** Whether a copy holds only what Labib makes by itself: nobody ever wrote to it, hired, planned or grouped anything. */
export function untouched(state: OpState): boolean {
  const manager = officeManagerOf(state);
  const agents = state.entries('bots').filter(([k]) => k !== manager);
  if (agents.length > 1 || agents.some(([, b]) => !STARTERS.has(String(b.name)) || !!b.instructions)) return false;
  if (state.keys('routines').length || state.keys('groups').length) return false;
  return !state.keys('messages').some((k) => [...state.live('messages', k)!.values()].some((m) => (m as { role?: string }).role === 'user'));
}

/** Whether a copy holds something the person made themselves that isn't an agent's: it goes with nobody, so it is never lost unnoticed. */
const holdsWork = (state: OpState): boolean => ['tasks', 'notes', 'workflows', 'characters', 'dashboard'].some((c) => state.keys(c).some((k) => !k.startsWith('board:')));

interface Merged {
  /** the cloud computer's copy it is one Labib with */
  cloud: string;
  account?: string;
  at: number;
  kept: 'cloud' | 'computer' | 'both';
  backup?: { path: string; agents: number; groups: number };
  /** the person read what happened */
  seen?: boolean;
  broughtBack?: number;
  /**
   * Not whole yet: noted before the computer's agents go (another account's), so that a stop in the middle loses neither
   * the backup nor what is left to clear away. `before`: the note this one replaces, should nothing have happened yet.
   */
  joining?: { folders: string[]; groups: Group[]; before: Merged | null };
  /** both sets stayed, and what is left to do about it (bothSets.ts) */
  tidy?: Tidy;
  /** what the person may notice of that, by name */
  changed?: NonNullable<SyncStatus['merged']>['changed'];
}

export class FirstMerge {
  private readonly file: string;
  private rec: Merged | null = null;
  private returning: Promise<{ agents: number; failed: string[] }> | null = null;
  /** told when what `status` says changed */
  onChange: (() => void) | null = null;

  constructor(private ctx: CoreCtx, private sync: SyncOps, private now: () => number = Date.now) {
    this.file = join(sync.dataDir, SYNC_DIR, 'merged.json');
    try {
      const r = JSON.parse(readFileSync(this.file, 'utf8')) as Merged;
      if (typeof r.cloud === 'string') this.rec = r;
    } catch { /* not yet */ }
  }

  private account(): string | undefined { return this.ctx.s.cloudAccount?.accountId?.(); }
  private otherAccount(): boolean { const a = this.account(); return !!this.rec?.account && !!a && this.rec.account !== a; }

  /** this computer is one of the copies of the signed-in account's one Labib */
  get done(): boolean { return !!this.rec && !this.rec.joining && !this.otherAccount(); }

  /**
   * One of the copies, and nothing of the merge is left to do. Before that this computer's log may not have given way yet:
   * its secrets on the shelf would come back later as the newest, over the cloud computer's.
   */
  get whole(): boolean { return this.done && !this.rec?.tidy; }

  /** the cloud computer's copy this computer is one Labib with */
  get cloud(): string | undefined { return this.done ? this.rec?.cloud : undefined; }

  /** someone or something works here now: the agents aren't taken away under it */
  busy(): boolean {
    return atWork(this.ctx);
  }

  private note(m: Merged | null): void {
    this.rec = m;
    if (m) writeFileAtomic(this.file, JSON.stringify(m), 0o600); else rmSync(this.file, { force: true });
    this.onChange?.();
  }

  /**
   * A merge that was cut short (Labib stopped, or the disk failed) is finished; one that had not taken anything away yet
   * is forgotten, to begin again. Called when Labib starts, once the synced data and secrets stand (app.ts), and before
   * each round.
   */
  resume(): void {
    const rec = this.rec;
    if (rec?.joining) {
      // the log is the cloud computer's from the moment the replacement began
      if (this.sync.vector()[rec.cloud]) this.finish(this.sync.finishReplacing());
      else this.note(rec.joining.before);
    } else if (rec?.tidy && this.sync.vector()[rec.cloud] && !this.busy()) {
      // the cloud computer's came in before the stop: the rest needs nobody else
      try { this.tidy(); } catch (e) { this.ctx.log.warn('first merge: what is left of it could not be done', errMsg(e)); }
    }
  }

  /** Before each swap: true when the two may swap as they are; false when it has to wait for a quieter moment. */
  async ready(peer: SyncPeer): Promise<boolean> {
    this.resume();
    this.sync.settle();
    const { node, vector } = await peer.hello();
    if (!this.account()) await this.ctx.s.cloudAccount.status(true).catch(() => undefined);
    const account = this.account();
    if (!account) {
      if (this.done && this.rec!.cloud === node) return this.caughtUp(peer);
      throw new Error('whose cloud computer this is isn\'t known yet'); // two accounts must never be mixed
    }
    const base = { cloud: node, account, at: this.now() };
    if (this.done && this.rec!.cloud === node) return this.caughtUp(peer);
    // the two swapped before there was a first merge (sync's own test installs), or this note was lost
    if (!this.otherAccount() && this.sync.vector()[node] && vector[this.sync.node]) { this.note({ ...base, kept: 'both' }); return true; }

    const theirs = await everything(peer);
    const state = new OpState();
    for (const op of theirs) state.apply(op);
    const fresh = untouched(state);
    if (!this.otherAccount() && fresh) {
      this.sync.overrule(state);
      // before a word is sent: cut short, the rest goes with the next round, and never the other way round
      this.note({ ...base, kept: 'computer' });
      this.ctx.log.info('first merge: the cloud computer had no agents of its own; it takes this computer\'s');
      return true;
    }
    if (this.done) { this.note({ ...base, kept: 'both' }); return true; } // the same account's new cloud computer, used already
    return this.otherAccount() ? this.takeCloud(peer, theirs, state, base) : this.join(peer, theirs, state, base);
  }

  /** The same account's, used on both sides: both sets stay, on both (bothSets.ts). */
  private async join(peer: SyncPeer, theirs: readonly Op[], state: OpState, base: Pick<Merged, 'cloud' | 'account' | 'at'>): Promise<boolean> {
    const { s, store, log } = this.ctx;
    if (this.busy()) return false;
    this.sync.keyring?.add(await peer.keys([]));
    apartChannels(this.ctx, this.sync, state);
    this.sync.settle();
    const plan = planBoth(this.ctx, this.sync, state);
    // the sessions of chats that move to another agent, or go with one, end first (none is in a turn)
    for (const t of store.threads.list()) if (t.botId === plan.manager?.from || t.botId === plan.drop) await s.chat.closeThread(t.id).catch(() => undefined);
    if (this.busy()) return false;
    const changed = changedBy(this.ctx, this.sync, plan, keepValues(this.ctx, this.sync, state, plan));
    this.sync.settle();
    // from here on they are one: cut short, the rest is done from this note, never the other way round
    this.note({ ...base, kept: 'both', tidy: plan, ...(changed ? { changed } : {}) });
    this.takeIn(theirs, base.cloud);
    this.tidy();
    log.info('first merge: both sets of agents stay, on this computer and the cloud computer');
    return true;
  }

  /** Before an ordinary swap: what a merge cut short left to do, once the cloud computer's is all here. */
  private async caughtUp(peer: SyncPeer): Promise<boolean> {
    if (!this.rec?.tidy) return true;
    if (this.busy()) return false;
    this.sync.keyring?.add(await peer.keys([]));
    this.takeIn(await everything(peer), this.rec.cloud);
    this.tidy();
    return true;
  }

  /** The cloud computer's records come in. Until they have, this copy's log first yields where both have the same. */
  private takeIn(theirs: readonly Op[], cloud: string): void {
    if (!this.sync.vector()[cloud]) {
      const state = new OpState();
      for (const op of theirs) state.apply(op);
      keepBeside(this.sync, state);
      this.sync.yieldTo(state);
    }
    this.sync.receive(theirs, { strict: true });
  }

  private tidy(): void {
    const { tidy, ...rec } = this.rec!;
    this.sync.onApplied?.(tidyBoth(this.ctx, this.sync, tidy!));
    try { this.ctx.s.office?.follow?.(); } catch (e) { this.ctx.log.warn('first merge: the Office manager could not be set', errMsg(e)); }
    this.note(rec);
    this.ctx.s.shelf?.restart();
  }

  /** Another account's: its cloud computer's takes this computer's place, after a backup, and nothing of this one goes there. */
  private async takeCloud(peer: SyncPeer, theirs: readonly Op[], state: OpState, base: Pick<Merged, 'cloud' | 'account' | 'at'>): Promise<boolean> {
    const { s, store, log } = this.ctx;
    if (this.busy()) return false;
    const own = this.sync.officeManager();
    const goes = store.bots.get().filter((b) => !state.live('bots', b.id));
    const groups = [...store.groups.get()];
    let backup: MergeBackup | undefined;
    if (!untouched(this.sync.state) || holdsWork(this.sync.state)) {
      const size = this.sync.oplog.size;
      backup = await writeMergeBackup(this.ctx, goes, groups, { records: this.sync.keptAll(), switched: true });
      this.sync.settle();
      if (this.sync.oplog.size !== size || this.busy()) {
        rmSync(backup.path, { recursive: true, force: true });
        log.info('first merge: something changed here during the backup; trying again later');
        return false;
      }
    }
    const keys = await peer.keys([]);
    // their sessions end first (none is in a turn)
    const goingIds = new Set(goes.map((b) => b.id));
    for (const t of store.threads.list()) if (goingIds.has(t.botId) || t.source === 'group') await s.chat.closeThread(t.id).catch(() => undefined);
    if (this.busy()) { if (backup) rmSync(backup.path, { recursive: true, force: true }); return false; }

    this.note({
      ...base, kept: 'cloud', ...(backup ? { backup: { path: backup.path, agents: backup.agents, groups: backup.groups } } : {}),
      joining: { folders: this.foldersOf(goes, backup, own), groups, before: this.rec },
    });
    this.sync.keyring?.forget();
    this.sync.keyring?.add(keys);
    this.finish(this.sync.replaceWith(theirs, { secrets: 'replace' }));
    return true;
  }

  /** This computer's agents are the cloud's now: what the ones that went leave behind is cleared, and the app hears of it. */
  private finish(changes: SyncChange[]): void {
    const { s, store, log } = this.ctx;
    const { joining, ...rec } = this.rec!;
    for (const g of joining!.groups) s.groups.dropRoom(g);
    const used = new Set(store.bots.get().map((b) => resolve(b.workspace)));
    for (const dir of joining!.folders) {
      if (used.has(dir)) continue;
      try { rmSync(dir, { recursive: true, force: true }); } catch (e) { log.warn(`first merge: ${dir} could not be removed`, errMsg(e)); }
    }
    this.sync.onApplied?.(changes);
    try { s.office?.follow?.(true); } catch (e) { log.warn('first merge: the Office manager could not be set', errMsg(e)); }
    this.note(rec);
    s.shelf?.restart();
    log.info(`first merge: this computer has the cloud computer's agents now${rec.backup ? `; its own ${rec.backup.agents} are in ${rec.backup.path}` : ''}`);
  }

  /** The folders to clear: of the agents that go, where the backup has all of them. The Office manager's may serve other workspaces. */
  private foldersOf(goes: readonly { id: string; workspace: string }[], backup: MergeBackup | undefined, manager: string | undefined): string[] {
    const root = resolve(this.ctx.paths.botsRoot) + sep;
    return goes.filter((b) => backup?.whole.has(b.id) && b.id !== manager).map((b) => resolve(b.workspace)).filter((dir) => dir.startsWith(root));
  }

  /* ------------------------------------------------------------------------------------------ what the app shows */

  status(): SyncStatus['merged'] {
    if (!this.done || !this.rec) return undefined;
    const { at, kept, backup, seen, broughtBack, changed } = this.rec;
    return {
      at, kept, ...(seen ? { seen } : {}), ...(broughtBack ? { broughtBack } : {}), ...(changed ? { changed } : {}),
      ...(backup && existsSync(backup.path) ? { backup } : {}),
    };
  }

  seen(): void { if (this.rec && !this.rec.seen) this.note({ ...this.rec, seen: true }); }

  /** The agents that went, back beside the ones that are here. */
  bringBack(): Promise<{ agents: number; failed: string[] }> {
    const path = this.done ? this.rec?.backup?.path : undefined;
    if (!path || !existsSync(path)) return Promise.reject(new Error('There is no backup to bring agents back from.'));
    this.returning ??= bringBack(this.ctx, path)
      .then((r) => { if (this.rec && !r.failed.length) this.note({ ...this.rec, seen: true, broughtBack: this.now() }); return r; })
      .finally(() => { this.returning = null; });
    return this.returning;
  }
}

/** All the other copy's log builds. */
async function everything(peer: SyncPeer): Promise<Op[]> {
  const out: Op[] = [];
  const vector: Record<string, string> = {};
  for (;;) {
    const { ops, more } = await peer.missing(vector, PAGE);
    out.push(...ops);
    for (const op of ops) {
      const node = op.h.slice(op.h.lastIndexOf('-') + 1);
      if (!vector[node] || op.h > vector[node]!) vector[node] = op.h;
    }
    if (!more || !ops.length) return out;
  }
}

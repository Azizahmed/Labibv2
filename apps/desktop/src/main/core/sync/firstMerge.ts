/**
 * LABIB: the first time a computer meets its cloud computer (docs/SYNC-PLAN.md, Phase 5). Until then each has a Labib of
 * its own; from then on there is one. Swapping changes at once would mix two sets of agents, so before the first swap
 * one of the two is chosen (the owner's decision, 2026-12-21):
 *
 * - the cloud computer's agents stay, and this computer's make way for them, after a backup (mergeBackup.ts) they can be
 *   brought back from;
 * - unless the cloud computer has only what Labib makes by itself: then this computer's stay and go there.
 *
 * What is lost either way is agents and their chats, never what costs work to enter again: this computer's passwords, keys
 * and connections come along, and so do its tasks, notes, workflows (one whose agent goes is switched off) and characters
 * (dataSources.ts), and its files that belong to no chat. Chat channels don't: each answers as an agent that goes.
 *
 * Until it is done this computer is no copy: it runs its own routines, takes no lease (runner.ts), and neither reads nor
 * writes the sealed shelf. It waits for a moment when nobody works here, and checks that nothing changed during the backup.
 *
 * Another account signed in later: its agents come, and nothing of the first account's goes there. The same account's
 * cloud computer made new: this computer's goes there again.
 */
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import type { Group, SyncStatus } from '@appubot/protocol';
import type { CoreCtx } from '../context';
import { writeFileAtomic } from '../store';
import { errMsg } from '../util';
import { bringBack, writeMergeBackup, type MergeBackup } from './mergeBackup';
import { OpState, type Op } from './ops';
import { PAGE, type SyncPeer } from './peer';
import { SYNC_DIR, officeManagerOf, type SyncChange, type SyncOps } from './syncOps';

/** the agents Labib makes by itself, in either language (bots.ts `DEFAULT_BOT`, office-mcp `ASSISTANT_NAME`) */
const STARTERS: ReadonlySet<string> = new Set(['Labib', 'لبيب', 'Assistant', 'المساعد']);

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
   * Not whole yet: noted before the computer's agents go, so that a stop in the middle loses neither the backup nor what
   * is left to clear away. `before`: the note this one replaces, should nothing have happened yet.
   */
  joining?: { folders: string[]; groups: Group[]; before: Merged | null };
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

  /** the cloud computer's copy this computer is one Labib with */
  get cloud(): string | undefined { return this.done ? this.rec?.cloud : undefined; }

  /** someone or something works here now: the agents aren't taken away under it */
  busy(): boolean {
    return this.ctx.s.threads.list({ limit: 100_000 }).some((t) => t.status !== 'idle') || this.ctx.s.groups.list().some((g) => g.working.length > 0) || this.ctx.s.workflows.busy;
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
    const j = this.rec?.joining;
    if (!j) return;
    // the log is the cloud computer's from the moment the replacement began
    if (this.sync.vector()[this.rec!.cloud]) this.finish(this.sync.finishReplacing());
    else this.note(j.before);
  }

  /** Before each swap: true when the two may swap as they are; false when it has to wait for a quieter moment. */
  async ready(peer: SyncPeer): Promise<boolean> {
    this.resume();
    this.sync.settle();
    const { node, vector } = await peer.hello();
    if (!this.account()) await this.ctx.s.cloudAccount.status(true).catch(() => undefined);
    const account = this.account();
    if (!account) {
      if (this.done && this.rec!.cloud === node) return true;
      throw new Error('whose cloud computer this is isn\'t known yet'); // two accounts must never be mixed
    }
    const base = { cloud: node, account, at: this.now() };
    if (this.done && this.rec!.cloud === node) return true;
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
    return this.takeCloud(peer, theirs, state, base);
  }

  private async takeCloud(peer: SyncPeer, theirs: readonly Op[], state: OpState, base: Pick<Merged, 'cloud' | 'account' | 'at'>): Promise<boolean> {
    const { s, store, log } = this.ctx;
    if (this.busy()) return false;
    const switched = this.otherAccount();
    // Labib's own agent stays when the cloud computer has none (one from before, or that never had one)
    const own = this.sync.officeManager();
    const keepBot = !switched && own && !officeManagerOf(state) ? own : undefined;
    const goes = store.bots.get().filter((b) => b.id !== keepBot && !state.live('bots', b.id));
    const groups = [...store.groups.get()];
    let backup: MergeBackup | undefined;
    if (!untouched(this.sync.state) || (switched && holdsWork(this.sync.state))) {
      const size = this.sync.oplog.size;
      backup = await writeMergeBackup(this.ctx, goes, groups, { records: this.sync.keptAll(), switched });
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
    if (switched) this.sync.keyring?.forget();
    this.sync.keyring?.add(keys);
    this.finish(this.sync.replaceWith(theirs, { ...(keepBot ? { keepBot } : {}), secrets: switched ? 'replace' : 'merge' }));
    return true;
  }

  /** The computer's agents are the cloud's now: what the ones that went leave behind is cleared, and the app hears of it. */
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
    const { at, kept, backup, seen, broughtBack } = this.rec;
    return {
      at, kept, ...(seen ? { seen } : {}), ...(broughtBack ? { broughtBack } : {}),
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

/**
 * LABIB: swapping with the other copy (docs/SYNC-PLAN.md §3). One side drives (`syncWith`, the user's computer), the
 * other answers (`localPeer` over its SyncOps: what the cloud computer's gateway serves as `sync.*`). Each round:
 *
 *  1. both sides' waiting writes become operations, and each gets the other's keys for the sealed secrets;
 *  2. the driver sends what the other lacks (by the other's version vector), a page at a time;
 *  3. it takes what it lacks, a page at a time;
 *  4. it fetches the bytes of files it waits for, then sends the ones the other waits for, a piece at a time.
 *
 * A round cut short anywhere is safe to run again: operations already taken are skipped by stamp, and a file's
 * pieces start again from where they stopped.
 */
import { digestOf, type Digest } from './digest';
import type { KeyEntry } from './keyring';
import type { Op } from './ops';
import type { SyncOps } from './syncOps';

export interface SyncPeer {
  /** settles the peer's waiting writes; its copy id and version vector */
  hello(): Promise<{ node: string; vector: Record<string, string> }>;
  /** each side's keys for the synced secrets, before any of them (Phase 4) */
  keys(mine: KeyEntry[]): Promise<KeyEntry[]>;
  /** operations for the peer; how many were new, and its vector after */
  receive(ops: Op[]): Promise<{ applied: number; vector: Record<string, string> }>;
  /** operations the peer has that a copy with `vector` lacks */
  missing(vector: Record<string, string>, limit: number): Promise<{ ops: Op[]; more: boolean }>;
  /** the hashes of the files the peer waits for, those the other copy didn't have when asked among them */
  wanted(): Promise<string[]>;
  /** what the peer holds, in a few lines (digest.ts) */
  digest(): Promise<Digest>;
  /** a piece of a file the peer has */
  blob(sha: string, at: number, len: number): Promise<{ data: string; total: number } | null>;
  /** a piece of a file the peer waits for; `total` 0 of a file that isn't empty: this copy doesn't have it */
  putBlob(sha: string, at: number, total: number, data: string): Promise<{ done: boolean; next: number }>;
}

/** A SyncOps answering as a peer (the gateway's `sync.*` methods call these). */
export function localPeer(sync: SyncOps): SyncPeer {
  return {
    hello: async () => { sync.settle(); return { node: sync.node, vector: sync.vector() }; },
    keys: async (theirs) => sync.swapKeys(theirs),
    receive: async (ops) => ({ applied: sync.receive(ops), vector: sync.vector() }),
    missing: async (vector, limit) => sync.oplog.missing(vector, Math.max(1, Math.min(limit, PAGE_MAX))),
    wanted: async () => sync.awaited(),
    digest: async () => digestOf(sync),
    blob: async (sha, at, len) => sync.blobRead(sha, at, Math.max(1, Math.min(len, CHUNK_MAX))),
    putBlob: async (sha, at, total, data) => {
      if (total || data || sha === EMPTY) return sync.blobWrite(sha, at, total, data);
      sync.lose(sha);
      return { done: false, next: 0 };
    },
  };
}

/** the hash of an empty file */
const EMPTY = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

export const PAGE = 500;
export const PAGE_MAX = 2_000;
export const CHUNK = 512 * 1024;
export const CHUNK_MAX = 4 * 1024 * 1024;

export interface SyncReport { sent: number; received: number; fetched: number; given: number; missingThere: string[] }

/** One round with the peer (see the top of this file). */
export async function syncWith(local: SyncOps, peer: SyncPeer, o: { page?: number; chunk?: number } = {}): Promise<SyncReport> {
  const page = o.page ?? PAGE;
  const chunk = o.chunk ?? CHUNK;
  const report: SyncReport = { sent: 0, received: 0, fetched: 0, given: 0, missingThere: [] };
  local.settle();
  let theirs = (await peer.hello()).vector;
  // Phase 4: the keys first, so every sealed value that comes can be opened
  if (local.keyring) local.swapKeys(await peer.keys(local.keyring.all()));

  // what they lack
  for (;;) {
    const { ops, more } = local.oplog.missing(theirs, page);
    if (!ops.length) break;
    const r = await peer.receive(ops);
    report.sent += r.applied;
    theirs = r.vector;
    if (!more) break;
  }

  // what this copy lacks
  for (let guard = 0; guard < 100_000; guard++) {
    const { ops, more } = await peer.missing(local.vector(), page);
    if (!ops.length) break;
    const applied = local.receive(ops);
    report.received += applied;
    if (!more || !applied) break;
  }

  // files' bytes, both ways
  let failed: { e: unknown } | undefined;
  for (const sha of local.awaited()) {
    let at = 0;
    let restarts = 0;
    for (;;) {
      // one it has and can't read just now throws: waited for still, the other files go on, and the round fails at its end
      let piece: Awaited<ReturnType<SyncPeer['blob']>>;
      try { piece = await peer.blob(sha, at, chunk); } catch (e) { failed ??= { e }; break; }
      // it answered, and hasn't got them: nothing here waits for them until they are back (unreachable, it throws)
      if (!piece) { local.lose(sha); report.missingThere.push(sha); break; }
      const w = local.blobWrite(sha, at, piece.total, piece.data);
      if (w.done) { report.fetched++; break; }
      // damaged on the way: asked for again from the start, twice at most
      if (w.next === 0 && ++restarts > 2) break;
      if (w.next <= at && w.next !== 0) break;
      at = w.next;
    }
  }
  for (const sha of await peer.wanted()) {
    let at = 0;
    let restarts = 0;
    for (;;) {
      // (not readable just now: nothing is said, so the peer goes on waiting)
      let piece: ReturnType<SyncOps['blobRead']>;
      try { piece = local.blobRead(sha, at, chunk); } catch { break; }
      // said, so that the peer stops waiting for them
      if (!piece) { await peer.putBlob(sha, 0, 0, ''); break; }
      const w = await peer.putBlob(sha, at, piece.total, piece.data);
      if (w.done) { report.given++; break; }
      // damaged on the way: asked for again from the start, twice at most
      if (w.next === 0 && ++restarts > 2) break;
      if (w.next <= at && w.next !== 0) break;
      at = w.next;
    }
  }
  if (failed) throw failed.e;
  return report;
}

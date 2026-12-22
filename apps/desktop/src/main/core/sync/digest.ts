/**
 * LABIB: what a copy holds, in a few lines (docs/HOME-DESIGN.md, "The digest"), so a move can tell that both sides hold
 * the same before the home changes. A line per synced collection: how many records, and a hash over them with keys and
 * fields sorted, so the order their operations came in doesn't show. Made from the state the log builds, so no file is
 * read: a file is its content's hash.
 *
 * Left out, because a copy may differ there and lose nothing: what is one copy's own (`SyncOps.ownFields`), a record's
 * place in its list (`#` registers), what was deleted, when a file of a folder was last touched, and a message's `rev`.
 *
 * Also left out, so that the two differ: a record this copy's log has and this copy doesn't (`SyncOps.holds`).
 */
import { createHash } from 'node:crypto';
import type { Message } from '@appubot/protocol';
import type { FolderFile, SyncOps } from './syncOps';
import { syncedMessage } from './trackers';

export interface Digest {
  collections: Record<string, { count: number; hash: string }>;
  /** the files this copy still waits for */
  wanted: number;
}

const sorted = (_k: string, v: unknown): unknown => (v && typeof v === 'object' && !Array.isArray(v)
  ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, (v as Record<string, unknown>)[k]]))
  : v);

export function digestOf(sync: SyncOps): Digest {
  sync.settle();
  const collections: Digest['collections'] = {};
  for (const c of [...sync.state.colls.keys()].sort()) {
    const own = sync.ownFields(c);
    const hash = createHash('sha256');
    let count = 0;
    for (const k of sync.state.keys(c).sort()) {
      if (!sync.holds(c, k)) continue;
      const fields = [...sync.state.live(c, k)!]
        .filter(([f]) => c === 'folder' || c === 'memory' || c === 'messages' || (!f.startsWith('#') && !own.has(f)))
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([f, v]) => [f, c === 'folder' ? [(v as FolderFile).sha256, (v as FolderFile).size] : c === 'messages' ? syncedMessage(v as Message) : v]);
      hash.update(`${JSON.stringify([k, fields], sorted)}\n`);
      count++;
    }
    // one with nothing live is as good as none: a compacted log may not even name it
    if (count) collections[c] = { count, hash: hash.digest('base64') };
  }
  return { collections, wanted: sync.wanted().length + sync.unread() };
}

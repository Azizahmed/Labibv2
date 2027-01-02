/**
 * LABIB: a reconnect that sends only what changed (10x Win Hunt, `SNAPSHOT_PATCH_FEATURE`).
 *
 * The client keeps the last snapshot it was given, as it was given, under the id the hello named. When it comes back
 * without having missed anything it can't be replayed, the computer builds the whole snapshot as always, compares it
 * with what it remembers of that one (a hash per item: `marksOf`), and sends the difference (`diffSnapshot`). The client
 * puts the two together (`applySnapshotPatch`) and has the very snapshot it would have been sent.
 *
 * Nothing here knows what a field means or which event keeps it fresh: a value that changed without an event is still
 * a different value, and one this device may no longer see is not in the new snapshot, so not in the result either.
 */
import { z } from 'zod';

/** a stretch of the list the client has (`[from, count]`), or an item it doesn't have */
const PieceSchema = z.union([z.tuple([z.number().int().nonnegative(), z.number().int().positive()]), z.object({ item: z.unknown() })]);

export const SnapshotPatchSchema = z.object({
  /** the snapshot this is a difference to (the `snapshotId` the client named) */
  from: z.string().max(100),
  /** fields to replace whole */
  set: z.record(z.string(), z.unknown()).optional(),
  /** lists to put together, in order */
  lists: z.record(z.string(), z.array(PieceSchema)).optional(),
  /** fields that are no longer there */
  drop: z.array(z.string()).optional(),
});
export type SnapshotPatch = z.infer<typeof SnapshotPatchSchema>;

/** What the computer remembers of a snapshot it sent: each field's hash, a list's hash by hash. */
export type SnapshotMarks = ReadonlyMap<string, string | readonly string[]>;
type Hash = (json: string) => string;
type Fields = Record<string, unknown>;

const json = (v: unknown): string => JSON.stringify(v) ?? 'null';

export function marksOf(snapshot: object, hash: Hash): SnapshotMarks {
  const out = new Map<string, string | string[]>();
  for (const [k, v] of Object.entries(snapshot)) {
    if (v === undefined) continue; // JSON leaves it out
    out.set(k, Array.isArray(v) ? v.map((x) => hash(json(x))) : hash(json(v)));
  }
  return out;
}

/** What to send a client that has the snapshot `had` describes, so that it has `snapshot` (which `now` describes). */
export function diffSnapshot(from: string, had: SnapshotMarks, now: SnapshotMarks, snapshot: object): SnapshotPatch {
  const fields = snapshot as Fields;
  const set: Fields = {};
  const lists: NonNullable<SnapshotPatch['lists']> = {};
  for (const [k, mark] of now) {
    const before = had.get(k);
    if (typeof mark === 'string') { if (before !== mark) set[k] = fields[k]; continue; }
    if (before === undefined || typeof before === 'string') { set[k] = fields[k]; continue; }
    const pieces = piecesOf(before, mark, fields[k] as unknown[]);
    if (pieces) lists[k] = pieces;
  }
  const drop = [...had.keys()].filter((k) => !now.has(k));
  return { from, ...(Object.keys(set).length ? { set } : {}), ...(Object.keys(lists).length ? { lists } : {}), ...(drop.length ? { drop } : {}) };
}

/** `now` as stretches of `had` and new items; null when it is `had`, unchanged. */
function piecesOf(had: readonly string[], now: readonly string[], items: unknown[]): NonNullable<SnapshotPatch['lists']>[string] | null {
  if (had.length === now.length && had.every((h, i) => h === now[i])) return null;
  const at = new Map<string, number>();
  had.forEach((h, i) => { if (!at.has(h)) at.set(h, i); });
  const out: NonNullable<SnapshotPatch['lists']>[string] = [];
  let run: [number, number] | null = null;
  now.forEach((h, i) => {
    if (run && had[run[0] + run[1]] === h) { run[1] += 1; return; }
    const found = at.get(h);
    run = found === undefined ? null : [found, 1];
    out.push(run ?? { item: items[i] });
  });
  return out;
}

/** The snapshot the patch leads to, or null when it can't be made from `base` (the client then asks for a whole one). */
export function applySnapshotPatch<T extends object>(base: T, patch: SnapshotPatch): T | null {
  const out: Fields = { ...(base as Fields), ...patch.set };
  for (const k of patch.drop ?? []) delete out[k];
  for (const [k, pieces] of Object.entries(patch.lists ?? {})) {
    const had = (base as Fields)[k];
    if (!Array.isArray(had)) return null;
    const list: unknown[] = [];
    for (const p of pieces) {
      if (!Array.isArray(p)) { list.push(p.item); continue; }
      if (p[0] + p[1] > had.length) return null;
      for (let i = p[0]; i < p[0] + p[1]; i++) list.push(had[i]);
    }
    out[k] = list;
  }
  return out as T;
}

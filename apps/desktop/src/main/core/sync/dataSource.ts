/**
 * LABIB: how the synced log reads and writes what a service keeps for itself, outside the store's own files: tasks,
 * notes, workflows and their runs, group rooms, characters, reference files, what was learned, the dashboard
 * (docs/SYNC-PLAN.md; dataSources.ts has them all). Like the secrets' (secretSource.ts), but in the clear.
 */

import type { JsonFile } from '../store';

export type DataRecord = Record<string, unknown>;

export interface DataSource {
  /** everything the service keeps, by key */
  read(): Map<string, DataRecord>;
  /** one record as it is kept now */
  get(k: string): DataRecord | undefined;
  /** these records as they are to be kept now, whole (`undefined`: gone); nothing else changes */
  write(changed: ReadonlyMap<string, DataRecord | undefined>): void;
  /** told after each change the service makes itself: the record, or none for any of them */
  onWrite: ((k?: string) => void) | null;
  /** writes still waiting are made now */
  flush?(): void;
  /** records that are there but can't be read: they come back from the log where that has them, and are never taken for deleted */
  unreadable?(): Iterable<string>;
}

/** The first merge: how what this computer had and the cloud computer doesn't goes on (sync/firstMerge.ts). */
export interface Merging {
  /** the one agent of this computer's that stays, if any */
  keepBot?: string;
  /** whether an agent is here once the merge is done */
  hasBot: (id: string) => boolean;
}

export interface DataSpec {
  /** the collection in the log */
  c: string;
  source: DataSource;
  /** fields that are this copy's own (when it runs next here, that it works now) */
  local?: readonly string[];
  /** the key of a source that is one record */
  single?: string;
  /** each field is an entry of its own (a room's messages), told one by one */
  entries?: true;
  /**
   * A field two copies may both change while apart, that a person would miss: the latest change still wins, and the copy
   * whose own lost is told what it had, to keep it beside.
   */
  both?: { f: string; keep: (k: string, lost: unknown) => void };
  /** a record only this computer has, at the first merge: as it stays, or none; without this they go, as the agents do */
  joins?: (k: string, r: DataRecord, m: Merging) => DataRecord | undefined;
  /** a change the cloud computer has to know soon, asleep or not (a schedule made, changed or removed) */
  urgent?: (k: string, f: string | undefined, v: unknown, was: ReadonlyMap<string, unknown> | undefined) => boolean;
}

/** A value of a `both` field in the log: with a mark of the other copy's value it was made from. */
export interface Marked { v: unknown; prev?: string }
export const isMarked = (v: unknown): v is Marked => !!v && typeof v === 'object' && 'v' in v;

/**
 * A service's list kept in a file of its own, as records. A change is found by the items that aren't the same object any
 * more (these lists are never changed in place), so one step of a run doesn't mean looking through every run kept.
 */
export function listSource<T>(file: JsonFile<T[]>, o: {
  key: (x: T) => string;
  to: (x: T) => DataRecord;
  /** none: it doesn't read here, and what was there stays */
  from: (k: string, r: DataRecord) => T | undefined;
  /** the order the list is kept in, the same on every copy */
  order: (a: T, b: T) => number;
  /** told what was written from the other copy */
  written?: (changed: ReadonlyMap<string, T | undefined>) => void;
}): DataSource {
  let seen = new Map<string, T>();
  const source: DataSource = {
    onWrite: null,
    flush: () => file.flush(),
    read: () => { seen = new Map(file.get().map((x) => [o.key(x), x])); return new Map([...seen].map(([k, x]) => [k, o.to(x)])); },
    get: (k) => { const x = file.get().find((y) => o.key(y) === k); return x && o.to(x); },
    write: (changed) => {
      const next = new Map(file.get().map((x) => [o.key(x), x]));
      const done = new Map<string, T | undefined>();
      for (const [k, r] of changed) {
        const x = r && o.from(k, r);
        if (r && !x) continue;
        if (x) next.set(k, x); else next.delete(k);
        done.set(k, x);
      }
      file.set([...next.values()].sort(o.order));
      seen = next;
      file.flush();
      o.written?.(done);
    },
  };
  file.onWrite = (list) => {
    if (!source.onWrite) return;
    const now = new Map(list.map((x) => [o.key(x), x]));
    const was = seen;
    seen = now;
    for (const [k, x] of now) if (was.get(k) !== x) source.onWrite(k);
    for (const k of was.keys()) if (!now.has(k)) source.onWrite(k);
  };
  return source;
}

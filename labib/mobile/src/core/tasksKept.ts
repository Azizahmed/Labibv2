/**
 * My tasks as this phone last saw them on each computer, kept after the app is closed (the owner's decision,
 * 2026-12-06), so the Tasks tab shows the list at once at the next launch with the quiet "Updating…" while the computer
 * wakes and answers: the phone's own copy, like the desktop's sealed copy of a cloud computer (cloudCache).
 *
 * It is kept in the phone's secure store (iOS Keychain, Android Keystore: expo-secure-store), which holds small values:
 * the list is capped (`TASKS_KEPT_MAX` tasks, the open ones first) and written as JSON in ASCII (`\uXXXX` for Arabic) in
 * pieces of `TASKS_KEPT_PIECE` bytes, under one key per computer and piece, with a head written last that says how many
 * pieces and how long. A list that doesn't read back whole (the app stopped mid-write, a piece lost) reads as nothing.
 * It goes when the phone unpairs from or forgets that computer, and when the computer removed this phone.
 *
 * Pure but for the store it is handed (platform/storage.ts gives it SecureStore; the tests a Map).
 */
import type { Task } from '@appubot/protocol';

/** at most this many tasks are kept per computer */
export const TASKS_KEPT_MAX = 100;
/** a piece's size in bytes (ASCII): under SecureStore's 2048-byte warning */
export const TASKS_KEPT_PIECE = 1800;
/** at most this many pieces per computer (about 54 KB): a list bigger than that keeps fewer tasks */
export const TASKS_KEPT_PIECES_MAX = 30;

/** the store's key for a computer's head or one of its pieces (SecureStore keys: letters, digits, `.`, `-`, `_`) */
export const keptKey = (prefix: string, computerId: string, part: 'head' | number): string =>
  `${prefix}.${computerId.replace(/[^A-Za-z0-9._-]/g, '_')}.${part}`;
export const keptTasksKey = (computerId: string, part: 'head' | number): string => keptKey('labib.tasks.v1', computerId, part);

/** what the store needs: SecureStore's three calls */
export interface KeptStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

const OPEN = (t: Task) => t.status !== 'done';

/**
 * The tasks kept: every one while there are no more than `max`; otherwise the open ones before the done, each the most
 * recently changed first, in the list's own order.
 */
export function tasksToKeep(items: readonly Task[], max = TASKS_KEPT_MAX): Task[] {
  if (items.length <= max) return [...items];
  const chosen = new Set([...items].sort((a, b) => Number(OPEN(b)) - Number(OPEN(a)) || b.updatedAt - a.updatedAt).slice(0, max));
  return items.filter((t) => chosen.has(t));
}

/** JSON with every character past ASCII written `\uXXXX`, so its length is its size in bytes */
export const ascii = (s: string): string => s.replace(/[\u0080-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** The list as the pieces kept: capped in count, then in size (dropping from the end of `tasksToKeep`'s order). */
export function packTasks(items: readonly Task[]): string[] {
  let kept = tasksToKeep(items);
  const budget = TASKS_KEPT_PIECE * TASKS_KEPT_PIECES_MAX;
  let text = ascii(JSON.stringify(kept));
  while (text.length > budget && kept.length) {
    kept = tasksToKeep(kept, kept.length - Math.max(1, Math.ceil(kept.length * ((text.length - budget) / text.length))));
    text = ascii(JSON.stringify(kept));
  }
  return cutPieces(text);
}

/** An ASCII text in pieces the secure store takes. */
export function cutPieces(text: string): string[] {
  const pieces: string[] = [];
  for (let i = 0; i < text.length; i += TASKS_KEPT_PIECE) pieces.push(text.slice(i, i + TASKS_KEPT_PIECE));
  return pieces;
}

const head = (pieces: readonly string[]): string => `${pieces.length}:${pieces.reduce((n, p) => n + p.length, 0)}`;

/** What was kept back from its head and pieces, or null when it isn't whole. */
export function unpackPieces(headValue: string | null, pieces: readonly (string | null)[]): unknown {
  const m = headValue ? /^(\d+):(\d+)$/.exec(headValue) : null;
  if (!m || Number(m[1]) !== pieces.length || pieces.some((p) => p === null)) return null;
  const text = pieces.join('');
  if (text.length !== Number(m[2])) return null;
  try { return JSON.parse(text) as unknown; } catch { return null; }
}

/** The list back, or null when it isn't whole; a task that doesn't read (`parse`) is left out. */
export function unpackTasks(headValue: string | null, pieces: readonly (string | null)[], parse: (raw: unknown) => Task | null): Task[] | null {
  const raw = unpackPieces(headValue, pieces);
  return Array.isArray(raw) ? raw.map(parse).filter((t): t is Task => !!t) : null;
}

export interface Keeper<T, S = T> {
  /** what is kept for this computer, or null when nothing (or not whole) */
  load(computerId: string): Promise<T | null>;
  /** keep this for this computer (nothing is written when it is what is kept already) */
  save(computerId: string, value: S): Promise<void>;
  /** forget what is kept of this computer */
  clear(computerId: string): Promise<void>;
}
export type TasksKeeper = Keeper<Task[], readonly Task[]>;

export const tasksKeeper = (store: KeptStore, parse: (raw: unknown) => Task | null): TasksKeeper =>
  keeper<Task[], readonly Task[]>(store, keptTasksKey, packTasks, (h, pieces) => unpackTasks(h, pieces, parse));

/** A keeper over a store: one computer's reads and writes go one after another, in the order asked. */
export function keeper<T, S = T>(
  store: KeptStore, key: (computerId: string, part: 'head' | number) => string,
  pack: (value: S) => string[], unpack: (head: string | null, pieces: readonly (string | null)[]) => T | null,
): Keeper<T, S> {
  /** what this run last wrote or read for a computer: its pieces (null: known to hold nothing) */
  const known = new Map<string, string[] | null>();
  const queues = new Map<string, Promise<unknown>>();
  const queued = <T>(id: string, f: () => Promise<T>): Promise<T> => {
    const run = (queues.get(id) ?? Promise.resolve()).catch(() => undefined).then(f);
    queues.set(id, run);
    return run;
  };
  const piecesHeld = async (id: string): Promise<number> => {
    const k = known.get(id);
    if (k !== undefined) return k?.length ?? 0;
    const m = /^(\d+):/.exec((await store.get(key(id, 'head'))) ?? '');
    return m ? Math.min(Number(m[1]), TASKS_KEPT_PIECES_MAX) : 0;
  };

  return {
    load: (id) => queued(id, async () => {
      const h = await store.get(key(id, 'head'));
      const n = Number(/^(\d+):/.exec(h ?? '')?.[1] ?? 0);
      if (!h || n > TASKS_KEPT_PIECES_MAX) return null;
      const pieces = await Promise.all(Array.from({ length: n }, (_, i) => store.get(key(id, i))));
      const value = unpack(h, pieces);
      if (value !== null) known.set(id, pieces as string[]);
      return value;
    }),
    save: (id, value) => queued(id, async () => {
      const pieces = pack(value);
      const before = known.get(id);
      if (before && before.length === pieces.length && before.every((p, i) => p === pieces[i])) return;
      const held = await piecesHeld(id);
      for (let i = 0; i < pieces.length; i++) await store.set(key(id, i), pieces[i]!);
      await store.set(key(id, 'head'), head(pieces));
      for (let i = pieces.length; i < held; i++) await store.delete(key(id, i));
      known.set(id, pieces);
    }),
    clear: (id) => queued(id, async () => {
      const held = known.get(id) === undefined ? TASKS_KEPT_PIECES_MAX : await piecesHeld(id);
      await store.delete(key(id, 'head'));
      for (let i = 0; i < held; i++) await store.delete(key(id, i));
      known.set(id, null);
    }),
  };
}

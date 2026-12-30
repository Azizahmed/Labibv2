/**
 * A pack's files on this device: downloaded once, checked, unpacked and kept in the window's own database (the desktop
 * window is a file:// page, where the browser's Cache isn't available).
 */
import type { PackFile } from './packs';

const DB = 'labib-dictation';
const STORE = 'files';

/** where files are kept (a fake in the tests) */
export interface Shelf { get(key: string): Promise<Uint8Array | undefined>; put(key: string, bytes: Uint8Array): Promise<void>; keys(): Promise<string[]>; drop(key: string): Promise<void> }

const done = <T>(r: IDBRequest<T>): Promise<T> => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error ?? new Error('indexedDB')); });

export function browserShelf(): Shelf {
  let opened: Promise<IDBDatabase> | null = null;
  const db = (): Promise<IDBDatabase> => (opened ??= (() => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(STORE); };
    return done(r);
  })().catch((e: unknown) => { opened = null; throw e; }));
  const store = async (mode: IDBTransactionMode) => (await db()).transaction(STORE, mode).objectStore(STORE);
  return {
    get: async (key) => done((await store('readonly')).get(key) as IDBRequest<Uint8Array | undefined>),
    put: async (key, bytes) => { await done((await store('readwrite')).put(bytes, key)); },
    keys: async () => (await done((await store('readonly')).getAllKeys())).map(String),
    drop: async (key) => { await done((await store('readwrite')).delete(key)); },
  };
}

/** a file is kept under its fingerprint: a newer version is another file */
export const shelfKey = (f: PackFile): string => `${f.name}@${f.sha256.slice(0, 16)}`;

const hex = (b: ArrayBuffer): string => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

async function gunzip(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

async function download(f: PackFile, onBytes: (n: number) => void, get: typeof fetch): Promise<Uint8Array> {
  const res = await get(f.url);
  if (!res.ok || !res.body) throw new Error(`${f.name}: ${res.status}`);
  const all = new Uint8Array(f.bytes);
  let n = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done: over, value } = await reader.read();
    if (over) break;
    if (n + value.length > f.bytes) { void reader.cancel().catch(() => undefined); throw new Error(`${f.name}: larger than it should be`); }
    all.set(value, n);
    n += value.length;
    onBytes(n);
  }
  if (n !== f.bytes || hex(await crypto.subtle.digest('SHA-256', all)) !== f.sha256) throw new Error(`${f.name}: not the file that was expected`);
  return gunzip(all);
}

/** Whether every file is here already. */
export async function haveAll(files: readonly PackFile[], shelf: Shelf): Promise<boolean> {
  const keys = new Set(await shelf.keys());
  return files.every((f) => keys.has(shelfKey(f)));
}

/** The files' contents, downloading those that aren't here (`onProgress`: 0 to 1 over all of them). */
export async function fetchAll(files: readonly PackFile[], shelf: Shelf, onProgress: (p: number) => void = () => undefined, get: typeof fetch = (...a) => fetch(...a)): Promise<Uint8Array[]> {
  const total = files.reduce((n, f) => n + f.bytes, 0);
  const got = files.map(() => 0);
  return Promise.all(files.map(async (f, i) => {
    const kept = await shelf.get(shelfKey(f)).catch(() => undefined);
    if (kept) { got[i] = f.bytes; return kept; }
    const bytes = await download(f, (n) => { got[i] = n; onProgress(got.reduce((a, b) => a + b, 0) / total); }, get);
    // no room to keep it: it works this time, and is downloaded again the next
    await shelf.put(shelfKey(f), bytes).catch(() => undefined);
    return bytes;
  }));
}

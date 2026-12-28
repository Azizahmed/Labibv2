/**
 * LABIB: the SQLite databases agents keep (OpenCode's `opencode.db`, Copilot's), opened beside the running agent with
 * Node's own `node:sqlite`. Used by the login check here and by the core (usage, limits, clean-up).
 */
import { lchownSync, lstatSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';

type Sqlite = typeof import('node:sqlite');

let sqlite: Sqlite | null | undefined;
/** `node:sqlite`, or null where this Node has none. Loaded on first use: it only exists under the `node:` prefix. */
export function loadSqlite(): Sqlite | null {
  if (sqlite === undefined) {
    try { sqlite = (process.getBuiltinModule('node:sqlite') as Sqlite | undefined) ?? null; } catch { sqlite = null; }
  }
  return sqlite;
}

/**
 * LABIB: hands a database's side files (`-wal`, `-shm`) to the database's own user. On a cloud computer the core and the
 * agents are two users, and SQLite makes these files as whoever opens the database first, even only to read it.
 * OpenCode sets their mode at each start, which only their owner may do, so files the core left stopped it from starting
 * ("Standalone server exited before reporting readiness"). Nothing to do where both are one user (a person's computer).
 * The folder is the agents' to write, so only a plain file with one name is handed over: never a link to another file.
 */
export function returnSideFiles(path: string, fs: SideFileFs = { lstatSync, lchownSync }): void {
  let own: SideFileStat;
  try { own = fs.lstatSync(path); } catch { return; }
  if (!own.isFile()) return;
  for (const side of [`${path}-wal`, `${path}-shm`]) {
    try {
      const s = fs.lstatSync(side);
      if (s.uid !== own.uid && s.isFile() && s.nlink === 1) fs.lchownSync(side, own.uid, own.gid);
    } catch { /* none, or not ours to give */ }
  }
}
interface SideFileStat { uid: number; gid: number; nlink: number; isFile(): boolean }
export interface SideFileFs { lstatSync(path: string): SideFileStat; lchownSync(path: string, uid: number, gid: number): void }

/** LABIB: opens an agent's database; the side files are its user's from the first read (which makes them) on */
export function openAgentDb(path: string, options: { readOnly?: boolean; timeout?: number }): DatabaseSync {
  const s = loadSqlite();
  if (!s) throw new Error('This version of Node has no SQLite');
  const db = new s.DatabaseSync(path, options);
  try { db.prepare('SELECT 1 FROM sqlite_master LIMIT 1').get(); } catch { /* locked or no database: the caller's own read says so */ }
  returnSideFiles(path);
  return db;
}

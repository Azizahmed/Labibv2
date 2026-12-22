/**
 * `<dataDir>/knowledge.sqlite`, with Node's own `node:sqlite` (no native package: Electron 45 runs Node 24 with SQLite
 * 3.54, the cloud computer Node 22 with 3.46; both have FTS5, checked by test/store.test.ts and the report of
 * 2026-12-08).
 *
 * - `docs`: a file's text, kept **once per sha256**, whichever agents have the file, with its outline and counts.
 * - `chunks` and `chunks_fts`: its pieces and their index (contentless FTS5, `porter unicode61` over the words of
 *   normalize.ts `indexForm`, the heading path weighted above the text).
 * - `files`: one small row per agent and file (`bot_id`, `file_id`, the sha256, name, reference, pinned, status). A
 *   search joins it on the calling agent's id, so one agent never finds another's files.
 * When the last agent drops a file, its text, pieces and index rows go with it.
 */
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type { Chunk, Counts, OutlineItem, TextKind } from './chunk';

type Sqlite = typeof import('node:sqlite');

let sqlite: Sqlite | null | undefined;
/** `node:sqlite`, or null where this Node has none. Loaded on first use: it exists only under the `node:` prefix. */
export function loadSqlite(): Sqlite | null {
  if (sqlite === undefined) {
    try { sqlite = (process.getBuiltinModule('node:sqlite') as Sqlite | undefined) ?? null; } catch { sqlite = null; }
  }
  return sqlite;
}

/** the text a file gives this version of the readers; a newer one reads every file again */
export const READER_VERSION = 1;

export type FileStatus = 'indexing' | 'ready' | 'image_only' | 'too_large' | 'unsupported' | 'failed' | 'blocked';

export interface FileRow {
  botId: string; fileId: string; sha256: string; name: string; mimeType: string; size: number;
  addedAt: number; reference: boolean; pinned: boolean; status: FileStatus; reason?: string;
}
export interface DocRow { sha256: string; kind: TextKind; text: string; lines: number; outline: OutlineItem[]; counts: Counts; version: number }
export interface HitRow { chunkId: number; fileId: string; name: string; heading: string; startLine: number; endLine: number; body: string; rank: number }

const SCHEMA = `
CREATE TABLE IF NOT EXISTS docs (
  sha256 TEXT PRIMARY KEY, kind TEXT NOT NULL, text TEXT NOT NULL, lines INTEGER NOT NULL,
  outline TEXT NOT NULL, counts TEXT NOT NULL, via TEXT NOT NULL, version INTEGER NOT NULL, indexed_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS chunks (
  id INTEGER PRIMARY KEY, sha256 TEXT NOT NULL, ord INTEGER NOT NULL, heading TEXT NOT NULL,
  start_line INTEGER NOT NULL, end_line INTEGER NOT NULL, body TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS chunks_sha ON chunks(sha256, ord);
CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(head, words, content='', contentless_delete=1, tokenize='porter unicode61 remove_diacritics 2');
CREATE TABLE IF NOT EXISTS files (
  bot_id TEXT NOT NULL, file_id TEXT NOT NULL, sha256 TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL,
  added_at INTEGER NOT NULL, reference INTEGER NOT NULL, pinned INTEGER NOT NULL, status TEXT NOT NULL, reason TEXT,
  PRIMARY KEY (bot_id, file_id)
);
CREATE INDEX IF NOT EXISTS files_sha ON files(sha256);
`;

const row = (r: Record<string, SQLInputValue>): FileRow => ({
  botId: String(r.bot_id), fileId: String(r.file_id), sha256: String(r.sha256), name: String(r.name), mimeType: String(r.mime),
  size: Number(r.size), addedAt: Number(r.added_at), reference: !!r.reference, pinned: !!r.pinned, status: String(r.status) as FileStatus,
  ...(r.reason ? { reason: String(r.reason) } : {}),
});

export class KnowledgeStore {
  readonly db: DatabaseSync;

  constructor(path: string) {
    const s = loadSqlite();
    if (!s) throw new Error('This version of Node has no SQLite');
    this.db = new s.DatabaseSync(path, { timeout: 1000 });
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
    this.db.exec(SCHEMA);
  }

  close(): void { try { this.db.close(); } catch { /* already closed */ } }

  private tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try { const out = fn(); this.db.exec('COMMIT'); return out; } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }

  // ---- the agents' rows ----

  file(botId: string, fileId: string): FileRow | undefined {
    const r = this.db.prepare('SELECT * FROM files WHERE bot_id = ? AND file_id = ?').get(botId, fileId);
    return r ? row(r) : undefined;
  }
  files(botId: string): FileRow[] {
    return this.db.prepare('SELECT * FROM files WHERE bot_id = ? ORDER BY pinned DESC, added_at DESC').all(botId).map(row);
  }
  count(botId: string): number {
    return Number(this.db.prepare('SELECT COUNT(*) AS n FROM files WHERE bot_id = ?').get(botId)?.n ?? 0);
  }
  hasReferences(botId: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM files WHERE bot_id = ? AND reference = 1 LIMIT 1').get(botId);
  }
  all(): FileRow[] { return this.db.prepare('SELECT * FROM files').all().map(row); }
  /** an agent's row set whole, as another copy of Labib has it */
  set(f: FileRow): void {
    this.tx(() => {
      const was = this.file(f.botId, f.fileId);
      this.db.prepare('DELETE FROM files WHERE bot_id = ? AND file_id = ?').run(f.botId, f.fileId);
      this.put(f);
      if (was && was.sha256 !== f.sha256) this.dropIfUnused(was.sha256);
    });
  }
  bots(): string[] {
    return this.db.prepare('SELECT DISTINCT bot_id FROM files').all().map((r) => String(r.bot_id));
  }
  /** files waiting to be read, oldest first: one per sha256 */
  waiting(): FileRow[] {
    return this.db.prepare("SELECT * FROM files WHERE status = 'indexing' GROUP BY sha256 ORDER BY MIN(added_at)").all().map(row);
  }
  indexingCount(botId: string): number {
    return Number(this.db.prepare("SELECT COUNT(*) AS n FROM files WHERE bot_id = ? AND status = 'indexing'").get(botId)?.n ?? 0);
  }

  put(f: FileRow): void {
    this.db.prepare(`INSERT INTO files (bot_id, file_id, sha256, name, mime, size, added_at, reference, pinned, status, reason)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (bot_id, file_id) DO UPDATE SET reference = MAX(reference, excluded.reference), pinned = excluded.pinned OR pinned`)
      .run(f.botId, f.fileId, f.sha256, f.name, f.mimeType, f.size, f.addedAt, f.reference ? 1 : 0, f.pinned ? 1 : 0, f.status, f.reason ?? null);
  }
  setPinned(botId: string, fileId: string, pinned: boolean): void {
    this.db.prepare('UPDATE files SET pinned = ?, reference = CASE WHEN ? THEN 1 ELSE reference END WHERE bot_id = ? AND file_id = ?').run(pinned ? 1 : 0, pinned ? 1 : 0, botId, fileId);
  }
  /** every agent's row of one sha256 to this status */
  setStatus(sha256: string, status: FileStatus, reason?: string): void {
    this.db.prepare('UPDATE files SET status = ?, reason = ? WHERE sha256 = ?').run(status, reason ?? null, sha256);
  }
  setFileStatus(botId: string, fileId: string, status: FileStatus, reason?: string): void {
    this.db.prepare('UPDATE files SET status = ?, reason = ? WHERE bot_id = ? AND file_id = ?').run(status, reason ?? null, botId, fileId);
  }
  /** the bots that have this sha256 */
  botsOf(sha256: string): string[] {
    return this.db.prepare('SELECT DISTINCT bot_id FROM files WHERE sha256 = ?').all(sha256).map((r) => String(r.bot_id));
  }

  /** drops one agent's row; the text goes too when no agent has that file any more. Returns whether it did. */
  remove(botId: string, fileId: string): boolean {
    return this.tx(() => {
      const f = this.file(botId, fileId);
      if (!f) return false;
      this.db.prepare('DELETE FROM files WHERE bot_id = ? AND file_id = ?').run(botId, fileId);
      this.dropIfUnused(f.sha256);
      return true;
    });
  }
  /** drops every row of an agent (it was deleted) */
  removeBot(botId: string): void {
    this.tx(() => {
      const shas = this.db.prepare('SELECT DISTINCT sha256 FROM files WHERE bot_id = ?').all(botId).map((r) => String(r.sha256));
      this.db.prepare('DELETE FROM files WHERE bot_id = ?').run(botId);
      for (const s of shas) this.dropIfUnused(s);
    });
  }
  private dropIfUnused(sha256: string): void {
    if (this.db.prepare('SELECT 1 FROM files WHERE sha256 = ? LIMIT 1').get(sha256)) return;
    this.dropDoc(sha256);
  }
  private dropDoc(sha256: string): void {
    const ids = this.db.prepare('SELECT id FROM chunks WHERE sha256 = ?').all(sha256).map((r) => Number(r.id));
    const del = this.db.prepare('DELETE FROM chunks_fts WHERE rowid = ?');
    for (const id of ids) del.run(id);
    this.db.prepare('DELETE FROM chunks WHERE sha256 = ?').run(sha256);
    this.db.prepare('DELETE FROM docs WHERE sha256 = ?').run(sha256);
  }

  // ---- the shared text ----

  doc(sha256: string): DocRow | undefined {
    const r = this.db.prepare('SELECT * FROM docs WHERE sha256 = ?').get(sha256);
    if (!r) return undefined;
    return {
      sha256, kind: String(r.kind) as TextKind, text: String(r.text), lines: Number(r.lines), version: Number(r.version),
      outline: JSON.parse(String(r.outline)) as OutlineItem[], counts: JSON.parse(String(r.counts)) as Counts,
    };
  }
  hasDoc(sha256: string): boolean {
    return !!this.db.prepare('SELECT 1 FROM docs WHERE sha256 = ? AND version = ?').get(sha256, READER_VERSION);
  }
  counts(sha256: string): Counts | undefined {
    const r = this.db.prepare('SELECT counts FROM docs WHERE sha256 = ?').get(sha256);
    return r ? JSON.parse(String(r.counts)) as Counts : undefined;
  }
  /** a file's text and its index, in one go (a reading again replaces what was there) */
  putDoc(sha256: string, kind: TextKind, text: string, via: string, chunks: (Chunk & { words: string; head: string })[], outline: OutlineItem[], counts: Counts, now: number): void {
    this.tx(() => {
      this.dropDoc(sha256);
      this.db.prepare('INSERT INTO docs (sha256, kind, text, lines, outline, counts, via, version, indexed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(sha256, kind, text, counts.lines, JSON.stringify(outline), JSON.stringify(counts), via, READER_VERSION, now);
      const ins = this.db.prepare('INSERT INTO chunks (sha256, ord, heading, start_line, end_line, body) VALUES (?, ?, ?, ?, ?, ?)');
      const fts = this.db.prepare('INSERT INTO chunks_fts (rowid, head, words) VALUES (?, ?, ?)');
      chunks.forEach((c, i) => {
        const id = Number(ins.run(sha256, i, c.heading, c.startLine, c.endLine, c.text).lastInsertRowid);
        fts.run(id, c.head, c.words);
      });
    });
  }

  /**
   * The best pieces for an FTS5 query among one agent's ready files (or one of them), best first. A file kept twice
   * under two names counts once.
   */
  search(botId: string, match: string, o: { fileId?: string; limit: number }): HitRow[] {
    const params: SQLInputValue[] = [match, botId];
    let where = "f.bot_id = ? AND f.status = 'ready'";
    if (o.fileId) { where += ' AND f.file_id = ?'; params.push(o.fileId); }
    params.push(o.limit * 3);
    const rows = this.db.prepare(`
      SELECT c.id AS chunk_id, f.file_id, f.name, c.heading, c.start_line, c.end_line, c.body, h.rank AS rank
      FROM (SELECT rowid, bm25(chunks_fts, 3.0, 1.0) AS rank FROM chunks_fts WHERE chunks_fts MATCH ?) h
      JOIN chunks c ON c.id = h.rowid
      JOIN files f ON f.sha256 = c.sha256
      WHERE ${where}
      ORDER BY h.rank, f.pinned DESC, f.added_at DESC
      LIMIT ?`).all(...params);
    const seen = new Set<number>();
    const out: HitRow[] = [];
    for (const r of rows) {
      const id = Number(r.chunk_id);
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ chunkId: id, fileId: String(r.file_id), name: String(r.name), heading: String(r.heading), startLine: Number(r.start_line), endLine: Number(r.end_line), body: String(r.body), rank: Number(r.rank) });
      if (out.length >= o.limit) break;
    }
    return out;
  }
}

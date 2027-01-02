/**
 * Search across every chat (`search.messages`): a full-text index of the messages' text in
 * `<dataDir>/message-index.sqlite` (Node's own node:sqlite with FTS5, no native module). The thread files are the truth
 * and the index only follows them: new and finished messages go in a moment after they're written, a deleted chat's
 * rows go with it, and at start the chats changed since they were last indexed are (re)read in the background, newest
 * first, a few messages per turn of the event loop, so nothing waits on it. Deleting the database only costs a re-index.
 * LABIB: a chat counts as indexed only while its file on disk is the very one its rows were compared with (`indexed.file`,
 * its size and time); any write to its rows takes that away first, in the same transaction. So a crash, a restored
 * backup, a sync or an older Labib shows by itself, and then only what differs is written again.
 * The Library (`files.library`) reads the same index: each picture, clip and file a message carries is a row of its
 * own, so a page of them, filtered or not, is one indexed read however long the chats are.
 */
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { DatabaseSync, StatementSync } from 'node:sqlite';
import { fileKind, libraryType, messageRawText } from '@appubot/chat-core';
import { ANY_BOT, stripMarkdown, type FileAttachment, type LibraryItem, type LibraryFilter, type LibraryKind, type LibraryType, type Message, type MessageSearchHit, type Thread } from '@appubot/protocol';
import type { CoreCtx } from '../context';
import { isVoiceFile, type FileRecord } from '../store';
import type { LiveFolders } from './libraryFolders';
import { loadSqlite } from './usageSqlite';
import { errMsg, RpcError } from '../util';

/** bumped when the tables or what goes in them change: an index of another version is dropped and built again */
const VERSION = '5';
/** the background pass starts this long after launch, so it stays out of the app's start */
const START_DELAY_MS = 20_000;
/** new messages go in this long after they're written (a burst of them in one write) */
const FLUSH_MS = 1_500;
/** LABIB: a chat whose file was written is compared with its rows once nothing was written for this long */
const SETTLE_MS = 3_000;
/** LABIB: messages written to the index in one go, and at most this much text: what the app waits for at a time */
const STEP_MESSAGES = 50;
const STEP_TEXT = 50_000;
/** a message's text past this isn't searched */
const TEXT_MAX = 20_000;
/** words of a query searched (the rest are dropped) */
const WORDS_MAX = 12;
/** a shared file's words searched in the Library: its name, its caption and this much of its message */
const SHARED_TEXT_MAX = 300;
/** how long a stored file's being on disk (or not) is trusted before it is checked again */
const ON_DISK_MS = 30_000;
/** rows read at a time while a Library page fills (rows of deleted chats or removed files are skipped) */
const SHARED_BATCH = 200;
const MARK_ON = '\u0001';
const MARK_OFF = '\u0002';

/** The FTS5 query for what the person typed: every word, or a word starting with it; null for no words. */
export function ftsQuery(query: string): string | null {
  const words = query.normalize('NFC').split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean).slice(0, WORDS_MAX);
  return words.length ? words.map((w) => `"${w}"*`).join(' ') : null;
}

/** FTS5's snippet with its marks taken out: the text on one line, and where the marks were. */
export function parseSnippet(marked: string): { snippet: string; ranges: { start: number; end: number }[] } {
  let snippet = '';
  const ranges: { start: number; end: number }[] = [];
  let open = -1;
  for (const ch of marked.replace(/\s+/g, ' ').trim()) {
    if (ch === MARK_ON) open = snippet.length;
    else if (ch === MARK_OFF) { if (open >= 0 && snippet.length > open) ranges.push({ start: open, end: snippet.length }); open = -1; }
    else snippet += ch;
  }
  return { snippet, ranges };
}

/** LABIB: a chat's line in `indexed`: the file its rows were last compared with ('' for none since they changed), the archived pieces they hold, and how many rows those make */
interface Held { file: string; bot: string; pieces: string[]; rest: number }
/** LABIB: lets everything else waiting on the event loop go first */
const breathe = () => new Promise<void>((r) => setImmediate(r));

const searchable = (t: Pick<Thread, 'source'> | undefined): t is Thread => !!t && t.source !== 'group';

/**
 * A file a message carries, as the Library keeps it: `fileId` when the computer keeps it as a file, `link` for a file
 * on the web the message links to. `k`: which of its part's links (0 for a part's own file).
 */
export interface SharedPart {
  n: number;
  k: number;
  kind: LibraryKind;
  type: LibraryType;
  /** what a search looks in, lower case */
  words: string;
  fileId?: string;
  file?: FileAttachment;
  picture?: { mimeType: string };
  link?: { url: string; name: string };
}

/** a link's file kind by the ending of its path: only these count as files a message shares */
const LINK_KINDS: Record<string, LibraryKind> = Object.fromEntries([
  ...['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'heic'].map((e) => [e, 'image']),
  ...['mp4', 'mov', 'm4v', 'webm'].map((e) => [e, 'video']),
  ...['mp3', 'm4a', 'wav', 'ogg', 'oga', 'opus', 'flac', 'aac'].map((e) => [e, 'audio']),
  ...['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'csv', 'tsv', 'rtf', 'odt', 'ods', 'odp', 'key', 'pages', 'numbers', 'epub', 'zip', 'txt', 'md', 'json'].map((e) => [e, 'file']),
] as [string, LibraryKind][]);
/** links a part shares, at most */
const LINKS_MAX = 20;
/** `[label](url)`, `![alt](url)`, or a bare address */
const LINK = /!?\[([^\]\n]*)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>()\]"'`]+)/g;

/** The files a text links to (a PDF, a picture, a clip on the web), each once, with its label or its file name. */
export function linkedFiles(text: string): { url: string; name: string; kind: LibraryKind }[] {
  const out: { url: string; name: string; kind: LibraryKind }[] = [];
  const seen = new Set<string>();
  for (const m of text.matchAll(LINK)) {
    const raw = (m[2] ?? m[3] ?? '').replace(/[.,;:!?]+$/, '');
    let u: URL;
    try { u = new URL(raw); } catch { continue; }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') continue;
    const file = u.pathname.split('/').pop() ?? '';
    const kind = LINK_KINDS[/\.([a-z0-9]{1,8})$/i.exec(file)?.[1]?.toLowerCase() ?? ''];
    if (!kind || seen.has(u.href)) continue;
    seen.add(u.href);
    let name = file;
    try { name = decodeURIComponent(file); } catch { /* as it is */ }
    const label = m[1]?.trim();
    out.push({ url: u.href, name: label && !/^https?:/i.test(label) ? label : name, kind });
    if (out.length >= LINKS_MAX) break;
  }
  return out;
}

const FILE_URL = /^\/files\/([^/?#]+)/;
const libraryKind = (f: Pick<FileAttachment, 'name' | 'mimeType'>): LibraryKind => {
  const k = fileKind(f);
  return k === 'page' ? 'file' : k;
};

/**
 * The pictures, clips and files in a message: its attachments, its pictures (kept as a file, `/files/<id>`, or in the
 * message itself), the person's voice messages, and the files its words link to on the web (a PDF, a picture). A
 * read-aloud reply, a bot's page, and what tools read along the way (search results, screenshots) are not shared files.
 */
export function sharedParts(m: Message): SharedPart[] {
  const out: SharedPart[] = [];
  let text: string | null = null;
  const words = (...more: (string | undefined)[]) => {
    text ??= stripMarkdown(messageRawText(m)).replace(/\s+/g, ' ').trim().slice(0, SHARED_TEXT_MAX);
    return [...more, text].filter(Boolean).join(' ').toLowerCase();
  };
  m.parts.forEach((p, n) => {
    if (p.type === 'file') {
      const kind = libraryKind(p.file);
      out.push({ n, k: 0, kind, type: libraryType({ kind, name: p.file.name, mimeType: p.file.mimeType }), words: words(p.file.name, p.file.caption), fileId: p.file.id, file: p.file });
    } else if (p.type === 'voice' && p.kind === 'recording') out.push({ n, k: 0, kind: 'audio', type: 'media', words: words(p.file.name), fileId: p.file.id, file: p.file });
    else if (p.type === 'image') {
      const id = p.url ? FILE_URL.exec(p.url)?.[1] : undefined;
      if (id) out.push({ n, k: 0, kind: 'image', type: 'image', words: words(), fileId: id, picture: { mimeType: p.mimeType } });
      else if (!p.url && p.data) out.push({ n, k: 0, kind: 'image', type: 'image', words: words(), picture: { mimeType: p.mimeType } });
    } else if (p.type === 'text') {
      linkedFiles(p.text).forEach((l, i) => out.push({
        n, k: i + 1, kind: l.kind, type: libraryType({ kind: l.kind, name: new URL(l.url).pathname }), words: words(l.name, l.url), link: { url: l.url, name: l.name },
      }));
    }
  });
  return out;
}

/** a Library page's end: the last row's time and its row id */
const cursorOf = (at: number, id: number): string => `${at}.${id}`;
/** a row's item key (`LibraryItem.key`), in SQL and from a row */
const KEY_SQL = "(mid || ':' || n || CASE WHEN k > 0 THEN ':' || k ELSE '' END)";
const keyOf = (r: Record<string, unknown>): string => (Number(r.k) ? `${r.mid}:${r.n}:${r.k}` : `${r.mid}:${r.n}`);
/** a part as kept in a row */
type RowPart = { file?: FileAttachment; fileId?: string; picture?: { mimeType: string }; link?: { url: string; name: string } };
function parseCursor(c: string | undefined): { at: number; id: number } | null {
  const m = c ? /^(\d+)\.(\d+)$/.exec(c) : null;
  return m ? { at: Number(m[1]), id: Number(m[2]) } : null;
}

/** LABIB: whether a row is as it would be written (its columns in the order they are read) */
const same = (want: readonly (string | number)[], row: Record<string, unknown>): boolean => {
  const have = Object.values(row);
  return want.length === have.length && want.every((v, i) => v === have[i]);
};

export class MessageSearchService {
  private db: DatabaseSync | null = null;
  private failed = false;
  private closed = false;
  /** threads with messages to (re)index, and which */
  private dirty = new Map<string, Set<string>>();
  private flushTimer: NodeJS.Timeout | null = null;
  private startTimer: NodeJS.Timeout | null = null;
  private pass: Promise<void> | null = null;
  /** LABIB: chats whose file was written lately, each waiting to go quiet */
  private settling = new Map<string, NodeJS.Timeout>();
  /** LABIB: one chat is compared with its rows at a time */
  private work: Promise<unknown> = Promise.resolve();
  /** LABIB: the background pass could not read everything: what is not in the index may still exist */
  private gaps = false;
  private put: StatementSync | null = null;
  private drop: StatementSync | null = null;
  private putShared: StatementSync | null = null;
  private dropShared: StatementSync | null = null;
  private has: StatementSync | null = null;
  private hasShared: StatementSync | null = null;
  private touch: StatementSync | null = null;
  private hold: StatementSync | null = null;

  constructor(private ctx: CoreCtx) {
    ctx.bus.on((e) => {
      if (e.event === 'message.created') this.mark((e.payload as Message).threadId, (e.payload as Message).id);
      else if (e.event === 'message.completed') { const p = e.payload as { threadId: string; messageId: string }; this.mark(p.threadId, p.messageId); }
      else if (e.event === 'thread.deleted') this.forget((e.payload as { id: string }).id);
      else if (e.event === 'message.deleted') this.forgetMessage((e.payload as { threadId: string; messageId: string }));
    });
    ctx.store.threads.watcher = { written: (id) => this.settle(id), archiveChanging: (id) => this.unhold(id) };
  }

  /** the background pass, a while after launch */
  start(delayMs = START_DELAY_MS): void {
    if (this.startTimer || this.closed) return;
    this.startTimer = setTimeout(() => { void this.indexAll(); }, delayMs);
    this.startTimer.unref?.();
  }

  /** whether chats may still be missing: the background pass hasn't finished */
  get indexing(): boolean { return !this.passDone && !this.failed; }
  private passDone = false;

  private open(): DatabaseSync | null {
    if (this.db || this.failed || this.closed) return this.db;
    try {
      const sqlite = loadSqlite();
      if (!sqlite) throw new Error('This version of Node has no SQLite');
      const path = join(this.ctx.paths.dataDir, 'message-index.sqlite');
      mkdirSync(dirname(path), { recursive: true });
      const db = new sqlite.DatabaseSync(path);
      db.exec('PRAGMA journal_mode = WAL');
      db.exec('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)');
      const v = db.prepare("SELECT v FROM meta WHERE k = 'version'").get()?.v;
      if (v !== VERSION) {
        db.exec('DROP TABLE IF EXISTS msg_fts; DROP TABLE IF EXISTS msg; DROP TABLE IF EXISTS shared; DROP TABLE IF EXISTS indexed');
        db.prepare("INSERT OR REPLACE INTO meta (k, v) VALUES ('version', ?)").run(VERSION);
      }
      db.exec(`
        CREATE TABLE IF NOT EXISTS msg (id INTEGER PRIMARY KEY, mid TEXT NOT NULL UNIQUE, thread TEXT NOT NULL, bot TEXT NOT NULL, role TEXT NOT NULL, at INTEGER NOT NULL, body TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS msg_thread ON msg (thread);
        CREATE VIRTUAL TABLE IF NOT EXISTS msg_fts USING fts5 (body, content = 'msg', content_rowid = 'id', tokenize = 'unicode61 remove_diacritics 2');
        CREATE TRIGGER IF NOT EXISTS msg_ai AFTER INSERT ON msg BEGIN INSERT INTO msg_fts (rowid, body) VALUES (new.id, new.body); END;
        CREATE TRIGGER IF NOT EXISTS msg_ad AFTER DELETE ON msg BEGIN INSERT INTO msg_fts (msg_fts, rowid, body) VALUES ('delete', old.id, old.body); END;
        CREATE TABLE IF NOT EXISTS shared (id INTEGER PRIMARY KEY, mid TEXT NOT NULL, n INTEGER NOT NULL, k INTEGER NOT NULL, thread TEXT NOT NULL, bot TEXT NOT NULL, mine INTEGER NOT NULL, kind TEXT NOT NULL, type TEXT NOT NULL, file TEXT NOT NULL, at INTEGER NOT NULL, words TEXT NOT NULL, part TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS shared_at ON shared (at, id);
        CREATE INDEX IF NOT EXISTS shared_bot ON shared (bot, at);
        CREATE INDEX IF NOT EXISTS shared_mid ON shared (mid);
        CREATE INDEX IF NOT EXISTS shared_thread ON shared (thread);
        CREATE TABLE IF NOT EXISTS indexed (thread TEXT PRIMARY KEY, file TEXT NOT NULL, bot TEXT NOT NULL, pieces TEXT NOT NULL, rest INTEGER NOT NULL);
      `);
      this.put = db.prepare('INSERT INTO msg (mid, thread, bot, role, at, body) VALUES (?, ?, ?, ?, ?, ?)');
      this.drop = db.prepare('DELETE FROM msg WHERE mid = ?');
      this.putShared = db.prepare('INSERT INTO shared (mid, n, k, thread, bot, mine, kind, type, file, at, words, part) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
      this.dropShared = db.prepare('DELETE FROM shared WHERE mid = ?');
      this.has = db.prepare('SELECT thread, bot, role, at, body FROM msg WHERE mid = ?');
      this.hasShared = db.prepare('SELECT n, k, thread, bot, mine, kind, type, file, at, words, part FROM shared WHERE mid = ? ORDER BY id');
      this.touch = db.prepare("INSERT INTO indexed (thread, file, bot, pieces, rest) VALUES (?, '', '', '[]', 0) ON CONFLICT (thread) DO UPDATE SET file = ''");
      this.hold = db.prepare('INSERT OR REPLACE INTO indexed (thread, file, bot, pieces, rest) VALUES (?, ?, ?, ?, ?)');
      this.db = db;
    } catch (e) {
      this.failed = true;
      this.ctx.log.warn('search: the message index could not open', errMsg(e));
    }
    return this.db;
  }

  /** one message in, or out when it has no text; its files too. LABIB: nothing is written when its rows are right already. Answers how many rows it has */
  private write(t: Thread, m: Message, body = this.bodyOf(m)): number {
    const mine = m.role === 'user' && m.via !== 'bot' ? 1 : 0;
    const row = body ? [t.id, t.botId, m.role, m.createdAt, body] as const : null;
    const shared = sharedParts(m).map((p) => {
      const part = JSON.stringify(p.file ? { file: p.file } : p.link ? { link: p.link } : { fileId: p.fileId, picture: p.picture });
      return [p.n, p.k, t.id, t.botId, mine, p.kind, p.type, p.file?.id ?? p.fileId ?? '', m.createdAt, p.words, part] as const;
    });
    const had = this.has!.get(m.id);
    if (row ? !had || !same(row, had) : had) {
      if (had) this.drop!.run(m.id);
      if (row) this.put!.run(m.id, ...row);
    }
    const hadShared = this.hasShared!.all(m.id);
    if (hadShared.length !== shared.length || shared.some((r, i) => !same(r, hadShared[i]!))) {
      if (hadShared.length) this.dropShared!.run(m.id);
      for (const [n, k, ...rest] of shared) this.putShared!.run(m.id, n, k, ...rest);
    }
    return (row ? 1 : 0) + shared.length;
  }

  private bodyOf(m: Message): string { return stripMarkdown(messageRawText(m)).trim().slice(0, TEXT_MAX); }

  private inTransaction(db: DatabaseSync, fn: () => void): void {
    db.exec('BEGIN');
    try { fn(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
  }

  /**
   * LABIB: a chat's rows made the same as its messages: the pieces not yet held, then the recent messages, each message
   * written only if its rows differ. What no message accounts for goes. Only then, and only if its file is on disk as
   * read whole and no reply is being written, does the chat count as indexed. Answers false when the chat changed meanwhile
   * and it has to start over; `wait` false: the recent messages in one go, so it cannot. `trust` false: compared even
   * when the file looks like the one held (it was just written).
   */
  private async follow(db: DatabaseSync, id: string, wait: boolean, trust: boolean): Promise<boolean> {
    const threads = this.ctx.store.threads;
    const gone = () => this.closed || !searchable(threads.get(id));
    if (gone()) return true;
    const t = threads.get(id)!;
    const file = threads.fileMark(id);
    const held = this.held(db, id);
    if (trust && file && held?.file === file && held.bot === t.botId) return true;
    let pieces = threads.pieces(id);
    // an archived piece that is no longer as it was: everything is read again
    const known = held && held.bot === t.botId && held.pieces.every((k) => pieces.archive.some((a) => a.key === k)) ? held : null;
    const done = new Set(known?.pieces);
    let rest = known?.rest ?? 0;
    /** every message of the chat, when all of it is read: a row of any other is left over */
    const seen = done.size ? null : new Set<string>();
    let unread = false;
    const save = (mark: string) => this.hold!.run(id, mark, t.botId, JSON.stringify([...done]), rest);
    for (;;) {
      if (pieces.stale()) pieces = threads.pieces(id);
      if ([...done].some((k) => !pieces.archive.some((a) => a.key === k))) return false;
      const next = pieces.archive.find((a) => !done.has(a.key));
      if (!next) break;
      const list = next.read();
      if (!list) { unread = true; this.ctx.log.warn(`search: a part of chat ${id} could not be read`); }
      const rows = await this.writeAll(db, t, list ?? [], seen, () => !gone() && !pieces.stale());
      if (gone()) return true;
      if (rows === null) continue;
      done.add(next.key);
      rest += rows;
      // a part not read whole is never held: what is missing now may be there at the next start
      if (!threads.readWhole(id)) unread = true;
      if (!unread) save('');
      await breathe();
      if (gone()) return true;
    }
    const settled = () => file !== null && threads.fileMark(id) === file;
    const whole = settled();
    const rows = await this.writeAll(db, t, pieces.hot, seen, whole && wait ? () => !gone() && !pieces.stale() && settled() : null);
    if (gone()) return true;
    if (rows === null) return false;
    // from here to the end nothing else runs
    if (!threads.readWhole(id)) unread = true;
    if (unread) this.gaps = true;
    let right = true;
    this.inTransaction(db, () => {
      if (seen) {
        for (const table of ['msg', 'shared']) {
          for (const r of db.prepare(`SELECT DISTINCT mid FROM ${table} WHERE thread = ?`).all(id)) {
            if (!seen.has(String(r.mid))) db.prepare(`DELETE FROM ${table} WHERE mid = ?`).run(String(r.mid));
          }
        }
        rest = this.rowsOf(db, id) - rows;
      } else if (!unread && this.rowsOf(db, id) !== rest + rows) {
        right = false;
        done.clear();
        rest = 0;
      }
      if (unread) { done.clear(); rest = 0; }
      save(right && whole && !unread && !pieces.hot.some((m) => m.status === 'streaming') ? file! : '');
    });
    return right;
  }

  /** LABIB: messages in, a few at a time; `still`: asked after each pause, null for no pauses. Null when it said no */
  private async writeAll(db: DatabaseSync, t: Thread, messages: readonly Message[], seen: Set<string> | null, still: (() => boolean) | null): Promise<number | null> {
    let rows = 0;
    const list = still ? [...messages] : messages;
    for (let i = 0; i < list.length;) {
      if (i && still) {
        await breathe();
        if (!still()) return null;
      }
      this.inTransaction(db, () => {
        this.touch!.run(t.id);
        let text = 0;
        for (let n = 0; i < list.length && (!still || (n < STEP_MESSAGES && text < STEP_TEXT)); i++, n++) {
          const m = list[i]!;
          if (m.status === 'streaming') continue;
          const body = this.bodyOf(m);
          rows += this.write(t, m, body);
          text += body.length;
          seen?.add(m.id);
        }
      });
    }
    return rows;
  }

  private held(db: DatabaseSync, id: string): Held | null {
    const r = db.prepare('SELECT file, bot, pieces, rest FROM indexed WHERE thread = ?').get(id);
    return r ? { file: String(r.file), bot: String(r.bot), pieces: JSON.parse(String(r.pieces)) as string[], rest: Number(r.rest) } : null;
  }

  private rowsOf(db: DatabaseSync, id: string): number {
    return Number(db.prepare('SELECT (SELECT count(*) FROM msg WHERE thread = ?) + (SELECT count(*) FROM shared WHERE thread = ?) AS n').get(id, id)!.n);
  }

  /** LABIB: `follow` in its turn, started over when the chat changes under it; the last time without pauses */
  private bring(db: DatabaseSync, id: string, trust = true): Promise<void> {
    const run = this.work.then(async () => {
      for (let n = 0; n < 4 && !(await this.follow(db, id, n < 2, trust)); n++);
    });
    this.work = run.catch(() => undefined);
    return run;
  }

  /** LABIB: a chat's file was written: once it goes quiet its rows are compared with it. Until the background pass began, that is the pass's to do */
  private settle(id: string): void {
    if (this.closed || (!this.pass && !this.passDone)) return;
    clearTimeout(this.settling.get(id));
    const timer = setTimeout(() => {
      this.settling.delete(id);
      this.flush();
      const db = this.open();
      if (db) this.bring(db, id, false).catch((e) => this.ctx.log.warn('search: could not compare a chat with the index', errMsg(e)));
    }, SETTLE_MS);
    timer.unref?.();
    this.settling.set(id, timer);
  }

  /** LABIB: a chat's rows are about to differ from its file: it no longer counts as indexed */
  private unhold(id: string): void {
    try { if (searchable(this.ctx.store.threads.get(id)) && this.open()) this.touch!.run(id); } catch (e) { this.ctx.log.warn('search: could not note a change', errMsg(e)); }
  }

  /** Every chat changed since it was indexed, newest first, a few messages per turn of the event loop. */
  indexAll(): Promise<void> {
    if (this.startTimer) { clearTimeout(this.startTimer); this.startTimer = null; }
    this.pass ??= this.runPass().finally(() => { this.pass = null; this.passDone = true; });
    return this.pass;
  }

  private async runPass(): Promise<void> {
    const db = this.open();
    if (!db) return;
    const started = Date.now();
    let count = 0;
    this.gaps = false;
    try {
      const threads = this.ctx.store.threads;
      const held = new Map(db.prepare('SELECT thread, file, bot FROM indexed').all().map((r) => [String(r.thread), r]));
      for (const id of held.keys()) if (!searchable(threads.get(id))) this.forget(id);
      const all = threads.list().filter(searchable).sort((a, b) => b.updatedAt - a.updatedAt);
      for (const [i, t] of all.entries()) {
        if (i % 25 === 24) await breathe(); // a look at each chat's file, which a slow disk takes its time over
        if (this.closed) return;
        const h = held.get(t.id);
        if (h?.file && h.bot === t.botId && h.file === threads.fileMark(t.id)) continue;
        try { await this.bring(db, t.id); } catch (e) {
          // a chat that cannot be read does not keep the others out
          this.gaps = true;
          this.ctx.log.warn(`search: chat ${t.id} could not be indexed`, errMsg(e));
        }
        count++;
        await breathe();
      }
      if (count) this.ctx.log.info(`search: indexed ${count} chat(s) in ${Date.now() - started} ms`);
    } catch (e) {
      this.gaps = true;
      this.ctx.log.warn('search: indexing failed', errMsg(e));
    }
  }

  private mark(threadId: string, messageId: string): void {
    if (this.closed) return;
    let set = this.dirty.get(threadId);
    if (!set) this.dirty.set(threadId, (set = new Set()));
    set.add(messageId);
    if (!this.flushTimer) {
      this.flushTimer = setTimeout(() => this.flush(), FLUSH_MS);
      this.flushTimer.unref?.();
    }
  }

  /** the messages written since the last flush, into the index */
  flush(): void {
    if (this.flushTimer) { clearTimeout(this.flushTimer); this.flushTimer = null; }
    const dirty = this.dirty;
    this.dirty = new Map();
    if (!dirty.size) return;
    const db = this.open();
    if (!db) return;
    try {
      this.inTransaction(db, () => {
        for (const [threadId, ids] of dirty) {
          const t = this.ctx.store.threads.get(threadId);
          if (!searchable(t)) continue;
          this.touch!.run(threadId);
          for (const m of this.ctx.store.threads.getMessages(threadId)) if (ids.has(m.id) && m.status !== 'streaming') this.write(t, m);
        }
      });
    } catch (e) {
      this.ctx.log.warn('search: could not index new messages', errMsg(e));
    }
  }

  /** a deleted chat's rows */
  /** one message deleted from its chat: out of the index, its files out of the Library */
  forgetMessage(p: { threadId: string; messageId: string }): void {
    this.dirty.get(p.threadId)?.delete(p.messageId);
    const db = this.open();
    if (!db) return;
    try {
      this.inTransaction(db, () => {
        if (searchable(this.ctx.store.threads.get(p.threadId))) this.touch!.run(p.threadId);
        this.drop!.run(p.messageId);
        this.dropShared!.run(p.messageId);
      });
    } catch (e) {
      this.ctx.log.warn('search: could not drop a message from the index', errMsg(e));
    }
  }

  forget(threadId: string): void {
    this.dirty.delete(threadId);
    const db = this.open();
    if (!db) return;
    try {
      this.inTransaction(db, () => {
        db.prepare('DELETE FROM msg WHERE thread = ?').run(threadId);
        db.prepare('DELETE FROM shared WHERE thread = ?').run(threadId);
        db.prepare('DELETE FROM indexed WHERE thread = ?').run(threadId);
      });
    } catch (e) {
      this.ctx.log.warn('search: could not drop a chat from the index', errMsg(e));
    }
  }

  /** The messages that have every word of `query` (or a word starting with it), best first. */
  search(query: string, o: { botId?: string; limit?: number } = {}): { hits: MessageSearchHit[]; indexing: boolean } {
    const match = ftsQuery(query);
    const db = this.open();
    if (!match || !db) return { hits: [], indexing: false };
    this.flush();
    const limit = o.limit ?? 60;
    const rows = db.prepare(`
      SELECT m.mid, m.thread, m.bot, m.role, m.at, snippet(msg_fts, 0, char(1), char(2), '…', 16) AS snip
      FROM msg_fts JOIN msg m ON m.id = msg_fts.rowid
      WHERE msg_fts MATCH ? ${o.botId ? 'AND m.bot = ?' : ''}
      ORDER BY bm25(msg_fts), m.at DESC
      LIMIT ?`).all(...(o.botId ? [match, o.botId, limit * 2] : [match, limit * 2]));
    const hits: MessageSearchHit[] = [];
    for (const r of rows) {
      const t = this.ctx.store.threads.get(String(r.thread));
      if (!searchable(t)) continue;
      const { snippet, ranges } = parseSnippet(String(r.snip));
      hits.push({ threadId: t.id, botId: t.botId, messageId: String(r.mid), role: r.role === 'user' ? 'user' : 'agent', createdAt: Number(r.at), snippet, ranges });
      if (hits.length >= limit) break;
    }
    return { hits, indexing: this.indexing };
  }

  /**
   * A page of the Library, newest first: the rows that match, read in batches down the time index from where the last
   * page ended, leaving out a deleted chat's and any file the computer no longer keeps (cleared in Storage). The first
   * page also counts what the other filters match, by type, for the type chips.
   */
  library(q: LibraryFilter): { items: LibraryItem[]; cursor?: string; indexing: boolean; counts?: Partial<Record<LibraryType, number>> } {
    const db = this.open();
    if (!db) return { items: [], indexing: false };
    // asked before the background pass started (it waits a while after launch): it starts now
    if (!this.passDone) void this.indexAll();
    this.flush();
    const where: string[] = [];
    const args: (string | number)[] = [];
    if (q.from) { where.push('mine = ?'); args.push(q.from === 'you' ? 1 : 0); }
    if (q.kinds?.length) { where.push(`kind IN (${q.kinds.map(() => '?').join(', ')})`); args.push(...q.kinds); }
    if (q.since !== undefined) { where.push('at >= ?'); args.push(q.since); }
    if (q.until !== undefined) { where.push('at < ?'); args.push(q.until); }
    for (const w of (q.query ?? '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, WORDS_MAX)) { where.push('instr(words, ?) > 0'); args.push(w); }
    const folders = this.ctx.s.libraryFolders.live();
    const wf = this.workflowChats();
    const runs = JSON.stringify([...wf.keys()]);
    const placedKeys = () => JSON.stringify([...folders.placed.keys()]);
    if (q.botId) {
      // its chats' files, a workflow's outputs left out; and whatever is in its folders
      const mine = [...folders.placed].filter(([, f]) => folders.byId.get(f)?.botId === q.botId).map(([k]) => k);
      where.push(`((bot = ?${wf.size ? ' AND thread NOT IN (SELECT value FROM json_each(?))' : ''}) OR ${KEY_SQL} IN (SELECT value FROM json_each(?)))`);
      args.push(q.botId, ...(wf.size ? [runs] : []), JSON.stringify(mine));
    }
    if (q.workflowId) {
      where.push('thread IN (SELECT value FROM json_each(?))');
      args.push(JSON.stringify([...wf].filter(([, w]) => w.id === q.workflowId).map(([t]) => t)));
    }
    if ((q.held || q.unsorted) && wf.size) {
      where.push(q.unsorted ? 'thread NOT IN (SELECT value FROM json_each(?))' : `(thread NOT IN (SELECT value FROM json_each(?)) OR ${KEY_SQL} IN (SELECT value FROM json_each(?)))`);
      args.push(runs, ...(q.unsorted ? [] : [placedKeys()]));
    }
    if (q.folderId) {
      const ids = this.ctx.s.libraryFolders.subtree(q.folderId, folders.folders);
      where.push(`${KEY_SQL} IN (SELECT value FROM json_each(?))`);
      args.push(JSON.stringify([...folders.placed].filter(([, f]) => ids.has(f)).map(([k]) => k)));
    }
    if (q.unsorted && folders.placed.size) {
      where.push(`${KEY_SQL} NOT IN (SELECT value FROM json_each(?))`);
      args.push(placedKeys());
    }
    const files = this.shownFiles();
    const counts = q.cursor ? undefined : this.counts(db, where, args, files);
    if (q.types?.length) { where.push(`type IN (${q.types.map(() => '?').join(', ')})`); args.push(...q.types); }
    const page = db.prepare(`
      SELECT id, mid, n, k, thread, bot, mine, kind, at, part FROM shared
      WHERE (at < ? OR (at = ? AND id < ?)) ${where.map((w) => `AND ${w}`).join(' ')}
      ORDER BY at DESC, id DESC LIMIT ?`);
    const items: LibraryItem[] = [];
    let from = parseCursor(q.cursor) ?? { at: Number.MAX_SAFE_INTEGER, id: Number.MAX_SAFE_INTEGER };
    for (;;) {
      const rows = page.all(from.at, from.at, from.id, ...args, SHARED_BATCH);
      for (const r of rows) {
        from = { at: Number(r.at), id: Number(r.id) };
        const item = this.itemOf(r, files, folders.placed, wf);
        if (!item) continue;
        items.push(item);
        if (items.length >= q.limit) return { items, cursor: cursorOf(from.at, from.id), indexing: this.indexing, ...(counts ? { counts } : {}) };
      }
      if (rows.length < SHARED_BATCH) return { items, indexing: this.indexing, ...(counts ? { counts } : {}) };
    }
  }

  /** a row as the Library shows it; null for a gone chat's, or a file the computer no longer keeps */
  private itemOf(r: Record<string, unknown>, files: Map<string, FileRecord>, placed: Map<string, string>, wf: Map<string, { id: string; name: string }>): LibraryItem | null {
    const t = this.ctx.store.threads.get(String(r.thread));
    if (!searchable(t)) return null;
    const part = JSON.parse(String(r.part)) as RowPart;
    const fileId = part.file?.id ?? part.fileId;
    const rec = fileId ? files.get(fileId) : undefined;
    if (fileId && !rec) return null;
    const key = keyOf(r);
    const folderId = placed.get(key);
    return {
      key, threadId: t.id, botId: t.botId, messageId: String(r.mid), part: Number(r.n),
      from: r.mine ? 'you' : 'bot', kind: String(r.kind) as LibraryKind, createdAt: Number(r.at),
      ...(rec ? { file: this.ctx.s.files.toAttachment(rec) } : part.link ? { link: part.link } : { picture: part.picture ?? { mimeType: 'image/png' } }),
      ...(folderId ? { folderId } : {}),
      ...(wf.has(t.id) ? { workflow: wf.get(t.id)! } : {}),
    };
  }

  /** the chats of workflow runs (not a workflow's own chat that builds it), with the workflow: its name now, or the run's */
  private workflowChats(): Map<string, { id: string; name: string }> {
    const out = new Map<string, { id: string; name: string }>();
    const wfSvc = (this.ctx.s as { workflows?: { list(): { id: string; name: string }[] } }).workflows;
    let names: Map<string, string> | undefined;
    for (const t of this.ctx.store.threads.list()) {
      const wf = (t as { workflow?: { id: string; runId?: string } }).workflow;
      if (!wf || wf.runId === 'chat') continue;
      names ??= new Map((wfSvc?.list() ?? []).map((w) => [w.id, w.name]));
      out.set(t.id, { id: wf.id, name: names.get(wf.id) ?? t.title ?? '' });
    }
    return out;
  }

  /**
   * For the folders: how many files each holds (its subfolders' included), when its newest came and its newest three;
   * `seen`, the placed files still in the Library, once every chat is read (else null: some may yet turn up).
   */
  folderStats(live: LiveFolders): { stats: Map<string, { count: number; latest: number; peek: LibraryItem[] }>; seen: Set<string> | null } {
    const stats = new Map<string, { count: number; latest: number; peek: LibraryItem[] }>();
    const db = this.open();
    if (!db || !live.placed.size) return { stats, seen: db && !this.indexing && !this.gaps ? new Set() : null };
    if (!this.passDone) void this.indexAll();
    this.flush();
    const files = this.shownFiles();
    const wf = this.workflowChats();
    const seen = new Set<string>();
    const top = new Map<string, Record<string, unknown>[]>();
    this.eachShown(db, 'id, mid, n, k, bot, mine, kind, at, part', [`${KEY_SQL} IN (SELECT value FROM json_each(?))`], [JSON.stringify([...live.placed.keys()])], files, (r) => {
      const key = keyOf(r);
      seen.add(key);
      const at = Number(r.at);
      for (let f = live.byId.get(live.placed.get(key) ?? ''), n = 0; f && n < 10; f = f.parentId ? live.byId.get(f.parentId) : undefined, n++) {
        const s = stats.get(f.id) ?? { count: 0, latest: 0, peek: [] };
        s.count++;
        s.latest = Math.max(s.latest, at);
        stats.set(f.id, s);
        const list = top.get(f.id) ?? [];
        list.push(r);
        list.sort((a, b) => Number(b.at) - Number(a.at) || Number(b.id) - Number(a.id));
        if (list.length > 3) list.length = 3;
        top.set(f.id, list);
      }
    });
    for (const [id, rows] of top) {
      const s = stats.get(id)!;
      s.peek = rows.map((r) => this.itemOf(r, files, live.placed, wf)).filter((i): i is LibraryItem => !!i);
    }
    return { stats, seen: this.indexing || this.gaps ? null : seen };
  }

  /** each shown file's bot (ANY_BOT for a workflow's output), by its item key (those not in the Library are left out) */
  botsOf(keys: string[]): Map<string, string> {
    const out = new Map<string, string>();
    const db = this.open();
    if (!db || !keys.length) return out;
    this.flush();
    const wf = this.workflowChats();
    this.eachShown(db, 'mid, n, k', [`${KEY_SQL} IN (SELECT value FROM json_each(?))`], [JSON.stringify(keys)], this.shownFiles(), (r) => {
      const t = this.ctx.store.threads.get(String(r.thread));
      if (t) out.set(keyOf(r), wf.has(t.id) ? ANY_BOT : t.botId);
    });
    return out;
  }

  /** whether a stored file is still on disk, by its path, checked again after a while */
  private onDisk = new Map<string, { ok: boolean; at: number }>();
  /** the stored files the Library shows, by id: those still on disk (a file gone from it is left out) */
  private shownFiles(): Map<string, FileRecord> {
    const now = Date.now();
    const out = new Map<string, FileRecord>();
    for (const f of this.ctx.store.files.get()) {
      let seen = this.onDisk.get(f.storedPath);
      if (!seen || now - seen.at > ON_DISK_MS) this.onDisk.set(f.storedPath, seen = { ok: existsSync(f.storedPath), at: now });
      if (seen.ok && !isVoiceFile(f)) out.set(f.id, f); // LABIB: voice conversations stay in their chats (feedback 2026-12-20 #3)
    }
    if (this.onDisk.size > out.size * 2 + 100) for (const [k, v] of this.onDisk) if (now - v.at > ON_DISK_MS) this.onDisk.delete(k);
    return out;
  }

  /** each row the filters match that a page would show (a removed file's and a gone chat's are left out, as there) */
  private eachShown(db: DatabaseSync, cols: string, where: string[], args: (string | number)[], files: Map<string, unknown>, fn: (r: Record<string, unknown>) => void): void {
    const rows = db.prepare(`SELECT ${cols}, file, thread FROM shared ${where.length ? `WHERE ${where.join(' AND ')}` : ''}`).all(...args);
    const live = new Map<string, boolean>();
    for (const r of rows) {
      const file = String(r.file);
      if (file && !files.has(file)) continue;
      const thread = String(r.thread);
      let ok = live.get(thread);
      if (ok === undefined) live.set(thread, ok = searchable(this.ctx.store.threads.get(thread)));
      if (ok) fn(r);
    }
  }

  /** what the filters match, by type */
  private counts(db: DatabaseSync, where: string[], args: (string | number)[], files: Map<string, unknown>): Partial<Record<LibraryType, number>> {
    const out: Partial<Record<LibraryType, number>> = {};
    this.eachShown(db, 'type', where, args, files, (r) => {
      const type = String(r.type) as LibraryType;
      out[type] = (out[type] ?? 0) + 1;
    });
    return out;
  }

  /**
   * The Library's places (`files.libraryPlaces`): every file, the recent ones, each bot's (with its newest), the bots'
   * files in no folder, and each workflow's outputs (when there are any). A workflow's output counts as a bot's only in one of its folders.
   */
  libraryPlaces(recentSince: number): { total: number; recent: number; bots: { botId: string; count: number; latest: number }[]; unsorted: number; workflows?: { workflowId: string; name: string; count: number }[] } {
    const db = this.open();
    if (!db) return { total: 0, recent: 0, bots: [], unsorted: 0 };
    if (!this.passDone) void this.indexAll();
    this.flush();
    const files = this.shownFiles();
    let total = 0;
    let recent = 0;
    let unsorted = 0;
    const { placed, byId } = this.ctx.s.libraryFolders.live();
    const wf = this.workflowChats();
    const bots = new Map<string, { botId: string; count: number; latest: number }>();
    const workflows = new Map<string, { workflowId: string; name: string; count: number }>();
    this.eachShown(db, 'bot, at, mid, n, k', [], [], files, (r) => {
      const at = Number(r.at);
      total++;
      const folder = placed.get(keyOf(r));
      const run = wf.get(String(r.thread));
      if (run) {
        const w = workflows.get(run.id) ?? { workflowId: run.id, name: run.name, count: 0 };
        w.count++;
        workflows.set(run.id, w);
      }
      const id = run ? (folder ? byId.get(folder)?.botId : undefined) : String(r.bot);
      if (!id) return;
      if (!folder) unsorted++;
      if (at >= recentSince) recent++;
      const b = bots.get(id) ?? { botId: id, count: 0, latest: 0 };
      b.count++;
      b.latest = Math.max(b.latest, at);
      bots.set(id, b);
    });
    return { total, recent, bots: [...bots.values()].sort((a, b) => b.latest - a.latest), unsorted, ...(workflows.size ? { workflows: [...workflows.values()] } : {}) };
  }

  /** A picture kept in a message (`LibraryItem.picture`): its bytes, from the chat's file (an archived part only if it's there). */
  picture(messageId: string, n: number): { mimeType: string; data: string } {
    const db = this.open();
    const row = db?.prepare('SELECT thread, at FROM shared WHERE mid = ? AND n = ? AND k = 0').get(messageId, n);
    const t = row ? this.ctx.store.threads.get(String(row.thread)) : undefined;
    if (row && searchable(t)) {
      const at = Number(row.at);
      // the messages of that very moment: only the archived part that holds it is read
      const near = this.ctx.store.threads.page([t.id], { before: { id: '\uffff', createdAt: at + 1, role: 'agent' }, limit: 0, since: at, max: 100 }).messages;
      const p = near.find((m) => m.id === messageId)?.parts[n];
      if (p?.type === 'image' && p.data) return { mimeType: p.mimeType, data: p.data };
    }
    throw new RpcError('not_found', 'Picture not found');
  }

  shutdown(): void {
    this.flush();
    this.closed = true;
    if (this.startTimer) clearTimeout(this.startTimer);
    this.startTimer = null;
    for (const timer of this.settling.values()) clearTimeout(timer);
    this.settling.clear();
    try { this.db?.close(); } catch { /* already closed */ }
    this.db = null;
  }
}

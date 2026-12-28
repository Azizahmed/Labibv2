/**
 * Safe pruning and measurement of ACP agent CLI session histories (Claude Code, Codex, OpenCode).
 *
 * Safety rules:
 * - Never prune a session currently live in ChatService (`liveThreadIds()`), running, or untouched for <= `sessionDays`.
 * - On a local desktop, ONLY prune session IDs explicitly recorded as `acpSessionId` on Labib's own idle threads—never
 *   touch non-Labib sessions in the user's personal `~/.claude`, `~/.codex`, or OpenCode DB.
 * - On a cloud computer (`ctx.deps.cloud`), `/data/home` is dedicated to Labib, so untouched stale `.jsonl` / OpenCode
 *   sessions older than `sessionDays` (and not live) may also be pruned.
 */
import { lstat, readdir, realpath, rm, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { Provider, Thread } from '@appubot/protocol';
import type { CoreCtx } from '../context';
import { errMsg } from '../util';
import { loadSqlite, openAgentDb, openCodeDatabases, returnSideFiles } from './usageSqlite';

const DAY_MS = 24 * 60 * 60 * 1000;
const SQLITE_BUSY_MS = 500;
const OPENCODE_CHILD_TABLES = ['part', 'message', 'session_message', 'todo', 'session_diff'] as const;
const OPENCODE_SESSION_TABLES = ['session', 'session_v2'] as const;

export interface AgentSessionDirs {
  claude: string[];
  codex: string[];
  opencode: string[];
}

export interface PruneResult {
  freedBytes: number;
  prunedThreads: number;
  removedFiles: number;
}

async function dedupExistingDirs(candidates: string[]): Promise<string[]> {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const dir of candidates) {
    try {
      if (!(await stat(dir)).isDirectory()) continue;
      const real = await realpath(dir);
      if (seen.has(real)) continue;
      seen.add(real);
      out.push(dir);
    } catch { /* missing */ }
  }
  return out;
}

/** Resolve Claude Code, Codex, and OpenCode session directories (matching UsageService). */
export async function resolveAgentSessionDirs(ctx: CoreCtx): Promise<AgentSessionDirs> {
  const home = ctx.deps?.homeDir ?? homedir();
  const env: NodeJS.ProcessEnv = ctx.deps?.homeDir ? {} : process.env;
  const v = (name: string): string | undefined => env[name]?.trim() || undefined;
  let providers: Provider[] = [];
  try { providers = ctx.s.providers?.list?.() ?? []; } catch { /* tests without providers */ }

  const claudeCandidates = [join(home, '.claude', 'projects')];
  const codexCandidates = [join(home, '.codex', 'sessions')];
  for (const p of providers) {
    if (p.profile?.of === 'claude-code') claudeCandidates.push(join(p.profile.home, 'projects'));
    if (p.profile?.of === 'codex') codexCandidates.push(join(p.profile.home, 'sessions'));
  }
  // LABIB: and each OpenCode account's own folder
  const opencodeProfiles = providers.flatMap((p) => (p.profile?.of === 'opencode' ? [join(p.profile.home, 'opencode')] : []));
  const opencode = v('OPENCODE_DATA_DIR')?.split(',')[0]?.trim() || join(v('XDG_DATA_HOME') ?? join(home, '.local', 'share'), 'opencode');
  return {
    claude: await dedupExistingDirs(claudeCandidates),
    codex: await dedupExistingDirs(codexCandidates),
    opencode: [opencode, ...opencodeProfiles],
  };
}

async function walkJsonl(dir: string, out: string[]): Promise<void> {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (e.isSymbolicLink()) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) await walkJsonl(p, out);
    else if (e.isFile() && e.name.endsWith('.jsonl')) out.push(p);
  }
}

function matchesClaudeFile(file: string, ids: ReadonlySet<string>): boolean {
  const name = basename(file);
  if (!name.endsWith('.jsonl')) return false;
  return ids.has(name.slice(0, -'.jsonl'.length));
}

function matchesCodexFile(file: string, ids: ReadonlySet<string>): boolean {
  const name = basename(file);
  if (!name.endsWith('.jsonl')) return false;
  const stem = name.slice(0, -'.jsonl'.length);
  if (ids.has(stem)) return true;
  for (const id of ids) {
    if (stem.endsWith(`-${id}`)) return true;
  }
  return false;
}

const tablesOf = (db: DatabaseSync): Set<string> =>
  new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => String(r.name)));

const columnsOf = (db: DatabaseSync, table: string): Set<string> =>
  new Set(db.prepare(`PRAGMA table_info("${table}")`).all().map((r) => String(r.name)));

async function dbTotalBytes(path: string): Promise<number> {
  let total = 0;
  for (const p of [path, `${path}-wal`, `${path}-shm`]) {
    try { total += (await lstat(p)).size; } catch { /* missing */ }
  }
  return total;
}

async function pruneOpenCodeDb(
  dbPath: string,
  idleIds: ReadonlySet<string>,
  liveIds: ReadonlySet<string>,
  cutoff: number,
  isCloud: boolean,
  log: CoreCtx['log'],
): Promise<number> {
  const sqlite = loadSqlite();
  if (!sqlite) return 0;
  if (!isCloud && idleIds.size === 0) return 0;

  const beforeBytes = await dbTotalBytes(dbPath);
  let db: DatabaseSync | undefined;
  try {
    db = openAgentDb(dbPath, { timeout: SQLITE_BUSY_MS }); // LABIB: its side files stay the agents' (usageSqlite.ts)
    const tables = tablesOf(db);
    const sessionTables = OPENCODE_SESSION_TABLES.filter((t) => tables.has(t) && columnsOf(db!, t).has('id'));
    if (!sessionTables.length) return 0;

    const toDelete = new Set<string>();
    for (const table of sessionTables) {
      const cols = columnsOf(db, table);
      const timeCol = cols.has('time_updated') ? 'time_updated' : cols.has('time_created') ? 'time_created' : null;
      const select = timeCol ? `SELECT id, "${timeCol}" AS ts FROM "${table}"` : `SELECT id, NULL AS ts FROM "${table}"`;
      for (const row of db.prepare(select).all()) {
        const id = typeof row.id === 'string' ? row.id : '';
        if (!id || liveIds.has(id)) continue;
        if (idleIds.has(id)) {
          toDelete.add(id);
        } else if (isCloud && typeof row.ts === 'number' && row.ts < cutoff) {
          toDelete.add(id);
        }
      }
    }
    if (!toDelete.size) return 0;

    const childTables = OPENCODE_CHILD_TABLES.filter((t) => tables.has(t) && columnsOf(db!, t).has('session_id'));
    const childStmts = childTables.map((t) => db!.prepare(`DELETE FROM "${t}" WHERE session_id = ?`));
    const sessionStmts = sessionTables.map((t) => db!.prepare(`DELETE FROM "${t}" WHERE id = ?`));

    db.exec('BEGIN');
    try {
      for (const id of toDelete) {
        for (const s of childStmts) s.run(id);
        for (const s of sessionStmts) s.run(id);
      }
      db.exec('COMMIT');
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch { /* ignore */ }
      throw e;
    }

    try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* ignore */ }
    try { db.exec('VACUUM'); } catch { /* ignore */ }
  } catch (e) {
    log.warn(`storage: opencode session prune skipped for ${dbPath}`, errMsg(e));
    return 0;
  } finally {
    try { db?.close(); } catch { /* ignore */ }
    returnSideFiles(dbPath);
  }
  const afterBytes = await dbTotalBytes(dbPath);
  return Math.max(0, beforeBytes - afterBytes);
}

/**
 * Prune ACP provider histories for threads idle longer than `days` (0 = keep forever) and not live in ChatService.
 * Clears `thread.acpSessionId` on pruned threads so the next turn opens a fresh session with MEMORY.md + preface.
 */
export async function pruneIdleAgentSessions(ctx: CoreCtx, o: { days: number; now: number }): Promise<PruneResult> {
  if (o.days <= 0) return { freedBytes: 0, prunedThreads: 0, removedFiles: 0 };
  const cutoff = o.now - o.days * DAY_MS;
  const isCloud = Boolean(ctx.deps?.cloud);
  const liveThreads = ctx.s.chat?.liveThreadIds?.() ?? new Set<string>();
  const threads: Thread[] = ctx.store.threads?.list?.() ?? [];

  const liveSessionIds = new Set<string>();
  const idleSessionIds = new Set<string>();
  const idleThreads: Thread[] = [];

  for (const t of threads) {
    if (!t.acpSessionId) continue;
    const activeAt = t.lastActiveAt ?? t.updatedAt ?? t.createdAt;
    if (liveThreads.has(t.id) || t.status === 'running' || activeAt >= cutoff) {
      liveSessionIds.add(t.acpSessionId);
    } else {
      idleThreads.push(t);
    }
  }
  for (const t of idleThreads) {
    if (t.acpSessionId && !liveSessionIds.has(t.acpSessionId)) idleSessionIds.add(t.acpSessionId);
  }

  let freedBytes = 0;
  let removedFiles = 0;

  if (idleSessionIds.size > 0 || isCloud) {
    const dirs = await resolveAgentSessionDirs(ctx);

    // 1. Claude Code .jsonl files
    for (const dir of dirs.claude) {
      const files: string[] = [];
      await walkJsonl(dir, files);
      for (const f of files) {
        if (matchesClaudeFile(f, liveSessionIds)) continue;
        try {
          const st = await lstat(f);
          const matchIdle = matchesClaudeFile(f, idleSessionIds);
          if (!matchIdle && !(isCloud && st.mtimeMs < cutoff)) continue;
          await rm(f, { force: true });
          freedBytes += st.size;
          removedFiles++;
        } catch { /* gone or inaccessible */ }
      }
    }

    // 2. Codex rollout .jsonl files
    for (const dir of dirs.codex) {
      const files: string[] = [];
      await walkJsonl(dir, files);
      for (const f of files) {
        if (matchesCodexFile(f, liveSessionIds)) continue;
        try {
          const st = await lstat(f);
          const matchIdle = matchesCodexFile(f, idleSessionIds);
          if (!matchIdle && !(isCloud && st.mtimeMs < cutoff)) continue;
          await rm(f, { force: true });
          freedBytes += st.size;
          removedFiles++;
        } catch { /* gone or inaccessible */ }
      }
    }

    // 3. OpenCode SQLite DB
    const dbs = (await Promise.all(dirs.opencode.map(openCodeDatabases))).flat();
    for (const dbPath of dbs) {
      freedBytes += await pruneOpenCodeDb(dbPath, idleSessionIds, liveSessionIds, cutoff, isCloud, ctx.log);
    }
  }

  // Clear stale acpSessionId on idle threads (without bumping updatedAt) so next turn starts fresh immediately
  let prunedThreads = 0;
  for (const t of idleThreads) {
    if (!t.acpSessionId || liveSessionIds.has(t.acpSessionId)) continue;
    try {
      if (ctx.s.threads?.update) ctx.s.threads.update(t.id, { acpSessionId: undefined }, false);
      else ctx.store.threads?.put?.({ ...t, acpSessionId: undefined });
      prunedThreads++;
    } catch { /* thread removed meanwhile */ }
  }

  return { freedBytes, prunedThreads, removedFiles };
}

/** Measure agent CLI session storage (dedicated home on cloud; Labib's own thread sessions on desktop). */
export async function measureAgentSessions(ctx: CoreCtx): Promise<{ bytes: number; count: number; path: string }> {
  const isCloud = Boolean(ctx.deps?.cloud);
  const dirs = await resolveAgentSessionDirs(ctx);
  const home = ctx.deps?.homeDir ?? homedir();
  const displayPath = dirs.claude[0] ?? dirs.codex[0] ?? dirs.opencode[0] ?? join(home, '.claude', 'projects');

  const labibSessionIds = new Set<string>();
  for (const t of ctx.store.threads?.list?.() ?? []) {
    if (t.acpSessionId) labibSessionIds.add(t.acpSessionId);
  }

  let bytes = 0;
  let count = 0;

  for (const dir of dirs.claude) {
    const files: string[] = [];
    await walkJsonl(dir, files);
    for (const f of files) {
      if (!isCloud && !matchesClaudeFile(f, labibSessionIds)) continue;
      try { bytes += (await lstat(f)).size; count++; } catch { /* gone */ }
    }
  }

  for (const dir of dirs.codex) {
    const files: string[] = [];
    await walkJsonl(dir, files);
    for (const f of files) {
      if (!isCloud && !matchesCodexFile(f, labibSessionIds)) continue;
      try { bytes += (await lstat(f)).size; count++; } catch { /* gone */ }
    }
  }

  if (isCloud) {
    const dbs = (await Promise.all(dirs.opencode.map(openCodeDatabases))).flat();
    for (const dbPath of dbs) {
      const sz = await dbTotalBytes(dbPath);
      if (sz > 0) { bytes += sz; count++; }
    }
  }

  return { bytes, count, path: displayPath };
}

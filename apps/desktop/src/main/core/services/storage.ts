/**
 * Settings › Storage (`storage.summary` / `storage.clean`): how much room AppuBot takes, and clearing out what's old
 * (after T3 Code's Storage settings). Every file a chat shows lives in `<filesDir>/<id>/` (FilesService); one older
 * than `settings.storage.filesDays` is deleted with its record (0 keeps them), and so is a folder no record names any
 * more (the registry keeps the newest 5000, so the gateway can't serve an older one anyway). AppuBot's own daily log
 * files (`appubot-YYYY-MM-DD.log`) go after `logsDays`. Runs a few minutes after launch, twice a day, and when the
 * settings change; voice models and downloaded agents are only measured (Settings › Voice and Agents remove them).
 */
import { existsSync, realpathSync } from 'node:fs';
import { lstat, readdir, rm, stat, statfs } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { DiskInfo, Settings, StorageItem, StorageSummary } from '@appubot/protocol';
import type { CoreCtx } from '../context';
// LABIB: B.4: agents run as user labib with homes outside the core's data (agentDirOf)
import { agentDirOf } from '../context';
import { errMsg } from '../util';
import { measureAgentSessions, pruneIdleAgentSessions } from './agentSessions';
import { CLOUD_FILES_DIR, cloudFilesSize, copyBytes, sweepCloudFiles } from './cloudFiles';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const FIRST_SWEEP_MS = 3 * 60 * 1000;
const SWEEP_EVERY_MS = 12 * HOUR_MS;
/** a folder without a record is left this long: a file being stored writes its folder before its record */
const ORPHAN_GRACE_MS = DAY_MS;
const CACHE_MAX_AGE_MS = 7 * DAY_MS;
const INBOX_MAX_AGE_MS = 7 * DAY_MS;
const DOC_TMP_MAX_AGE_MS = HOUR_MS;
const CLOUD_TMP_MAX_AGE_MS = 48 * HOUR_MS;
const LOG_FILE = /^appubot-\d{4}-\d{2}-\d{2}\.log$/;
/** X11/runtime sockets & lock prefixes in /tmp that must never be touched */
const SYSTEM_TMP_PREFIX = /^\.(?:X|ICE|font|Test|XIM)/;
/** special directories inside filesDir that are never orphan file-ID folders */
const SPECIAL_FILES_DIRS = new Set(['.incoming', '_blobs']);

const tick = (): Promise<void> => new Promise((r) => setImmediate(r));

function safeReal(p: string): string {
  try { return realpathSync(p); } catch { return resolve(p); }
}

/** Bytes that will actually be reclaimed when deleting `dir` (only files with nlink <= 1; hardlinked blobs are counted when unlinked in sweepBlobs). */
async function uniqueFolderBytes(dir: string): Promise<number> {
  let bytes = 0;
  const walk = async (d: string): Promise<void> => {
    let entries;
    try { entries = await readdir(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = join(d, e.name);
      if (e.isDirectory()) await walk(p);
      else if (e.isFile()) {
        try {
          const st = await lstat(p);
          if (st.nlink <= 1) bytes += st.size;
        } catch { /* gone */ }
      }
    }
  };
  await walk(dir);
  return bytes;
}

/** bytes and files under `dir` (symlinks not followed, hardlinks counted once), yielding now and then so a big folder never blocks */
export async function folderSize(dir: string): Promise<{ bytes: number; count: number }> {
  let bytes = 0, count = 0, seen = 0;
  const inodes = new Set<string>();
  const walk = async (d: string): Promise<void> => {
    let entries;
    try { entries = await readdir(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = join(d, e.name);
      if (e.isDirectory()) await walk(p);
      else if (e.isFile()) {
        try {
          const st = await lstat(p);
          if (st.nlink > 1 && st.ino > 0) {
            const key = `${st.dev}:${st.ino}`;
            if (inodes.has(key)) continue;
            inodes.add(key);
          }
          bytes += st.size;
          count++;
        } catch { /* gone meanwhile */ }
      }
      if (++seen % 500 === 0) await tick();
    }
  };
  await walk(dir);
  return { bytes, count };
}

/** Delete files older than `maxAgeMs` inside a cache directory without deleting `dir` itself or following symlinks. */
async function sweepAgedDir(dir: string, now: number, maxAgeMs: number, isRoot = true): Promise<number> {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return 0; }
  let freed = 0;
  const cutoff = maxAgeMs <= 0 ? Infinity : now - maxAgeMs;
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory()) {
      freed += await sweepAgedDir(p, now, maxAgeMs, false);
      try {
        const rem = await readdir(p);
        if (rem.length === 0) await rm(p, { recursive: true, force: true });
      } catch { /* ignore */ }
    } else if (e.isFile()) {
      try {
        const st = await lstat(p);
        if (st.mtimeMs < cutoff) {
          await rm(p, { force: true });
          freed += st.size;
        }
      } catch { /* gone or inaccessible */ }
    }
  }
  if (!isRoot) {
    // parent checks emptiness
  }
  return freed;
}

export class StorageService {
  private timer?: ReturnType<typeof setTimeout>;
  private running?: Promise<StorageSummary>;
  private cleanedAt?: number;
  private freedBytes?: number;

  constructor(private ctx: CoreCtx) {
    ctx.s.settings.onChange((next, prev) => {
      const a = next.storage, b = prev.storage;
      // a shorter keep takes effect now, not at the next sweep
      const sessionShorter = (a.sessionDays ?? 0) > 0 && a.sessionDays !== b.sessionDays && ((b.sessionDays ?? 0) === 0 || (a.sessionDays ?? 0) < (b.sessionDays ?? 0));
      if ((a.filesDays && a.filesDays !== b.filesDays) || a.logsDays !== b.logsDays || (a.cloudCopyMb ?? 0) < (b.cloudCopyMb ?? 0) || sessionShorter) void this.clean().catch(() => undefined);
    });
  }

  start(): void {
    const run = (ms: number) => {
      this.timer = setTimeout(() => { void this.clean().catch(() => undefined).finally(() => run(SWEEP_EVERY_MS)); }, ms);
      this.timer.unref?.();
    };
    run(FIRST_SWEEP_MS);
  }

  stop(): void { clearTimeout(this.timer); }

  /** Filesystem capacity & pressure watermark for `dataDir` (80% high, 90% critical). */
  async measureDisk(): Promise<DiskInfo | undefined> {
    try {
      const fn = this.ctx.deps?.statfs ?? statfs;
      const st = await fn(this.ctx.paths.dataDir);
      const totalBytes = Number(st.blocks) * Number(st.bsize);
      const freeBytes = Number(st.bavail) * Number(st.bsize);
      if (!Number.isFinite(totalBytes) || totalBytes <= 0) return undefined;
      const used = Math.max(0, totalBytes - freeBytes);
      const usedPct = Math.min(100, Math.max(0, Math.round((used / totalBytes) * 1000) / 10));
      const pressure: DiskInfo['pressure'] = usedPct >= 90 ? 'critical' : usedPct >= 80 ? 'high' : 'normal';
      return { totalBytes, freeBytes, usedPct, pressure };
    } catch {
      return undefined;
    }
  }

  async summary(): Promise<StorageSummary> {
    const { dataDir, filesDir, logsDir } = this.ctx.paths;
    const measure = async (id: StorageItem['id'], path: string, withCount = false): Promise<StorageItem> => {
      const { bytes, count } = await folderSize(path);
      return withCount ? { id, bytes, count, path } : { id, bytes, path };
    };
    const items = [
      await measure('files', filesDir, true),
      await measure('logs', logsDir, true),
      // LABIB: B.4: agents run as user labib with homes outside the core's data (agentDirOf)
      await measure('voice', join(agentDirOf(this.ctx.paths), 'voice-models')),
      await measure('agents', join(agentDirOf(this.ctx.paths), 'agents')),
    ];
    // the files item counts what chats show, not the files inside their folders
    items[0] = { ...items[0]!, count: this.ctx.store.files.get().length };
    // the pages and files kept of AppuBot computers (only where there are some: a cloud computer keeps none)
    const cloudRoot = join(dataDir, CLOUD_FILES_DIR);
    const cloud = cloudFilesSize(cloudRoot);

    // Chat transcripts & compressed archives
    const threadsDir = join(dataDir, 'threads');
    const threadDirSize = await folderSize(threadsDir);
    let threadsIndexBytes = 0;
    try { threadsIndexBytes = (await lstat(join(dataDir, 'threads.json'))).size; } catch { /* none yet */ }
    const threadCount = this.ctx.store.threads?.list?.().length;
    const threads = { bytes: threadDirSize.bytes + threadsIndexBytes, ...(threadCount !== undefined ? { count: threadCount } : {}), path: threadsDir };

    // Regenerable caches (cloud browser/package caches + files/.incoming)
    const cacheDirs = [...this.cloudCacheDirs(), join(filesDir, '.incoming')];
    let cacheBytes = 0, cacheCount = 0;
    for (const d of cacheDirs) {
      const sz = await folderSize(d);
      cacheBytes += sz.bytes;
      cacheCount += sz.count;
    }
    const caches = { bytes: cacheBytes, count: cacheCount, path: cacheDirs[0]! };

    // ACP CLI agent sessions
    const sessions = await measureAgentSessions(this.ctx);

    // Filesystem pressure
    const disk = await this.measureDisk();

    return {
      items,
      ...(cloud.count ? { cloudCopies: { ...cloud, path: cloudRoot } } : {}),
      threads,
      caches,
      sessions,
      ...(disk ? { disk } : {}),
      cleanedAt: this.cleanedAt,
      freedBytes: this.freedBytes,
    };
  }

  /** One clean-up at a time; a call while one runs gets its result. */
  clean(): Promise<StorageSummary> {
    this.running ??= this.sweep().finally(() => { this.running = undefined; });
    return this.running;
  }

  private async sweep(): Promise<StorageSummary> {
    const settings: Settings['storage'] = this.ctx.s.settings.get().storage;
    const now = Date.now();
    let freed = 0;
    const runIsolated = async (label: string, fn: () => Promise<number>): Promise<void> => {
      try { freed += await fn(); }
      catch (e) { this.ctx.log.warn(`storage: ${label} sweep failed`, errMsg(e)); }
    };
    await runIsolated('files', () => this.sweepFiles(settings.filesDays, now));
    await runIsolated('logs', () => this.sweepLogs(settings.logsDays, now));
    await runIsolated('cloud-copies', async () => sweepCloudFiles(join(this.ctx.paths.dataDir, CLOUD_FILES_DIR), { maxBytes: copyBytes(settings.cloudCopyMb), now }).freed);
    await runIsolated('temp', () => this.sweepTemp(now));
    await runIsolated('caches', () => this.sweepCaches(now, CACHE_MAX_AGE_MS));
    await runIsolated('inboxes', () => this.sweepInboxes(now, INBOX_MAX_AGE_MS));
    await runIsolated('sessions', async () => (await pruneIdleAgentSessions(this.ctx, { days: settings.sessionDays ?? 14, now })).freedBytes);

    // Disk-pressure watermark: at >=80% used (high/critical), run an aggressive safe sweep
    const disk = await this.measureDisk();
    if (disk && (disk.pressure === 'high' || disk.pressure === 'critical')) {
      this.ctx.log.warn(`storage: disk pressure ${disk.pressure} (${disk.usedPct}% used); running aggressive sweep`);
      await runIsolated('pressure-caches', () => this.sweepCaches(now, 0));
      await runIsolated('pressure-inboxes', () => this.sweepInboxes(now, 0));
      const aggressiveDays = settings.sessionDays > 0 ? Math.min(settings.sessionDays, 3) : 3;
      await runIsolated('pressure-sessions', async () => (await pruneIdleAgentSessions(this.ctx, { days: aggressiveDays, now })).freedBytes);
    }

    this.cleanedAt = now;
    this.freedBytes = freed;
    if (freed) this.ctx.log.info(`storage: freed ${Math.round(freed / 1024)} KB`);
    return this.summary();
  }

  private async sweepFiles(days: number, now: number): Promise<number> {
    const dir = this.ctx.paths.filesDir;
    const records = this.ctx.store.files.get();
    const cutoff = days > 0 ? now - days * DAY_MS : -Infinity;
    const oldRecords = records.filter((r) => r.createdAt < cutoff);
    const old = new Set(oldRecords.map((r) => r.id));
    const removedHashes = new Set(oldRecords.flatMap((r) => (r.sha256 ? [r.sha256] : [])));
    const kept = new Set(records.filter((r) => !old.has(r.id)).map((r) => r.id));
    let names: string[];
    try { names = await readdir(dir); } catch { return 0; }
    let freed = 0;
    for (const name of names) {
      if (kept.has(name) || SPECIAL_FILES_DIRS.has(name)) continue;
      const p = join(dir, name);
      try {
        const st = await stat(p);
        if (!st.isDirectory()) continue;
        if (!old.has(name) && now - st.mtimeMs < ORPHAN_GRACE_MS) continue;
        const uniqueBytes = await uniqueFolderBytes(p);
        await rm(p, { recursive: true, force: true });
        freed += uniqueBytes;
      } catch (e) { this.ctx.log.warn(`storage: couldn't remove ${p}`, errMsg(e)); }
    }
    if (old.size) this.ctx.store.files.update((l) => l.filter((r) => !old.has(r.id)));
    freed += await this.sweepBlobs(now, removedHashes);
    return freed;
  }

  /** Reclaim unreferenced content-addressed blobs under `<filesDir>/_blobs/`. */
  private async sweepBlobs(now: number, removedHashes: ReadonlySet<string>): Promise<number> {
    const blobsDir = join(this.ctx.paths.filesDir, '_blobs');
    let entries;
    try { entries = await readdir(blobsDir, { withFileTypes: true }); } catch { return 0; }
    const referenced = new Set<string>();
    for (const r of this.ctx.store.files.get()) if (r.sha256) referenced.add(r.sha256);
    let freed = 0;
    for (const e of entries) {
      if (!e.isFile() || e.isSymbolicLink()) continue;
      const p = join(blobsDir, e.name);
      try {
        const st = await lstat(p);
        if (e.name.endsWith('.tmp')) {
          if (now - st.mtimeMs >= ORPHAN_GRACE_MS) {
            await rm(p, { force: true });
            freed += st.size;
          }
          continue;
        }
        // Any remaining hardlink in <filesDir>/<id>/<name> keeps the blob alive
        if (st.nlink > 1 || referenced.has(e.name)) continue;
        // Wait ORPHAN_GRACE_MS for unreferenced blobs unless explicitly dropped in this sweep
        if (!removedHashes.has(e.name) && now - st.mtimeMs < ORPHAN_GRACE_MS) continue;
        await rm(p, { force: true });
        freed += st.size;
      } catch { /* gone or inaccessible */ }
    }
    return freed;
  }

  /** Clean orphaned uploads (`.incoming/*.part`), `labib-doc-*` conversion dirs, and on cloud stale `/tmp` files. */
  private async sweepTemp(now: number): Promise<number> {
    let freed = 0;
    // 1. files/.incoming/*.part older than 24 h (leave .incoming itself intact)
    const incomingDir = join(this.ctx.paths.filesDir, '.incoming');
    try {
      const entries = await readdir(incomingDir, { withFileTypes: true });
      for (const e of entries) {
        if (!e.isFile() || !e.name.endsWith('.part')) continue;
        const p = join(incomingDir, e.name);
        try {
          const st = await lstat(p);
          if (now - st.mtimeMs < DAY_MS) continue;
          await rm(p, { force: true });
          freed += st.size;
        } catch { /* gone or busy */ }
      }
    } catch { /* no .incoming dir */ }

    // 2. Orphaned labib-doc-* temp dirs (> 1 h) and on cloud computers general stale /tmp entries (> 48 h)
    const tmpRoot = this.ctx.deps?.storageTmpDir ?? tmpdir();
    const isCloud = Boolean(this.ctx.deps?.cloud);
    const myUid = typeof process.getuid === 'function' ? process.getuid() : undefined;
    try {
      const entries = await readdir(tmpRoot, { withFileTypes: true });
      for (const e of entries) {
        const p = join(tmpRoot, e.name);
        if (e.name.startsWith('labib-doc-')) {
          try {
            const st = await lstat(p);
            if (!st.isDirectory() || st.isSymbolicLink() || now - st.mtimeMs < DOC_TMP_MAX_AGE_MS) continue;
            const { bytes } = await folderSize(p);
            await rm(p, { recursive: true, force: true });
            freed += bytes;
          } catch { /* owned by another user or already gone */ }
          continue;
        }
        if (!isCloud || SYSTEM_TMP_PREFIX.test(e.name)) continue;
        try {
          const st = await lstat(p);
          if (st.isSocket() || st.isFIFO() || st.isSymbolicLink() || st.isBlockDevice() || st.isCharacterDevice()) continue;
          if (myUid !== undefined && st.uid !== myUid) continue;
          if (now - st.mtimeMs < CLOUD_TMP_MAX_AGE_MS) continue;
          const bytes = st.isDirectory() ? (await folderSize(p)).bytes : st.size;
          await rm(p, { recursive: true, force: true });
          freed += bytes;
        } catch { /* cannot remove */ }
      }
    } catch { /* tmp dir inaccessible */ }
    return freed;
  }

  /** Safe pure-cache directories on cloud computers (never cookies, logins, credentials, or user desktop caches). */
  protected cloudCacheDirs(): string[] {
    if (!this.ctx.deps?.cloud) return [];
    const home = this.ctx.deps.homeDir ?? dirname(agentDirOf(this.ctx.paths));
    if (!home) return [];
    return [
      join(home, '.cache', 'chromium'),
      join(home, '.cache', 'google-chrome'),
      join(home, '.config', 'chromium', 'Default', 'Cache'),
      join(home, '.config', 'chromium', 'Default', 'Code Cache'),
      join(home, '.config', 'chromium', 'Default', 'GPUCache'),
      join(home, '.npm', '_cacache'),
      join(home, '.cache', 'pip'),
      join(home, '.cache', 'uv'),
      join(home, '.cache', 'yarn'),
      join(home, '.local', 'share', 'pnpm', 'store'),
    ];
  }

  private async sweepCaches(now: number, maxAgeMs: number): Promise<number> {
    if (this.ctx.deps?.clearWebCache) {
      try { await this.ctx.deps.clearWebCache(); }
      catch (e) { this.ctx.log.warn('storage: clearWebCache failed', errMsg(e)); }
    }
    let freed = 0;
    for (const dir of this.cloudCacheDirs()) {
      try { freed += await sweepAgedDir(dir, now, maxAgeMs); }
      catch { /* missing or inaccessible */ }
    }
    return freed;
  }

  /** Age out bot `inbox/` working copies (> maxAgeMs) only when a canonical `filesDir` backup still exists on disk. */
  private async sweepInboxes(now: number, maxAgeMs: number): Promise<number> {
    const bots = this.ctx.s.bots?.list?.() ?? [];
    if (!bots.length) return 0;
    const backed = new Set<string>();
    for (const r of this.ctx.store.files.get()) {
      if (!r.path || !r.storedPath || !existsSync(r.storedPath)) continue;
      backed.add(resolve(r.path));
      backed.add(safeReal(r.path));
    }
    if (!backed.size) return 0;
    const cutoff = maxAgeMs <= 0 ? Infinity : now - maxAgeMs;
    let freed = 0;
    for (const bot of bots) {
      const inbox = join(bot.workspace, 'inbox');
      let entries;
      try { entries = await readdir(inbox, { withFileTypes: true }); } catch { continue; }
      for (const e of entries) {
        if (!e.isFile() || e.isSymbolicLink()) continue;
        const p = join(inbox, e.name);
        if (!backed.has(resolve(p)) && !backed.has(safeReal(p))) continue;
        try {
          const st = await lstat(p);
          if (st.mtimeMs >= cutoff) continue;
          await rm(p, { force: true });
          freed += st.size;
        } catch { /* ignore */ }
      }
    }
    return freed;
  }

  private async sweepLogs(days: number, now: number): Promise<number> {
    const dir = this.ctx.paths.logsDir;
    const cutoff = now - days * DAY_MS;
    let names: string[];
    try { names = await readdir(dir); } catch { return 0; }
    let freed = 0;
    for (const name of names) {
      if (!LOG_FILE.test(name)) continue;
      const p = join(dir, name);
      try {
        const st = await stat(p);
        if (st.mtimeMs >= cutoff) continue;
        await rm(p, { force: true });
        freed += st.size;
      } catch (e) { this.ctx.log.warn(`storage: couldn't remove ${p}`, errMsg(e)); }
    }
    return freed;
  }
}

/**
 * Settings › Storage (`storage.summary` / `storage.clean`): how much room AppuBot takes, and clearing out what's old
 * (after T3 Code's Storage settings). Every file a chat shows lives in `<filesDir>/<id>/` (FilesService); one older
 * than `settings.storage.filesDays` is deleted with its record (0 keeps them), and so is a folder no record names any
 * more (the registry keeps the newest 5000, so the gateway can't serve an older one anyway). AppuBot's own daily log
 * files (`appubot-YYYY-MM-DD.log`) go after `logsDays`. Runs a few minutes after launch, twice a day, and when the
 * settings change. `storage.list` / `storage.remove` show what a part holds and delete what's picked there: files
 * and downloaded agents through their own services (the Library's delete, Agents' remove), voice models through
 * Voice's, and log files as they are.
 */
import { existsSync, realpathSync } from 'node:fs';
import { lstat, readdir, rm, stat, statfs } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { VOICE_MODEL_SPECS, hearingModel, providerBase, type DiskInfo, type MethodResult, type Settings, type StorageEntry, type StorageItem, type StoragePartId, type StorageSummary, type VoiceModelId } from '@appubot/protocol';
import type { CoreCtx } from '../context';
// LABIB: B.4: agents run as user labib with homes outside the core's data (agentDirOf)
import { agentDirOf } from '../context';
import { checked, seesThread, type Caller } from '../memberAccess';
import { NATIVE_AGENTS } from './nativeInstall';
import { errMsg, RpcError } from '../util';
import { measureAgentSessions, pruneIdleAgentSessions } from './agentSessions';
import { CLOUD_FILES_DIR, cloudFilesSize, copyBytes, sweepCloudFiles } from './cloudFiles';
import { VOICE_DIR } from '../store';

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
const SPECIAL_FILES_DIRS = new Set(['.incoming', '_blobs', VOICE_DIR]); // LABIB: the voices' folder (files.ts sweepVoice)
/** LABIB: the voices' folder is emptied of what is a day old this often, so nothing stays much past its day */
const VOICE_SWEEP_EVERY_MS = HOUR_MS;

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
    // LABIB: voices go a day after they were made (feedback 2026-12-21)
    const voices = () => { try { const n = this.ctx.s.files.sweepVoice(); if (n) this.ctx.log.info(`storage: deleted ${n} voice files a day old`); } catch (e) { this.ctx.log.warn('storage: voice sweep failed', errMsg(e)); } };
    voices();
    this.voiceTimer = setInterval(voices, VOICE_SWEEP_EVERY_MS);
    this.voiceTimer.unref?.();
  }

  private voiceTimer: NodeJS.Timeout | undefined;

  stop(): void { clearTimeout(this.timer); clearInterval(this.voiceTimer); }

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

  /** What one part holds, each with its size: files and logs newest first, voice models and agents biggest first. */
  async list(part: StoragePartId, caller: Caller = { role: 'owner' }): Promise<StorageEntry[]> {
    const out = part === 'files' ? this.fileEntries(caller)
      : part === 'voice' ? await this.voiceEntries()
        : part === 'agents' ? await this.agentEntries()
          : await this.logEntries();
    return part === 'files' || part === 'logs' ? out.sort((a, b) => (b.at ?? 0) - (a.at ?? 0)) : out.sort((a, b) => b.bytes - a.bytes);
  }

  /**
   * Deletes the picked entries of a part, one by one, the way their own pages do; what went and what didn't. On a
   * team's computer a person deletes only files of chats they see, and nothing else unless they are an admin.
   */
  async remove(part: StoragePartId, ids: string[], caller: Caller = { role: 'owner' }): Promise<MethodResult<'storage.remove'>> {
    const team = checked(caller);
    if (team && part !== 'files' && caller.role !== 'owner') throw new RpcError('forbidden', 'Only an admin can delete that on this computer.');
    const removed: string[] = [];
    const failed: string[] = [];
    let error: string | undefined;
    const fail = (id: string, e?: unknown) => { failed.push(id); if (e !== undefined) error ??= errMsg(e); };
    if (part === 'files') {
      const mine = ids.filter((id) => !team || seesThread(this.ctx, this.ctx.store.files.get().find((r) => r.id === id)?.threadId, caller));
      for (const id of ids) if (!mine.includes(id)) fail(id);
      if (mine.length) {
        const r = await this.ctx.s.files.remove(mine);
        removed.push(...r.deleted);
        failed.push(...r.failed);
      }
    } else if (part === 'voice') {
      const known = new Set(this.ctx.s.voice.status().models.map((m) => m.id as string));
      const old = new Set(await this.oldVoiceFolders()); // LABIB
      for (const id of ids) {
        if (!known.has(id) && !old.has(id)) { fail(id); continue; }
        try {
          if (known.has(id)) await this.ctx.s.voice.remove(id as VoiceModelId);
          else await rm(join(this.voiceRoot(), id), { recursive: true, force: true });
          removed.push(id);
        } catch (e) { fail(id, e); }
      }
      this.ctx.bus.emit('voice.status', this.ctx.s.voice.status());
    } else if (part === 'agents') {
      const root = join(this.ctx.paths.dataDir, 'agents');
      for (const id of ids) {
        if (!plainName(id)) { fail(id); continue; }
        try {
          const added = this.addedAgent(id);
          if (added) await this.ctx.s.providers.delete(added.id);
          else if ((NATIVE_AGENTS as readonly string[]).includes(id)) await this.ctx.s.providers.removeDownload(id);
          else await rm(join(root, id), { recursive: true, force: true });
          removed.push(id);
        } catch (e) { fail(id, e); }
      }
    } else {
      const dir = this.ctx.paths.logsDir;
      for (const id of ids) {
        if (!plainName(id)) { fail(id); continue; }
        try { await rm(join(dir, id), { recursive: true, force: true }); removed.push(id); } catch (e) { fail(id, e); }
      }
    }
    if (removed.length) this.ctx.log.info(`storage: removed ${removed.length} of ${part}`);
    return { removed, failed, ...(error ? { error } : {}), summary: await this.summary() };
  }

  /** the chats' files a caller sees, with their chat */
  private fileEntries(caller: Caller): StorageEntry[] {
    const out: StorageEntry[] = [];
    for (const r of this.ctx.store.files.get()) {
      const t = r.threadId ? this.ctx.s.threads.get(r.threadId) : undefined;
      if (checked(caller) && !seesThread(this.ctx, r.threadId, caller)) continue;
      out.push({
        id: r.id, name: r.name, bytes: r.size, at: r.createdAt,
        ...(t ? { threadId: t.id, botId: t.botId, ...(t.title ? { chat: t.title } : {}) } : {}),
      });
    }
    return out;
  }

  private voiceRoot(): string { return join(agentDirOf(this.ctx.paths), 'voice-models'); }

  /** LABIB: folders of speech models this version no longer has: never deleted by itself, listed so a person can */
  private async oldVoiceFolders(): Promise<string[]> {
    const mine = new Set(Object.values(VOICE_MODEL_SPECS).map((s) => s.dir));
    try { return (await readdir(this.voiceRoot(), { withFileTypes: true })).filter((d) => d.isDirectory() && !mine.has(d.name)).map((d) => d.name); } catch { return []; }
  }

  /** the speech model downloaded here (in use unless a speech service hears instead), and the ones left behind */
  private async voiceEntries(): Promise<StorageEntry[]> {
    const st = this.ctx.s.voice.status();
    const v = this.ctx.s.settings.get().voice;
    // LABIB: a speech service by API (voice.cloud's stt, a provider id) in place of this computer's model; the model of the
    // language spoken, or the one that hears until that one is here
    const used = st.supported && !v.cloud?.stt ? [hearingModel(v.language), ...st.models.map((m) => m.id)].find((id) => st.models.some((m) => m.id === id && m.phase === 'ready')) : undefined;
    const out: StorageEntry[] = st.models.filter((m) => m.phase === 'ready').map((m) => ({ id: m.id, name: m.name, bytes: m.bytes, ...(m.id === used ? { inUse: true } : {}) }));
    for (const name of await this.oldVoiceFolders()) {
      const dir = join(this.voiceRoot(), name);
      let at: number | undefined;
      try { at = (await stat(dir)).mtimeMs; } catch { continue; }
      out.push({ id: name, name, bytes: (await folderSize(dir)).bytes, at });
    }
    return out;
  }

  /** an agent added from the registry whose download is `<dataDir>/agents/<name>` */
  private addedAgent(name: string) {
    const dir = join(this.ctx.paths.dataDir, 'agents', name);
    return this.ctx.store.providers.get().find((p) => p.registry?.id === name && p.command.startsWith(dir));
  }

  /** each folder under `<dataDir>/agents`: an added agent's, a built-in's own download, or one left behind; the bots on it */
  private async agentEntries(): Promise<StorageEntry[]> {
    const root = join(this.ctx.paths.dataDir, 'agents');
    let names: string[];
    try { names = await readdir(root); } catch { return []; }
    const bots = this.ctx.s.bots.list();
    const specs = this.ctx.runtime.getProviders();
    const out: StorageEntry[] = [];
    for (const name of names) {
      const p = join(root, name);
      let st;
      try { st = await stat(p); } catch { continue; }
      if (!st.isDirectory()) continue;
      const added = this.addedAgent(name);
      const providerId = added?.id ?? ((NATIVE_AGENTS as readonly string[]).includes(name) ? name : undefined);
      const on = providerId ? bots.filter((b) => providerBase(b.providerId) === providerId).map((b) => b.name) : [];
      const { bytes } = await folderSize(p);
      out.push({
        id: name, name: added?.name ?? specs.find((x) => x.id === providerId)?.name ?? name, bytes, at: st.mtimeMs,
        ...(on.length ? { inUse: true, bots: on } : {}),
      });
    }
    return out;
  }

  /** what is in the logs folder, each file (or folder) on its own */
  private async logEntries(): Promise<StorageEntry[]> {
    const dir = this.ctx.paths.logsDir;
    let names: string[];
    try { names = await readdir(dir); } catch { return []; }
    const out: StorageEntry[] = [];
    for (const name of names) {
      const p = join(dir, name);
      try {
        const st = await stat(p);
        const bytes = st.isDirectory() ? (await folderSize(p)).bytes : st.size;
        out.push({ id: name, name, bytes, at: st.mtimeMs });
      } catch { /* gone meanwhile */ }
    }
    return out;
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

/** a name inside a folder, never a path out of it */
const plainName = (name: string): boolean => name === basename(name) && name !== '.' && name !== '..' && !name.includes('\\');

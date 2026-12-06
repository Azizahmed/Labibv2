import { afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SettingsSchema, StorageSummarySchema, type Bot, type Settings } from '@appubot/protocol';
import type { CoreCtx } from '../context';
import type { FileRecord } from '../store';
import { deepMerge, silentLogger } from '../util';
import { StorageService } from './storage';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

interface SetupOpts {
  saved?: Record<string, unknown>;
  cloud?: boolean;
  bots?: Pick<Bot, 'id' | 'workspace'>[];
  clearWebCache?: () => Promise<void>;
  usedPct?: number;
}

function setup(savedOrOpts: Record<string, unknown> | SetupOpts = {}) {
  const opts: SetupOpts = ('saved' in savedOrOpts || 'cloud' in savedOrOpts || 'bots' in savedOrOpts || 'clearWebCache' in savedOrOpts || 'usedPct' in savedOrOpts)
    ? (savedOrOpts as SetupOpts)
    : { saved: savedOrOpts as Record<string, unknown> };
  const root = mkdtempSync(join(tmpdir(), 'appubot-storage-'));
  dirs.push(root);
  const dataDir = join(root, 'data');
  const homeDir = join(root, 'home');
  const storageTmpDir = join(root, 'tmp');
  const filesDir = join(dataDir, 'files'), logsDir = join(dataDir, 'logs');
  mkdirSync(filesDir, { recursive: true });
  mkdirSync(logsDir, { recursive: true });
  mkdirSync(homeDir, { recursive: true });
  mkdirSync(storageTmpDir, { recursive: true });
  let settings = SettingsSchema.parse(opts.saved ?? {});
  let records: FileRecord[] = [];
  const listeners = new Set<(n: Settings, p: Settings) => void>();
  const usedPct = opts.usedPct ?? 40;
  const ctx = {
    deps: {
      homeDir,
      storageTmpDir,
      statfs: async () => ({ bsize: 4096, blocks: 1000, bavail: Math.round(1000 * (1 - usedPct / 100)) }),
      ...(opts.clearWebCache ? { clearWebCache: opts.clearWebCache } : {}),
      ...(opts.cloud ? { cloud: { publicUrl: 'https://c.test', controlToken: 'tok', backendUrl: 'https://b.test', backendToken: 'bt', maxLiveSessions: 2 } } : {}),
    },
    paths: { dataDir, filesDir, logsDir },
    log: silentLogger,
    store: { files: { get: () => records, update: (fn: (l: FileRecord[]) => FileRecord[]) => { records = fn(records); } } },
    s: {
      settings: {
        get: () => settings,
        update: (patch: Partial<Settings>) => { const prev = settings; settings = SettingsSchema.parse(deepMerge(prev, patch)); for (const l of listeners) l(settings, prev); },
        onChange: (fn: (n: Settings, p: Settings) => void) => { listeners.add(fn); return () => listeners.delete(fn); },
      },
      bots: { list: () => opts.bots ?? [] },
    },
  } as unknown as CoreCtx;
  const file = (id: string, ageDays: number, recorded = true, extra: Partial<FileRecord> = {}) => {
    const dir = join(filesDir, id);
    mkdirSync(dir);
    const p = join(dir, 'a.bin');
    writeFileSync(p, Buffer.alloc(1000));
    const t = (Date.now() - ageDays * DAY) / 1000;
    utimesSync(dir, t, t);
    if (recorded) records.push({ id, name: 'a.bin', mimeType: 'application/octet-stream', size: 1000, url: `/files/${id}`, storedPath: p, createdAt: Date.now() - ageDays * DAY, ...extra });
    return dir;
  };
  const log = (day: string, ageDays: number) => {
    const p = join(logsDir, `appubot-${day}.log`);
    writeFileSync(p, 'x'.repeat(100));
    const t = (Date.now() - ageDays * DAY) / 1000;
    utimesSync(p, t, t);
    return p;
  };
  return { root, homeDir, storageTmpDir, ctx, svc: new StorageService(ctx), file, log, records: () => records, settings: ctx.s.settings };
}

describe('StorageService', () => {
  it('keeps chat files by default, but removes folders no record names once they are a day old', async () => {
    const t = setup();
    const old = t.file('file_old', 400);
    const orphan = t.file('file_orphan', 3, false);
    const fresh = t.file('file_fresh_orphan', 0, false);
    const s = await t.svc.clean();
    expect(existsSync(old)).toBe(true);
    expect(existsSync(orphan)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
    expect(s.freedBytes).toBe(1000);
    expect(s.items.find((i) => i.id === 'files')).toMatchObject({ count: 1 });
  });

  it('deletes chat files older than filesDays with their records', async () => {
    const t = setup({ storage: { filesDays: 30 } });
    const old = t.file('file_old', 40);
    const recent = t.file('file_recent', 10);
    await t.svc.clean();
    expect(existsSync(old)).toBe(false);
    expect(existsSync(recent)).toBe(true);
    expect(t.records().map((r) => r.id)).toEqual(['file_recent']);
  });

  it("deletes only Labib's own logs older than logsDays", async () => {
    const t = setup({ storage: { logsDays: 7 } });
    const old = t.log('2026-01-01', 10);
    const recent = t.log('2026-01-05', 2);
    const other = join(t.ctx.paths.logsDir, 'main.log');
    writeFileSync(other, 'x');
    utimesSync(other, 0, 0);
    await t.svc.clean();
    expect(existsSync(old)).toBe(false);
    expect(existsSync(recent)).toBe(true);
    expect(existsSync(other)).toBe(true);
  });

  it('cleans up at once when a setting gets shorter', async () => {
    const t = setup();
    const old = t.file('file_old', 40);
    t.settings.update({ storage: { filesDays: 30, logsDays: 14, cloudCopyMb: 500, sessionDays: 14 } });
    await t.svc.clean();
    expect(existsSync(old)).toBe(false);
  });

  it('cleans stale .incoming/*.part and labib-doc-* dirs while keeping fresh ones and .incoming itself', async () => {
    const t = setup();
    const incoming = join(t.ctx.paths.filesDir, '.incoming');
    mkdirSync(incoming, { recursive: true });
    const oldPart = join(incoming, 'up_old.part');
    const freshPart = join(incoming, 'up_fresh.part');
    writeFileSync(oldPart, 'x'.repeat(400));
    writeFileSync(freshPart, 'y'.repeat(200));
    utimesSync(oldPart, (Date.now() - 2 * DAY) / 1000, (Date.now() - 2 * DAY) / 1000);
    utimesSync(incoming, (Date.now() - 10 * DAY) / 1000, (Date.now() - 10 * DAY) / 1000);

    const oldDoc = join(t.storageTmpDir, 'labib-doc-old');
    const freshDoc = join(t.storageTmpDir, 'labib-doc-fresh');
    mkdirSync(oldDoc); mkdirSync(freshDoc);
    writeFileSync(join(oldDoc, 'out.pdf'), 'p'.repeat(300));
    writeFileSync(join(freshDoc, 'out.pdf'), 'q'.repeat(300));
    utimesSync(oldDoc, (Date.now() - 2 * HOUR) / 1000, (Date.now() - 2 * HOUR) / 1000);

    const s = await t.svc.clean();
    expect(existsSync(incoming)).toBe(true);
    expect(existsSync(oldPart)).toBe(false);
    expect(existsSync(freshPart)).toBe(true);
    expect(existsSync(oldDoc)).toBe(false);
    expect(existsSync(freshDoc)).toBe(true);
    expect(s.freedBytes).toBe(700);
  });

  it('on cloud computers sweeps stale /tmp files (>48h) and safe caches (>7d) without touching locks, symlinks, cookies, or logins', async () => {
    const t = setup({ cloud: true });
    const oldTmp = join(t.storageTmpDir, 'scratch.tmp');
    const freshTmp = join(t.storageTmpDir, 'recent.tmp');
    const xLock = join(t.storageTmpDir, '.X99-lock');
    const linkTarget = join(t.root, 'keep.txt');
    const sym = join(t.storageTmpDir, 'symlink.tmp');
    writeFileSync(oldTmp, 'a'.repeat(500));
    writeFileSync(freshTmp, 'b'.repeat(500));
    writeFileSync(xLock, '1234');
    writeFileSync(linkTarget, 'important');
    symlinkSync(linkTarget, sym);
    const ago3d = (Date.now() - 3 * DAY) / 1000;
    utimesSync(oldTmp, ago3d, ago3d);
    utimesSync(xLock, ago3d, ago3d);

    // Safe caches vs cookies/credentials
    const cacheFile = join(t.homeDir, '.config', 'chromium', 'Default', 'Cache', 'f_0001');
    const npmCache = join(t.homeDir, '.npm', '_cacache', 'blob1');
    const cookies = join(t.homeDir, '.config', 'chromium', 'Default', 'Cookies');
    const freshCache = join(t.homeDir, '.cache', 'pip', 'fresh.whl');
    for (const f of [cacheFile, npmCache, cookies, freshCache]) {
      mkdirSync(join(f, '..'), { recursive: true });
      writeFileSync(f, 'z'.repeat(250));
    }
    const ago10d = (Date.now() - 10 * DAY) / 1000;
    utimesSync(cacheFile, ago10d, ago10d);
    utimesSync(npmCache, ago10d, ago10d);
    utimesSync(cookies, ago10d, ago10d);

    const s = await t.svc.clean();
    expect(existsSync(oldTmp)).toBe(false);
    expect(existsSync(freshTmp)).toBe(true);
    expect(existsSync(xLock)).toBe(true);
    expect(existsSync(sym)).toBe(true);
    expect(existsSync(linkTarget)).toBe(true);
    expect(existsSync(cacheFile)).toBe(false);
    expect(existsSync(npmCache)).toBe(false);
    expect(existsSync(cookies)).toBe(true);
    expect(existsSync(freshCache)).toBe(true);
    expect(s.freedBytes).toBe(1000);
  });

  it('on desktop never wipes user global ~/.npm or ~/.cache/pip, and calls clearWebCache()', async () => {
    const clearWebCache = vi.fn(async () => undefined);
    const t = setup({ cloud: false, clearWebCache });
    const npmCache = join(t.homeDir, '.npm', '_cacache', 'keep');
    const pipCache = join(t.homeDir, '.cache', 'pip', 'keep');
    for (const f of [npmCache, pipCache]) {
      mkdirSync(join(f, '..'), { recursive: true });
      writeFileSync(f, 'x'.repeat(200));
      utimesSync(f, (Date.now() - 30 * DAY) / 1000, (Date.now() - 30 * DAY) / 1000);
    }
    await t.svc.clean();
    expect(clearWebCache).toHaveBeenCalledTimes(1);
    expect(existsSync(npmCache)).toBe(true);
    expect(existsSync(pipCache)).toBe(true);
  });

  it('ages out bot inbox copies (>7d) only when canonical filesDir backup exists', async () => {
    const botRoot = mkdtempSync(join(tmpdir(), 'appubot-bot-inbox-'));
    dirs.push(botRoot);
    const inbox = join(botRoot, 'inbox');
    mkdirSync(inbox, { recursive: true });

    const backedOld = join(inbox, 'backed-old.bin');
    const backedFresh = join(inbox, 'backed-fresh.bin');
    const userPlaced = join(inbox, 'user-notes.txt');
    const missingCanonical = join(inbox, 'no-canonical.bin');
    for (const f of [backedOld, backedFresh, userPlaced, missingCanonical]) writeFileSync(f, 'w'.repeat(600));
    const ago10d = (Date.now() - 10 * DAY) / 1000;
    utimesSync(backedOld, ago10d, ago10d);
    utimesSync(userPlaced, ago10d, ago10d);
    utimesSync(missingCanonical, ago10d, ago10d);

    const t = setup({ bots: [{ id: 'bot_1', workspace: botRoot }] });
    t.file('file_backed_old', 10, true, { path: backedOld });
    t.file('file_backed_fresh', 1, true, { path: backedFresh });
    // Record pointing to missingCanonical whose storedPath does NOT exist
    t.ctx.store.files.update((l) => [...l, {
      id: 'file_gone', name: 'no-canonical.bin', mimeType: 'application/octet-stream', size: 600,
      url: '/files/file_gone', path: missingCanonical, storedPath: join(t.ctx.paths.filesDir, 'file_gone', 'no-canonical.bin'), createdAt: Date.now() - 10 * DAY,
    }]);

    const s = await t.svc.clean();
    expect(existsSync(backedOld)).toBe(false);
    expect(existsSync(backedFresh)).toBe(true);
    expect(existsSync(userPlaced)).toBe(true);
    expect(existsSync(missingCanonical)).toBe(true);
    expect(s.freedBytes).toBe(600);
  });

  it('reports disk pressure watermarks and triggers aggressive safe sweep at >=80% and >=90%', async () => {
    const botRoot = mkdtempSync(join(tmpdir(), 'appubot-pressure-inbox-'));
    dirs.push(botRoot);
    const inbox = join(botRoot, 'inbox');
    mkdirSync(inbox, { recursive: true });

    const freshBacked = join(inbox, 'fresh-backed.bin');
    const userFile = join(inbox, 'user-kept.txt');
    writeFileSync(freshBacked, 'f'.repeat(500));
    writeFileSync(userFile, 'u'.repeat(500));

    const t = setup({ cloud: true, usedPct: 92, bots: [{ id: 'bot_1', workspace: botRoot }] });
    t.file('file_fresh', 0, true, { path: freshBacked });

    const freshCache = join(t.homeDir, '.cache', 'pip', 'wheel.whl');
    const cookies = join(t.homeDir, '.config', 'chromium', 'Default', 'Cookies');
    for (const f of [freshCache, cookies]) {
      mkdirSync(join(f, '..'), { recursive: true });
      writeFileSync(f, 'c'.repeat(300));
    }

    const summary = await t.svc.clean();
    expect(StorageSummarySchema.safeParse(summary).success).toBe(true);
    expect(summary.disk?.pressure).toBe('critical');
    expect(summary.disk?.usedPct).toBe(92);
    // Aggressive sweep cleared fresh cache and fresh backed inbox copy while sparing cookies and user-placed files
    expect(existsSync(freshCache)).toBe(false);
    expect(existsSync(freshBacked)).toBe(false);
    expect(existsSync(cookies)).toBe(true);
    expect(existsSync(userFile)).toBe(true);
    expect(summary.freedBytes).toBe(800);
  });
});

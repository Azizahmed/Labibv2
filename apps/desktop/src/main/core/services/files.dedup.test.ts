import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCore, type Core } from '../app';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';
import { folderSize } from './storage';

const DAY = 24 * 60 * 60 * 1000;
const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

async function makeCore(): Promise<{ core: Core; root: string }> {
  const root = mkdtempSync(join(tmpdir(), 'labib-dedup-'));
  const core = createCore({
    paths: {
      dataDir: join(root, 'data'),
      botsRoot: join(root, 'bots'),
      filesDir: join(root, 'data', 'files'),
      logsDir: join(root, 'logs'),
      bridgePath: '/nonexistent/bridge.mjs',
    },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined,
    openTerminal: () => undefined,
    nativeNotify: () => undefined,
    statfs: async () => ({ bsize: 4096, blocks: 1_000_000, bavail: 600_000 }),
    version: '0.0.0-test',
    hostName: 'test-mac',
    log: silentLogger,
    validate: true,
    port: 0,
    quiet: true,
  });
  await core.start();
  cleanups.push(async () => {
    await core.stop();
    rmSync(root, { recursive: true, force: true });
  });
  return { core, root };
}

describe('FilesService content-addressed deduplication & blob GC', () => {
  it('deduplicates identical uploads and adopts into _blobs/<sha256> via hardlinks without hardlinking into bot inbox', async () => {
    const { core } = await makeCore();
    const bot = core.services.bots.create({ name: 'Archivist', providerId: 'claude-code' } as Parameters<typeof core.services.bots.create>[0]);
    const thread = core.services.threads.chatFor(bot.id);
    const payload = Buffer.from('duplicate-file-bytes-'.repeat(500), 'utf8');

    const a = core.services.files.upload(payload, 'first.txt', 'text/plain', thread.id);
    const b = core.services.files.upload(payload, 'second.txt', 'text/plain', thread.id);
    const incoming = core.services.files.incomingPath();
    writeFileSync(incoming, payload);
    const c = core.services.files.adopt(incoming, 'third.txt', 'text/plain', thread.id);

    const recA = core.services.files.getRecord(a.id)!;
    const recB = core.services.files.getRecord(b.id)!;
    const recC = core.services.files.getRecord(c.id)!;

    expect(recA.sha256).toBeTruthy();
    expect(recB.sha256).toBe(recA.sha256);
    expect(recC.sha256).toBe(recA.sha256);
    expect(existsSync(incoming)).toBe(false);

    const blobPath = join(core.ctx.paths.filesDir, '_blobs', recA.sha256!);
    expect(existsSync(blobPath)).toBe(true);

    const stBlob = statSync(blobPath);
    const stA = statSync(recA.storedPath);
    const stB = statSync(recB.storedPath);
    const stC = statSync(recC.storedPath);
    // All three storedPaths share the same inode as the blob
    expect(stA.ino).toBe(stBlob.ino);
    expect(stB.ino).toBe(stBlob.ino);
    expect(stC.ino).toBe(stBlob.ino);
    expect(stBlob.nlink).toBe(4);

    // Bot inbox copies MUST be independent files (never hardlinked across user boundary)
    const stInbox = statSync(recA.path!);
    expect(stInbox.ino).not.toBe(stBlob.ino);
    expect(readFileSync(recA.path!).equals(payload)).toBe(true);

    // folderSize(filesDir) deduplicates hardlinks so it counts payload once, not 4x
    const sz = await folderSize(core.ctx.paths.filesDir);
    expect(sz.bytes).toBe(payload.byteLength);
  });

  it('keeps the blob while any record references it and reclaims the blob once all references expire', async () => {
    const { core } = await makeCore();
    const payload = Buffer.from('reclaim-me-'.repeat(400), 'utf8');
    const oldAtt = core.services.files.upload(payload, 'old.txt', 'text/plain');
    const newAtt = core.services.files.upload(payload, 'new.txt', 'text/plain');

    const sha = core.services.files.getRecord(oldAtt.id)!.sha256!;
    const blobPath = join(core.ctx.paths.filesDir, '_blobs', sha);

    // Age only the first record
    core.ctx.store.files.update((l) => l.map((r) => (r.id === oldAtt.id ? { ...r, createdAt: Date.now() - 40 * DAY } : r)));
    core.services.settings.update({ storage: { ...core.services.settings.get().storage, filesDays: 30 } });
    await core.services.storage.clean();

    expect(existsSync(join(core.ctx.paths.filesDir, oldAtt.id))).toBe(false);
    expect(existsSync(blobPath)).toBe(true);
    expect(statSync(blobPath).nlink).toBe(2); // blob + newAtt

    // Now age the second record too
    core.ctx.store.files.update((l) => l.map((r) => (r.id === newAtt.id ? { ...r, createdAt: Date.now() - 40 * DAY } : r)));
    const summary = await core.services.storage.clean();
    expect(existsSync(join(core.ctx.paths.filesDir, newAtt.id))).toBe(false);
    expect(existsSync(blobPath)).toBe(false);
    expect(summary.freedBytes).toBe(payload.byteLength);
  });
});

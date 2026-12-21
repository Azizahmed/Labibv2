import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCore, type Core } from '../app';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';

const DAY = 24 * 60 * 60 * 1000;
const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

async function makeCore(): Promise<Core> {
  const root = mkdtempSync(join(tmpdir(), 'labib-voice-'));
  const core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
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
  return core;
}

// LABIB: feedback 2026-12-21: every voice in one folder, deleted a day after it was made
describe('voices', () => {
  it('keeps a recording in the voices folder alone, with nothing in the shared blobs', async () => {
    const core = await makeCore();
    const dir = core.ctx.paths.filesDir;
    const f = core.services.files.upload(new Uint8Array([1, 2, 3, 4]), 'voice-now.webm', 'audio/webm', undefined, { voice: true });
    const rec = core.services.files.getRecord(f.id)!;
    expect(rec.storedPath).toBe(join(dir, '_voice', `${f.id}-voice-now.webm`));
    expect([...readFileSync(rec.storedPath)]).toEqual([1, 2, 3, 4]);
    expect(existsSync(join(dir, f.id))).toBe(false);
    expect(rec.sha256).toBeUndefined();
  });

  it('moves a file found to be a voice message into the folder, out of its own', async () => {
    const core = await makeCore();
    const dir = core.ctx.paths.filesDir;
    const f = core.services.files.upload(new Uint8Array([9, 9]), 'note.ogg', 'audio/ogg');
    core.services.files.markVoice(f.id);
    const rec = core.services.files.getRecord(f.id)!;
    expect(rec.voice).toBe(true);
    expect(rec.storedPath).toBe(join(dir, '_voice', `${f.id}-note.ogg`));
    expect(existsSync(rec.storedPath)).toBe(true);
    expect(existsSync(join(dir, f.id))).toBe(false);
  });

  it('deletes a voice once it is a day old, with anything in the folder no record names, and leaves every other file', async () => {
    const core = await makeCore();
    const files = core.services.files;
    const now = Date.now();
    const old = files.upload(new Uint8Array([1]), 'voice-old.webm', 'audio/webm', undefined, { voice: true });
    const young = files.upload(new Uint8Array([2]), 'reply-young.ogg', 'audio/ogg', undefined, { voice: true });
    const doc = files.upload(new Uint8Array([3]), 'report.pdf', 'application/pdf');
    const oldPath = files.getRecord(old.id)!.storedPath;
    core.ctx.store.files.update((l) => l.map((r) => (r.id === old.id || r.id === doc.id ? { ...r, createdAt: now - DAY - 1000 } : r)));
    const stray = join(core.ctx.paths.filesDir, '_voice', 'file_lost-voice.webm');
    writeFileSync(stray, 'x');

    expect(files.sweepVoice(now)).toBe(1);
    expect(existsSync(oldPath)).toBe(false);
    expect(files.getRecord(old.id)).toBeUndefined();
    expect(files.getRecord(young.id)).toBeDefined();
    expect(existsSync(stray)).toBe(true);

    // a day later the young one and the stray go too; the document never does
    expect(files.sweepVoice(now + DAY + 60_000)).toBe(2);
    expect(files.getRecord(young.id)).toBeUndefined();
    expect(existsSync(stray)).toBe(false);
    expect(existsSync(files.getRecord(doc.id)!.storedPath)).toBe(true);
  });

  it('keeps voice WAVs made by voice.convert in the voices folder and out of Files', async () => {
    const core = await makeCore();
    const { encodeOggOpus } = await import('../audio/opus');
    const ogg = encodeOggOpus(new Int16Array(1600), 16_000);
    const rec = core.services.files.upload(ogg, 'voice-convert.ogg', 'audio/ogg', undefined, { voice: true });
    const wav = await core.services.voice.convert(rec.id);
    const wavRec = core.services.files.getRecord(wav.id)!;
    expect(wavRec.voice).toBe(true);
    expect(wavRec.storedPath).toBe(join(core.ctx.paths.filesDir, '_voice', `${wav.id}-voice-convert.wav`));
    expect(core.services.files.list({}).map((f) => f.id)).not.toContain(wav.id);
  });
});

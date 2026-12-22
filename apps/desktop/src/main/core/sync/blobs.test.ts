/** Files' bytes that can't come: gone on both copies, or over the size that is copied. */
import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BotSchema, type Bot } from '@appubot/protocol';
import { Store } from '../store';
import { silentLogger } from '../util';
import { digestOf } from './digest';
import { localPeer, syncWith, type SyncPeer } from './peer';
import { SyncOps } from './syncOps';

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
const ticking = (start: number) => { let t = start; return () => t++; };
/** (the limit is 256 MB; a test takes 64 bytes) */
const LIMIT = 64;
const BIG = 'x'.repeat(LIMIT + 1);

interface Copy { store: Store; sync: SyncOps; dir: string }
function copy(start: number): Copy {
  const dir = mkdtempSync(join(tmpdir(), 'labib-blobs-'));
  dirs.push(dir);
  mkdirSync(join(dir, 'Labib'), { recursive: true });
  const store = new Store(join(dir, 'data'), silentLogger);
  const sync = new SyncOps(join(dir, 'data'), silentLogger, { now: ticking(start), botsRoot: join(dir, 'Labib'), filesDir: join(dir, 'data', 'files'), hashMax: LIMIT });
  sync.attach(store);
  return { store, sync, dir };
}
const pair = () => [copy(1_800_000_000_000), copy(1_800_000_060_000)] as const;
const swap = (a: Copy, b: Copy, peer: SyncPeer = localPeer(b.sync)) => syncWith(a.sync, peer);
function addBot(c: Copy): Bot {
  const workspace = join(c.dir, 'Labib', 'writer');
  mkdirSync(workspace, { recursive: true });
  const b = BotSchema.parse({ id: 'writer', slug: 'writer', name: 'Writer', providerId: 'claude-code', workspace, createdAt: 1, updatedAt: 1 });
  c.store.bots.update((l) => [...l, b]);
  return b;
}
const at = (c: Copy, name: string) => join(c.store.bots.get()[0]!.workspace, name);
const scan = (c: Copy) => c.sync.scanAgent(c.store.bots.get()[0]!);
const put = (c: Copy, name: string, text: string) => { writeFileSync(at(c, name), text); scan(c); };
const same = (a: Copy, b: Copy) => expect(digestOf(a.sync)).toEqual(digestOf(b.sync));
/** nothing more is said by looking again, on either */
async function quiet(a: Copy, b: Copy): Promise<void> {
  scan(a); scan(b);
  await swap(a, b);
  const size = [a.sync.oplog.size, b.sync.oplog.size];
  scan(a); scan(b);
  const r = await swap(a, b);
  expect([r.sent, r.received, a.sync.oplog.size, b.sync.oplog.size]).toEqual([0, 0, ...size]);
  same(a, b);
}

describe('a file neither copy has any more', () => {
  it.each(['taken', 'given'] as const)('is not waited for (%s by the copy that drives)', async (way) => {
    const [mac, cloud] = pair();
    const [from, to] = way === 'given' ? [mac, cloud] : [cloud, mac];
    addBot(from);
    put(from, 'one.txt', 'one');
    rmSync(at(from, 'one.txt')); // gone, and the log not told yet
    const r = await swap(mac, cloud);
    if (way === 'taken') expect(r.missingThere).toHaveLength(1);
    expect(to.sync.wanted()).toEqual([]);
    expect(digestOf(to.sync).wanted).toBe(0);
    // still so after a restart
    expect(new SyncOps(join(to.dir, 'data'), silentLogger, { hashMax: LIMIT }).wanted()).toEqual([]);

    // its bytes turn up again: they are fetched
    writeFileSync(at(from, 'one.txt'), 'one');
    await swap(mac, cloud);
    expect(readFileSync(at(to, 'one.txt'), 'utf8')).toBe('one');
    expect(to.sync.wanted()).toEqual([]);
    same(mac, cloud);
  });

  it('is waited for again when a later version comes', async () => {
    const [mac, cloud] = pair();
    addBot(mac);
    put(mac, 'one.txt', 'one');
    rmSync(at(mac, 'one.txt'));
    await swap(mac, cloud);
    writeFileSync(at(mac, 'one.txt'), 'two');
    scan(mac);
    cloud.sync.receive(mac.sync.oplog.missing(cloud.sync.vector(), 1000).ops);
    expect(cloud.sync.wanted()).toHaveLength(1);
    await swap(mac, cloud);
    expect(readFileSync(at(cloud, 'one.txt'), 'utf8')).toBe('two');
  });

  it('isn’t taken for lost while the other copy only can’t be reached', async () => {
    const [mac, cloud] = pair();
    addBot(cloud);
    put(cloud, 'one.txt', 'one');
    const offline: SyncPeer = { ...localPeer(cloud.sync), blob: async () => { throw new Error('offline'); } };
    await expect(swap(mac, cloud, offline)).rejects.toThrow('offline');
    expect(mac.sync.wanted()).toHaveLength(1);
  });

  it('also when it is a chat’s file', async () => {
    const [mac, cloud] = pair();
    const storedPath = join(mac.dir, 'data', 'files', 'f1', 'plan.txt');
    mkdirSync(join(storedPath, '..'), { recursive: true });
    mac.store.files.set([{ id: 'f1', name: 'plan.txt', mimeType: 'text/plain', size: 4, url: '/files/f1', storedPath, createdAt: 1, sha256: 'a'.repeat(64) }]);
    mac.store.files.flush();
    await swap(mac, cloud);
    expect(digestOf(cloud.sync).wanted).toBe(0);
    same(mac, cloud);
  });
});

describe('a file over the size that is copied', () => {
  it('stays where it is, and is neither deleted, waited for nor said again and again', async () => {
    const [mac, cloud] = pair();
    addBot(mac);
    put(mac, 'film.mp4', BIG);
    await swap(mac, cloud);
    expect(cloud.sync.wanted()).toEqual([]);
    expect(existsSync(at(cloud, 'film.mp4'))).toBe(false);
    for (let i = 0; i < 3; i++) await quiet(mac, cloud);
    // the home up and back: the cloud computer drives nothing, and looks at its folders
    for (let i = 0; i < 3; i++) await quiet(cloud, mac);
    expect(readFileSync(at(mac, 'film.mp4'), 'utf8')).toBe(BIG);
    expect(mac.sync.tooBig()).toEqual({ count: 1, names: ['film.mp4'], limit: LIMIT });
    expect(cloud.sync.tooBig()).toEqual({ ...mac.sync.tooBig(), away: { count: 1, names: ['film.mp4'] } });

    // deleted where it is: said
    rmSync(at(mac, 'film.mp4'));
    await quiet(mac, cloud);
    expect(cloud.sync.tooBig().count).toBe(0);
  });

  it('that was small before: the old version stays where the new one can’t come, and never goes back over it', async () => {
    const [mac, cloud] = pair();
    addBot(mac);
    put(mac, 'log.txt', 'small');
    await swap(mac, cloud);
    put(mac, 'log.txt', BIG);
    for (let i = 0; i < 3; i++) await quiet(mac, cloud);
    for (let i = 0; i < 2; i++) await quiet(cloud, mac);
    expect(readFileSync(at(mac, 'log.txt'), 'utf8')).toBe(BIG);
    expect(readFileSync(at(cloud, 'log.txt'), 'utf8')).toBe('small');
    expect(readdirSync(mac.store.bots.get()[0]!.workspace)).toEqual(['log.txt']);

    // small again: it comes over the old one, with no copy beside
    put(mac, 'log.txt', 'new');
    await swap(mac, cloud);
    expect(readFileSync(at(cloud, 'log.txt'), 'utf8')).toBe('new');
    expect(readdirSync(cloud.store.bots.get()[0]!.workspace)).toEqual(['log.txt']);
  });

  it('is never written over: what the other copy makes under its name is kept beside it', async () => {
    const [mac, cloud] = pair();
    addBot(mac);
    put(mac, 'film.mp4', BIG);
    await swap(mac, cloud);
    put(cloud, 'film.mp4', 'another');
    await swap(mac, cloud);
    const here = readdirSync(mac.store.bots.get()[0]!.workspace).sort();
    expect(here).toHaveLength(2);
    expect(here.map((f) => readFileSync(at(mac, f), 'utf8')).sort()).toEqual(['another', BIG]);
    for (let i = 0; i < 2; i++) await quiet(mac, cloud);
  });

  it('under one name on both, each with its own: both stay as they are', async () => {
    const [mac, cloud] = pair();
    addBot(mac);
    put(mac, 'film.mp4', BIG);
    await swap(mac, cloud);
    put(cloud, 'film.mp4', `${BIG}longer`);
    for (let i = 0; i < 3; i++) await quiet(mac, cloud);
    expect(readFileSync(at(mac, 'film.mp4'), 'utf8')).toBe(BIG);
    expect(readFileSync(at(cloud, 'film.mp4'), 'utf8')).toBe(`${BIG}longer`);
  });

  it('in a chat or the Library: listed, not waited for', async () => {
    const [mac, cloud] = pair();
    const storedPath = join(mac.dir, 'data', 'files', 'f1', 'film.mp4');
    mkdirSync(join(storedPath, '..'), { recursive: true });
    writeFileSync(storedPath, BIG);
    mac.store.files.set([{ id: 'f1', name: 'film.mp4', mimeType: 'video/mp4', size: BIG.length, url: '/files/f1', storedPath, createdAt: 1, sha256: 'b'.repeat(64) }]);
    mac.store.files.flush();
    await swap(mac, cloud);
    expect(cloud.sync.wanted()).toEqual([]);
    expect(mac.sync.tooBig()).toEqual({ count: 1, names: ['film.mp4'], limit: LIMIT });
    expect(cloud.sync.tooBig()).toEqual({ ...mac.sync.tooBig(), away: { count: 1, names: ['film.mp4'] } });
    for (let i = 0; i < 2; i++) { await swap(mac, cloud); same(mac, cloud); }
    expect(readFileSync(storedPath, 'utf8')).toBe(BIG);
  });
});

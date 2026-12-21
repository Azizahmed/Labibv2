import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BotSchema, type CloudConnection } from '@appubot/protocol';
import type { CoreCtx } from '../context';
import { Store } from '../store';
import { silentLogger } from '../util';
import { CloudSyncLink, type CloudSyncTiming, type OpenPeer } from './cloudLink';
import { localPeer } from './peer';
import { SyncOps } from './syncOps';

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

function copy(start: number) {
  const dir = mkdtempSync(join(tmpdir(), 'labib-link-'));
  dirs.push(dir);
  const botsRoot = join(dir, 'Labib');
  mkdirSync(botsRoot, { recursive: true });
  const store = new Store(join(dir, 'data'), silentLogger);
  let t = start;
  const sync = new SyncOps(join(dir, 'data'), silentLogger, { now: () => t++, botsRoot, filesDir: join(dir, 'data', 'files') });
  sync.attach(store);
  const addBot = (id: string) => {
    const workspace = join(botsRoot, id);
    mkdirSync(workspace, { recursive: true });
    store.bots.update((l) => [...l, BotSchema.parse({ id, slug: id, name: `Agent ${id}`, providerId: 'claude-code', workspace, createdAt: 1, updatedAt: 1 })]);
    store.flush();
  };
  return { store, sync, addBot };
}

const TIMING: CloudSyncTiming = { awakeEveryMs: 60_000, awakeQuietMs: 600_000, asleepEveryMs: 6 * 3_600_000, checkEveryMs: 30_000 };
const CONN = { publicUrl: 'https://x.example', key: 'k', token: 't', deviceId: 'd', hostName: 'h', role: 'owner', pairedAt: 1 } as unknown as CloudConnection;

/** the computer's copy, its link to a cloud copy over `localPeer`, and a clock and cloud state the test moves */
function setup(o: { state?: string; paired?: boolean; openPeer?: OpenPeer } = {}) {
  const computer = copy(1_800_000_000_000);
  const cloud = copy(1_800_000_060_000);
  const world = { now: 1_800_000_000_000, state: o.state ?? 'running', paired: o.paired ?? true, opened: 0, closed: 0 };
  const ctx = {
    log: silentLogger,
    deps: { hostName: 'PC', version: '2026.12.21' },
    s: { cloudAccount: { connection: () => (world.paired ? CONN : null), status: async () => ({ computer: { state: world.state } }) } },
  } as unknown as CoreCtx;
  const openPeer: OpenPeer = o.openPeer ?? (async () => { world.opened++; return { peer: localPeer(cloud.sync), close: () => { world.closed++; } }; });
  const link = new CloudSyncLink(ctx, computer.sync, TIMING, openPeer, () => world.now);
  return { computer, cloud, world, link };
}

describe('the computer keeping the cloud computer up to date', () => {
  it('syncs at once, then while the cloud is awake every minute with changes and every ten minutes without', async () => {
    const { computer, cloud, world, link } = setup();
    computer.addBot('writer');
    expect(await link.due()).toBe(true);
    await link.round('test');
    expect(cloud.store.bots.get().map((b) => b.id)).toContain('writer');
    expect(world.closed).toBe(world.opened);

    world.now += 30_000;
    computer.addBot('ledger');
    expect(await link.due()).toBe(false); // too soon
    world.now += 30_000;
    expect(await link.due()).toBe(true);
    await link.round('test');

    world.now += 120_000; // nothing changed here: the cloud's changes are fetched less often
    expect(await link.due()).toBe(false);
    world.now += 600_000;
    expect(await link.due()).toBe(true);
  });

  it('wakes a sleeping cloud computer only every six hours, and only with something to bring', async () => {
    const { computer, world, link } = setup({ state: 'asleep' });
    computer.addBot('writer');
    expect(await link.due()).toBe(true); // never synced: once now
    await link.round('test');
    world.now += 3 * 3_600_000;
    computer.addBot('ledger');
    expect(await link.due()).toBe(false);
    world.now += 3 * 3_600_000;
    expect(await link.due()).toBe(true);
    await link.round('test');
    world.now += 7 * 3_600_000; // nothing new here: it sleeps on
    expect(await link.due()).toBe(false);
  });

  it('doesn\'t wake a sleeping cloud computer as Labib quits (it takes longer than quitting may), nor for a quiet look', async () => {
    const { computer, world, link } = setup({ state: 'asleep' });
    computer.addBot('writer');
    await link.final(500);
    expect(world.opened).toBe(0);
    world.state = 'running';
    await link.final(500);
    expect(world.opened).toBe(1);
  });

  it('does nothing without a paired cloud computer', async () => {
    const { computer, world, link } = setup({ paired: false });
    computer.addBot('writer');
    expect(await link.due()).toBe(false);
    expect(await link.round('test')).toBeNull();
    await link.final(100);
    expect(world.opened).toBe(0);
  });

  it('waits longer after each failed round, and closes the connection every time', async () => {
    let closed = 0;
    const { computer, world, link } = setup({
      openPeer: async () => ({ peer: { hello: async () => { throw new Error('offline'); } } as never, close: () => { closed++; } }),
    });
    computer.addBot('writer');
    expect(await link.round('test')).toBeNull();
    expect(closed).toBe(1);
    expect(await link.due()).toBe(false);
    world.now += 60_000;
    expect(await link.due()).toBe(true);
    await link.round('test');
    world.now += 60_000;
    expect(await link.due()).toBe(false); // two minutes now
    world.now += 60_000;
    expect(await link.due()).toBe(true);
    expect(closed).toBe(2);
  });

  it('gives the last round as Labib quits only so long, and joins one already running', async () => {
    let release: () => void = () => undefined;
    const { computer, link } = setup({
      openPeer: () => new Promise((r) => { release = () => r({ peer: { hello: async () => { throw new Error('late'); } } as never, close: () => undefined }); }),
    });
    computer.addBot('writer');
    const running = link.round('timer');
    expect(link.round('again')).toBe(running);
    const t = Date.now();
    await link.final(50);
    expect(Date.now() - t).toBeLessThan(2_000);
    release();
    expect(await running).toBeNull();
  });
});

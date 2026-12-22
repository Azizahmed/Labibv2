import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BotSchema, type CloudConnection } from '@appubot/protocol';
import type { CoreCtx } from '../context';
import { JsonFile, Store } from '../store';
import { silentLogger } from '../util';
import { CloudSyncLink, PairingRefused, type CloudSyncTiming, type OpenPeer } from './cloudLink';
import { listSource } from './dataSource';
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

const TIMING: CloudSyncTiming = { awakeEveryMs: 60_000, awakeQuietMs: 600_000, soonAfterMs: 20_000, asleepEveryMs: 6 * 3_600_000, checkEveryMs: 30_000 };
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
  /** Labib started again on the computer */
  const again = () => new CloudSyncLink(ctx, computer.sync, TIMING, openPeer, () => world.now);
  return { computer, cloud, world, link, again };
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

  it('wakes a sleeping cloud computer soon for what it must know, once, twenty seconds after the last such change', async () => {
    const { computer, cloud, world, link, again } = setup({ state: 'asleep' });
    await link.round('test');
    computer.sync.onUrgent = () => link.soon();
    computer.addBot('writer');
    world.now += 60_000;
    expect(await link.due()).toBe(false); // an agent alone waits its six hours
    const routine = (f: string, v: unknown) => computer.sync.emit([{ c: 'routines', k: 'r1', f, v }]);
    routine('schedule', '0 7 * * *');
    world.now += 15_000;
    routine('prompt', 'Morning brief');
    world.now += 15_000;
    expect(await link.due()).toBe(false); // still being written
    world.now += 5_000;
    expect(await again().due()).toBe(true); // Labib quit meanwhile: not forgotten
    expect(await link.due()).toBe(true);
    const opened = world.opened;
    await link.round('test');
    expect(world.opened).toBe(opened + 1);
    expect(cloud.sync.oplog.size).toBeGreaterThan(0);
    world.now += 60_000;
    expect(await link.due()).toBe(false);
    expect(await again().due()).toBe(false);
  });

  it('takes a routine or goal the person changed for one of those, and not what a run writes', () => {
    const { computer } = setup();
    let soon = 0;
    computer.sync.onUrgent = () => { soon++; };
    const did = (ops: { c: string; k: string; f?: string; v?: unknown }[]) => { const was = soon; computer.sync.emit(ops as never); return soon > was; };
    expect(did([{ c: 'routines', k: 'r1', f: 'id', v: 'r1' }, { c: 'routines', k: 'r1', f: 'enabled', v: true }])).toBe(true);
    expect(did([{ c: 'routines', k: 'r1', f: 'lastRunAt', v: 5 }])).toBe(false);
    expect(did([{ c: 'routines', k: 'r1', f: 'lastRunAt', v: 6 }, { c: 'routines', k: 'r1', f: 'enabled', v: false }])).toBe(false); // a one-off, done
    expect(did([{ c: 'routines', k: 'r1' }])).toBe(true); // deleted
    const goal = (g: unknown) => did([{ c: 'threads', k: 't1', f: 'goal', v: g }]);
    expect(goal({ status: 'active', startedAt: 1, turns: 0 })).toBe(true);
    expect(goal({ status: 'active', startedAt: 1, turns: 1 })).toBe(false); // its next step
    expect(goal({ status: 'paused', startedAt: 1, turns: 1 })).toBe(true);
    expect(did([{ c: 'threads', k: 't1', f: 'title', v: 'Trip' }])).toBe(false);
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

describe('a move’s own round', () => {
  it('joins none under way, and two asked at once run one after the other, each with its own look', async () => {
    const { computer, link } = setup();
    computer.addBot('writer');
    const seen: string[] = [];
    const own = (name: string) => link.own({ then: async () => { seen.push(`${name} began`); await new Promise((r) => setTimeout(r, 20)); seen.push(`${name} ended`); } });
    const timer = link.round('timer');
    await Promise.all([own('the move'), own('the phones'), timer]);
    expect(seen).toEqual(['the move began', 'the move ended', 'the phones began', 'the phones ended']);
  });
});

describe('what goes to the cloud computer for the first time', () => {
  it('routines and workflows are looked at again after the round, for a run nobody made', async () => {
    const computer = copy(1_800_000_000_000);
    const cloud = copy(1_800_000_060_000);
    const flows = new JsonFile<{ id: string; name: string }[]>(join(dirs[0]!, 'flows.json'), () => [], 150, silentLogger);
    computer.sync.attachServices([], [{ c: 'workflows', source: listSource(flows, { key: (x) => x.id, to: (x) => ({ ...x }), from: (id, r) => ({ ...(r as { name: string }), id }), order: () => 0 }) }]);
    const looked: Record<string, string[]> = {};
    const unheard = (c: string) => ({ unheard: (sent: ReadonlyMap<string, number>) => { (looked[c] ??= []).push(...sent.keys()); } });
    const ctx = {
      log: silentLogger, deps: { hostName: 'PC', version: '1' },
      s: { cloudAccount: { connection: () => CONN, status: async () => ({ computer: { state: 'running' } }) }, routines: unheard('routines'), workflows: unheard('workflows') },
    } as unknown as CoreCtx;
    const link = new CloudSyncLink(ctx, computer.sync, TIMING, async () => ({ peer: localPeer(cloud.sync), close: () => undefined }), () => 1_800_000_000_000);
    computer.store.routines.update((l) => [...l, { id: 'r1', botId: 'b', name: 'Brief', prompt: 'p', schedule: '0 9 * * *', enabled: true, createdAt: 1, updatedAt: 1 } as never]);
    computer.store.flush();
    flows.set([{ id: 'w1', name: 'Flow' }]);
    flows.flush();

    await link.round('test');
    expect(looked).toEqual({ routines: ['r1'], workflows: ['w1'] });
    await link.round('test');
    expect(looked).toEqual({ routines: ['r1'], workflows: ['w1'] }); // nothing new went: nothing to look at
  });
});

describe('before the two are one Labib', () => {
  /** the same, with a first merge the test answers for, and an account whose own cloud computer works */
  function unmerged(o: { paired?: boolean; ready?: () => Promise<boolean>; openPeer?: OpenPeer } = {}) {
    const all = setup({ paired: o.paired ?? true, ...(o.openPeer ? { openPeer: o.openPeer } : {}) });
    const merge = { done: false, isBusy: false, busy: () => merge.isBusy, ready: o.ready ?? (async () => { merge.done = true; return true; }) };
    const pairs = { n: 0 };
    const s = (all.link as unknown as { ctx: { s: Record<string, unknown> } }).ctx.s;
    s.firstMerge = merge;
    const now = Date.now();
    s.cloudAccount = {
      connection: () => (all.world.paired ? CONN : null),
      pair: async () => { pairs.n++; all.world.paired = true; },
      status: async () => ({
        signedIn: true, paired: all.world.paired,
        account: { id: 'a', email: 'a@b.co', createdAt: 0, signupsOpen: true, subscription: { status: 'active', plan: 'pro', interval: 'monthly', periodStart: now, periodEnd: now + 1e9, cancelAtPeriodEnd: false } },
        computer: { state: all.world.state, computer: { id: 'i', region: 'us', publicUrl: 'https://x.example', hostName: 'c', recentWakes: [] } },
      }),
    };
    return { ...all, merge, pairs };
  }

  it('pairs with the person’s cloud computer by itself, and again when it refused this computer', async () => {
    let refuse = false;
    const all = unmerged({ paired: false, openPeer: async () => { if (refuse) { refuse = false; throw new PairingRefused('revoked'); } return { peer: localPeer(all.cloud.sync), close: () => undefined }; } });
    expect(await all.link.due()).toBe(true);
    expect(await all.link.round('test')).not.toBeNull();
    expect(all.pairs.n).toBe(1);
    refuse = true;
    expect(await all.link.round('test')).toBeNull();
    expect(await all.link.round('test')).not.toBeNull();
    expect(all.pairs.n).toBe(2);
    await all.link.round('test');
    expect(all.pairs.n).toBe(2);
  });

  it('comes soon, waits a minute while someone works here, and says why', async () => {
    const { world, merge, link } = unmerged();
    merge.isBusy = true;
    expect(await link.due()).toBe(true);
    expect(await link.round('test')).toBeNull();
    expect([link.waiting, world.opened]).toEqual(['busy', 0]);
    expect(await link.due()).toBe(false);
    world.now += 60_000;
    merge.isBusy = false;
    expect(await link.due()).toBe(true);
    expect(await link.round('test')).not.toBeNull();
    expect(link.waiting).toBeNull();
  });

  it('doesn’t wake a cloud computer that keeps failing more than every six hours', async () => {
    const { world, link } = unmerged({ ready: async () => { throw new Error('no'); } });
    world.state = 'asleep';
    for (let i = 0; i < 3; i++) { await link.round('test'); world.now += 3_600_000; }
    expect(link.waiting).toBe('cloud');
    expect(await link.due()).toBe(false);
    world.now += 6 * 3_600_000;
    expect(await link.due()).toBe(true);
    world.now -= 6 * 3_600_000;
    world.state = 'running';
    expect(await link.due()).toBe(true);
  });
});

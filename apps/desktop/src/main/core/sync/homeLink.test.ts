/**
 * With a home (docs/HOME-DESIGN.md): the lease a move holds (runner.ts), the daily copy and the cloud computer made new
 * (cloudLink.ts), and what the cloud computer says of the home (status.ts).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CloudConnection, CloudHome, CloudRunner, CloudRunnerRequest } from '@appubot/protocol';
import type { CoreCtx } from '../context';
import { Store } from '../store';
import { silentLogger } from '../util';
import { CloudSyncLink, HOME_COPY_EVERY_MS, type OpenPeer } from './cloudLink';
import { localPeer } from './peer';
import { Runner } from './runner';
import { syncStatus } from './status';
import { SyncOps } from './syncOps';

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

describe('runs held for a move', () => {
  function setup() {
    const asks: CloudRunnerRequest[] = [];
    const clock = { now: 1_000_000 };
    const gained: (number | null)[] = [];
    const lease = { mine: true, home: undefined as CloudHome | undefined };
    const answer = (): CloudRunner => ({ shared: true, mine: lease.mine, holder: 'computer', epoch: 1, fromAt: 0, cloudWorked: false, ...(lease.home ? { home: lease.home } : {}) });
    const runner = new Runner({ kind: 'computer', ask: async (q) => { asks.push(q); return answer(); }, work: () => ({ nextDueAt: null, working: false }), log: silentLogger, now: () => clock.now });
    runner.onGained((f) => gained.push(f));
    return { runner, asks, clock, gained, lease };
  }

  it('starts nothing, covers no more than the moment of the hold, and catches up from it when the move is off', async () => {
    const { runner, asks, clock, gained } = setup();
    await runner.tick();
    gained.length = 0;
    expect(await runner.hold()).toBe(1_000_000);
    clock.now += 60_000;
    expect(await runner.mayRun(clock.now)).toBe(false);
    expect(await runner.mayStep()).toBe('later');
    await runner.tick();
    expect(asks.at(-1)!.coveredTo).toBe(1_000_000);
    runner.release();
    expect(gained).toEqual([1_000_000]); // what came due meanwhile runs now
    expect(await runner.mayRun(clock.now + 1)).toBe(true);
  });

  it('keeps a hold from before a restart, and takes nothing while it holds', async () => {
    const { runner, asks, lease } = setup();
    lease.mine = false;
    await runner.hold(500);
    await runner.tick();
    expect(asks.map((a) => a.do)).toEqual(['renew']);
    expect(asks[0]!.coveredTo).toBe(500);
  });

  it('remembers the home the answers name, and tells of a change of it', async () => {
    const { runner, lease } = setup();
    let told = 0;
    runner.onChange(() => { told++; });
    await runner.tick();
    expect(runner.home).toBeUndefined();
    const before = told;
    lease.home = { where: 'cloud', since: 5 };
    await runner.tick();
    expect(runner.home).toEqual({ where: 'cloud', since: 5 });
    expect(told).toBeGreaterThan(before);
  });
});

describe('the copy of a home that is elsewhere', () => {
  function copy(start: number) {
    const dir = mkdtempSync(join(tmpdir(), 'labib-homelink-'));
    dirs.push(dir);
    const botsRoot = join(dir, 'Labib');
    mkdirSync(botsRoot, { recursive: true });
    const store = new Store(join(dir, 'data'), silentLogger);
    let t = start;
    const sync = new SyncOps(join(dir, 'data'), silentLogger, { now: () => t++, botsRoot, filesDir: join(dir, 'data', 'files') });
    sync.attach(store);
    return { store, sync };
  }

  function setup() {
    const computer = copy(1_800_000_000_000);
    const cloud = copy(1_800_000_060_000);
    const w = { now: 1_800_000_000_000, url: 'https://one.example', paired: 'https://one.example', pairs: 0, opened: [] as string[], fail: false, state: 'running', plan: 'active' };
    const home = { known: true, where: 'cloud' as 'cloud' | 'computer', elsewhere: true, latched: null as null | object };
    const view = () => ({ signedIn: true, paired: true, account: { id: 'a', status: w.plan, subscription: { status: 'active' } }, computer: { state: w.state, noticeSeq: 0, computer: { id: 'c', publicUrl: w.url } } });
    const ctx = {
      log: silentLogger,
      deps: { hostName: 'PC', version: '1' },
      s: {
        home,
        cloudAccount: {
          connection: () => ({ publicUrl: w.paired, key: 'k', token: 't', deviceId: 'd', hostName: 'h', role: 'owner', pairedAt: 1 }) as unknown as CloudConnection,
          status: async () => view(),
          current: () => view(),
          pair: async () => { w.pairs++; w.paired = w.url; },
        },
      },
    } as unknown as CoreCtx;
    const openPeer: OpenPeer = async (info) => {
      if (w.fail) throw new Error('unreachable');
      w.opened.push(info.publicUrl);
      return { peer: localPeer(cloud.sync), close: () => undefined };
    };
    const link = () => new CloudSyncLink(ctx, computer.sync, undefined, openPeer, () => w.now);
    return { w, home, link };
  }

  it('is taken once a day, waking the cloud computer, and not between', async () => {
    const { w, home, link } = setup();
    const l = link();
    expect(await l.due()).toBe(true);
    await l.round('test');
    l.soon();
    w.now += 3_600_000;
    expect(await l.due()).toBe(false);
    w.state = 'asleep';
    w.now += HOME_COPY_EVERY_MS;
    expect(await l.due()).toBe(true);
    home.latched = {};
    expect(await l.due()).toBe(false); // a move drives its own
  });

  it('goes at once, and again until it arrives, to a cloud computer that isn’t the one last swapped with', async () => {
    const { w, link } = setup();
    await link().round('test');
    // made new: another address, holding nothing
    w.url = 'https://two.example';
    w.now += 60_000;
    w.fail = true;
    const l = link(); // (over a restart too)
    expect(await l.due()).toBe(true);
    await l.round('test');
    expect(w.pairs).toBe(1); // the pairing kept here was the old one's
    w.now += 30_000;
    expect(await l.due()).toBe(false); // not in a tight loop
    w.now += 60_000;
    expect(await l.due()).toBe(true);
    w.fail = false;
    await l.round('test');
    expect(w.opened.at(-1)).toBe('https://two.example');
    w.now += 3_600_000;
    expect(await l.due()).toBe(false);
  });

  it('is not taken while no plan works: the move back copies it', async () => {
    const { w, link } = setup();
    w.state = 'export-only';
    w.plan = 'ended';
    expect(await link().due()).toBe(false);
  });
});

describe('what the cloud computer says of the home', () => {
  const status = (home: CloudHome | undefined) => syncStatus({
    deps: { cloud: {} },
    s: { sync: { node: 'cloudcopy', tooBig: () => ({ count: 0, names: [], limit: 1 }) }, runner: { holder: { where: 'cloud' }, mine: true, home } },
  } as unknown as CoreCtx);

  it('is the lease’s answer, for a phone paired only with it', () => {
    expect(status({ where: 'cloud', since: 1 }).home).toEqual({ where: 'cloud', here: true });
    expect(status({ where: 'computer', since: 2, copy: 'mac', name: 'Studio PC' }).home).toEqual({ where: 'computer', here: false, name: 'Studio PC' });
    expect(status(undefined).home).toBeUndefined();
  });
});

/**
 * Which copy of the person's one Labib runs (docs/SYNC-PLAN.md, Phase 3): a routine's minute runs on exactly one copy,
 * whatever goes away when. The backend is a small stand-in here; apps/headless/test/runner.e2e.test.ts has the real one.
 */
import { describe, expect, it } from 'vitest';
import type { CloudRunner, CloudRunnerRequest } from '@appubot/protocol';
import { silentLogger } from '../util';
import { Runner } from './runner';

/** the lease as the backend keeps it (labib/server services/runner.ts has its own tests), for one account */
class Lease {
  holder: string | null = null;
  epoch = 0;
  coveredTo = 0;
  fromAt = 0;
  cloudWorked = true;
  down = new Set<string>();
  asks: string[] = [];
  /** the lease lapsed, as the backend's sweep does it */
  lapse(): void { if (this.holder) { this.holder = null; this.epoch++; this.fromAt = this.coveredTo; } }
  ask(copy: string) {
    return async (q: CloudRunnerRequest): Promise<CloudRunner> => {
      this.asks.push(`${copy}:${q.do}`);
      if (this.down.has(copy)) throw new Error('offline');
      const me = copy === 'cloud' ? null : copy;
      const mine = this.holder === me && (me === null || q.epoch === this.epoch);
      if (q.do === 'take') { this.holder = me; this.epoch++; this.fromAt = this.coveredTo; }
      else if (mine) { this.coveredTo = Math.max(this.coveredTo, q.coveredTo); if (q.do === 'release') this.lapse(); }
      return { shared: true, mine: q.do === 'take' || (mine && q.do !== 'release'), holder: this.holder ? 'computer' : 'cloud', epoch: this.epoch, fromAt: this.fromAt, cloudWorked: this.cloudWorked };
    };
  }
}

function setup(lease: Lease, copy: string, o: { pull?: () => Promise<boolean> } = {}) {
  const clock = { now: 1_000_000 };
  const gained: (number | null)[] = [];
  const runner = new Runner({ kind: copy === 'cloud' ? 'cloud' : 'computer', ask: lease.ask(copy), work: () => ({ nextDueAt: null, working: false }), log: silentLogger, now: () => clock.now, ...o });
  runner.onGained((f) => gained.push(f));
  return { runner, clock, gained };
}

describe('who runs', () => {
  it('is this copy alone with nothing to share it with', async () => {
    const gained: (number | null)[] = [];
    const r = new Runner({ kind: 'computer', ask: async () => null, work: () => ({ nextDueAt: null, working: false }), log: silentLogger });
    r.onGained((f) => gained.push(f));
    await r.tick();
    expect(r.mine).toBe(true);
    expect(gained).toEqual([null]);
    expect(await r.mayRun(5)).toBe(true);
  });

  it('is the computer once it has the cloud computer’s changes, and only one of them for each minute', async () => {
    const lease = new Lease();
    const cloud = setup(lease, 'cloud');
    await cloud.runner.tick();
    let pulled = false;
    const mac = setup(lease, 'mac', { pull: async () => pulled });
    await mac.runner.tick();
    expect(mac.runner.mine).toBe(false); // still without the changes: the cloud runs on
    expect(await cloud.runner.mayRun(cloud.clock.now)).toBe(true);
    pulled = true;
    await mac.runner.tick();
    expect(mac.runner.mine).toBe(true);
    expect(await mac.runner.mayRun(mac.clock.now)).toBe(false); // that minute was the cloud's
    mac.clock.now += 60_000;
    cloud.clock.now += 60_000;
    expect(await Promise.all([mac.runner.mayRun(mac.clock.now), cloud.runner.mayRun(cloud.clock.now)])).toEqual([true, false]);
  });

  it('claims a run before it starts, so none is made again when the computer dies right after', async () => {
    const lease = new Lease();
    const mac = setup(lease, 'mac', { pull: async () => true });
    await mac.runner.tick();
    const due = (mac.clock.now += 60_000);
    expect(await mac.runner.mayRun(due)).toBe(true);
    lease.lapse();
    const cloud = setup(lease, 'cloud');
    await cloud.runner.tick();
    expect(cloud.gained).toEqual([lease.fromAt]);
    expect(lease.fromAt).toBeGreaterThanOrEqual(due);
  });

  it('starts nothing while the backend can’t be asked, and catches up with it if it kept the lease', async () => {
    const lease = new Lease();
    const mac = setup(lease, 'mac', { pull: async () => true });
    await mac.runner.tick();
    lease.down.add('mac');
    const due = (mac.clock.now += 60_000);
    expect(await mac.runner.mayRun(due)).toBe(false);
    mac.clock.now += 20_000;
    lease.down.clear();
    mac.gained.length = 0;
    await mac.runner.tick();
    expect(mac.gained).toHaveLength(1);
    expect(mac.gained[0]!).toBeLessThan(due);
    // had another copy got it meanwhile, it would have run it: this one never says it did
    expect(lease.coveredTo).toBeLessThan(due);
  });

  // LABIB: a move says `hold`'s answer to the backend as what was already run, maybe before the lease was renewed
  it('holds for a move without claiming what came due while the backend couldn’t be asked, or before it ever answered', async () => {
    const lease = new Lease();
    const mac = setup(lease, 'mac', { pull: async () => true });
    lease.down.add('mac');
    await mac.runner.tick();
    expect(await mac.runner.hold()).toBe(0); // never answered: nothing was started here
    mac.runner.release();
    lease.down.clear();
    await mac.runner.tick();
    lease.down.add('mac');
    const due = (mac.clock.now += 60_000);
    expect(await mac.runner.mayRun(due)).toBe(false);
    mac.clock.now += 20_000;
    expect(await mac.runner.hold()).toBeLessThan(due);
    mac.gained.length = 0;
    mac.runner.release(); // the move didn't happen: it is caught up with here
    expect(mac.gained).toHaveLength(1);
    expect(mac.gained[0]!).toBeLessThan(due);
  });

  it('keeps the second of two routines of one minute whose question failed', async () => {
    const lease = new Lease();
    const mac = setup(lease, 'mac', { pull: async () => true });
    await mac.runner.tick();
    const due = (mac.clock.now += 60_000);
    mac.clock.now += 50;
    expect(await mac.runner.mayRun(due)).toBe(true);
    lease.down.add('mac');
    expect(await mac.runner.mayRun(due)).toBe(false);
    lease.down.clear();
    mac.gained.length = 0;
    await mac.runner.tick();
    expect(mac.gained[0]!).toBeLessThan(due);
  });

  it('goes to the last computer started, and back to the first once that one quits', async () => {
    const lease = new Lease();
    const mac = setup(lease, 'mac', { pull: async () => true });
    const pc = setup(lease, 'pc', { pull: async () => true });
    await mac.runner.tick();
    await pc.runner.tick();
    await mac.runner.tick();
    await mac.runner.tick();
    expect([mac.runner.mine, pc.runner.mine]).toEqual([false, true]);
    await pc.runner.stop();
    await mac.runner.tick();
    expect(mac.runner.mine).toBe(true);
  });

  it('takes over without the cloud’s changes after five minutes of trying, and never asks for them when it was asleep all along', async () => {
    const lease = new Lease();
    let pulls = 0;
    const mac = setup(lease, 'mac', { pull: async () => { pulls++; return false; } });
    await mac.runner.tick();
    mac.clock.now += 6 * 60_000;
    await mac.runner.tick();
    expect(mac.runner.mine).toBe(true);
    expect(pulls).toBe(2);
    lease.lapse();
    lease.cloudWorked = false;
    await mac.runner.tick();
    expect(mac.runner.mine).toBe(true);
    expect(pulls).toBe(2);
  });

  it('tells what follows the lease each time it moves, and stops being sure before another copy can have it', async () => {
    const lease = new Lease();
    const mac = setup(lease, 'mac', { pull: async () => true });
    const said: string[] = [];
    mac.runner.onChange(() => said.push(`${mac.runner.mine ? 'mine' : 'not'}${mac.runner.unsure ? ' unsure' : ''}`));
    await mac.runner.tick();
    expect(said.at(-1)).toBe('mine');
    const n = said.length;
    await mac.runner.tick();
    expect(said).toHaveLength(n); // nothing new
    lease.down.add('mac');
    mac.clock.now += 20_000;
    await mac.runner.tick();
    expect(mac.runner.unsure).toBe(false); // a short gap
    mac.clock.now += 26_000;
    await mac.runner.tick();
    expect(mac.runner.unsure).toBe(true); // well within the minute after which the cloud takes over
    expect(said.at(-1)).toBe('mine unsure');
    lease.down.clear();
    await mac.runner.tick();
    expect(said.at(-1)).toBe('mine');
    const other = setup(lease, 'pc', { pull: async () => true });
    await other.runner.tick();
    await mac.runner.tick();
    expect(said.at(-1)).toBe('not');
  });

  it('is never unsure with nothing to share it with', async () => {
    let down = false;
    let now = 1;
    const r = new Runner({ kind: 'computer', ask: async () => { if (down) throw new Error('offline'); return null; }, work: () => ({ nextDueAt: null, working: false }), log: silentLogger, now: () => now });
    await r.tick();
    down = true;
    now += 600_000;
    await r.tick();
    expect([r.alone, r.mine, r.unsure]).toEqual([true, true, false]);
  });

  it('lets a goal the person started on another copy go on there, until the lease moves', async () => {
    const lease = new Lease();
    const cloud = setup(lease, 'cloud');
    const mac = setup(lease, 'mac', { pull: async () => true });
    await mac.runner.tick();
    await cloud.runner.tick();
    const begun = cloud.runner.epoch;
    expect(await cloud.runner.mayStep()).toBe('no');
    expect(await cloud.runner.mayStep(begun)).toBe('yes');
    await mac.runner.stop();
    const pc = setup(lease, 'pc', { pull: async () => true });
    await pc.runner.tick();
    expect(await cloud.runner.mayStep(begun)).toBe('no');
    lease.down.add('cloud');
    expect(await cloud.runner.mayStep(begun)).toBe('later');
  });
});

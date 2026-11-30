import { describe, expect, it } from 'vitest';
import { IdleDetector } from './idle';

/** a detector on a fake clock, with busy reasons and the quiet set by the test */
function rig(o: { afterMs?: number | null; rest?: () => boolean } = {}) {
  let t = 1_000_000;
  let reasons: string[] = [];
  let after: number | null = o.afterMs === undefined ? 60_000 : o.afterMs;
  const rests: number[] = [];
  const d = new IdleDetector({
    now: () => t,
    busy: () => reasons,
    afterMs: () => after,
    onIdle: ({ quietMs }) => { rests.push(quietMs); return o.rest ? o.rest() : true; },
  });
  return {
    d, rests,
    advance: (ms: number) => { t += ms; },
    busy: (...r: string[]) => { reasons = r; },
    setAfter: (ms: number | null) => { after = ms; },
  };
}

describe('IdleDetector', () => {
  it('rests once the quiet has lasted the whole delay, and not before', async () => {
    const r = rig();
    r.advance(59_000);
    expect((await r.d.check()).rest).toBe(false);
    r.advance(1_000);
    const seen = await r.d.check();
    expect(seen.rest).toBe(true);
    expect(r.rests).toEqual([60_000]);
  });

  it('anything going on starts the quiet over', async () => {
    const r = rig();
    r.advance(50_000);
    r.busy('1 turn(s) running or queued');
    expect(await r.d.check()).toMatchObject({ rest: false, reasons: ['1 turn(s) running or queued'] });
    r.busy();
    r.advance(50_000);
    expect((await r.d.check()).rest).toBe(false);
    r.advance(10_000);
    expect((await r.d.check()).rest).toBe(true);
  });

  it('a touch (a message, a device call) counts as something going on', async () => {
    const r = rig();
    r.advance(59_000);
    r.d.touch('message.created');
    r.advance(30_000);
    expect((await r.d.check()).rest).toBe(false);
    expect(r.d.quietMs()).toBe(30_000);
  });

  it('never rests while resting is off', async () => {
    const r = rig({ afterMs: null });
    r.advance(10 * 3600_000);
    expect((await r.d.check()).rest).toBe(false);
    expect(r.rests).toEqual([]);
  });

  it('a rest that did not happen waits for another whole quiet', async () => {
    let allow = false;
    const r = rig({ rest: () => allow });
    r.advance(60_000);
    expect((await r.d.check()).rest).toBe(false);
    expect(r.rests).toHaveLength(1);
    r.advance(30_000);
    expect((await r.d.check()).rest).toBe(false);
    expect(r.rests).toHaveLength(1);
    allow = true;
    r.advance(30_000);
    expect((await r.d.check()).rest).toBe(true);
  });

  it('a failing look counts as busy, a failing rest as not rested', async () => {
    let t = 0;
    const d = new IdleDetector({ now: () => t, busy: () => { throw new Error('boom'); }, afterMs: () => 10, onIdle: () => true });
    t = 100;
    expect((await d.check()).reasons[0]).toMatch(/checking failed: boom/);
    const e = new IdleDetector({ now: () => t, busy: () => [], afterMs: () => 10, onIdle: () => { throw new Error('no sleeper'); } });
    t = 200;
    expect((await e.check()).rest).toBe(false);
  });

  it('looks on its timer, at most a quarter of the delay apart', async () => {
    const timers: { fn: () => void; ms: number }[] = [];
    let t = 0;
    const d = new IdleDetector({ now: () => t, busy: () => [], afterMs: () => 8_000, onIdle: () => true, setTimer: (fn, ms) => timers.push({ fn, ms }), clearTimer: () => undefined });
    d.start();
    expect(timers[0]!.ms).toBe(2_000);
    d.stop();
  });
});

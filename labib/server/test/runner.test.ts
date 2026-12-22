/** The runner lease (services/runner.ts, docs/SYNC-PLAN.md Phase 3): one copy of the person's Labib runs, and it moves without a run missed or made twice. */
import { describe, expect, it } from 'vitest';
import { CloudRunnerSchema, RUNNER_TTL_MS, type CloudRunner } from '@appubot/protocol';
import { backendTokenFor } from '../src/context';
import { pgRepo } from '../src/db/repo';
import { MINUTE } from '../src/util';
import { harness, pgSchemaUrl, subscribe, type Harness } from './helpers';

const HOUR = 60 * MINUTE;
const comp = async (h: Harness) => (await h.ctx.repo.computers.find())[0]!;

async function world(h: Harness) {
  const { token } = await subscribe(h);
  const bk = backendTokenFor(h.ctx, (await comp(h)).id);
  const ask = async (path: string, tok: string, body: Record<string, unknown>): Promise<CloudRunner> => {
    const r = await h.call('POST', path, { token: tok, body: { coveredTo: h.now(), ...body } });
    if (r.status !== 200) throw new Error(JSON.stringify(r.json));
    return CloudRunnerSchema.parse(r.json);
  };
  return {
    token, bk,
    computer: (copy: string, body: Record<string, unknown> = {}) => ask('/v1/runner', token, { copy, name: copy, ...body }),
    cloud: (body: Record<string, unknown> = {}) => ask('/v1/computer/runner', bk, body),
    beat: (body: Record<string, unknown> = {}) => h.call('POST', '/v1/computer/heartbeat', { token: bk, body: { busy: false, clients: 0, takeover: false, noticeSeq: 0, ...body } }),
    tick: async () => { await h.services.runner.sweep(); await h.worker.schedule(); await h.work(); },
  };
}

describe('the runner lease', () => {
  it('shares nothing until sync is on on the cloud computer: each runs its own, as ever', async () => {
    const h = await harness();
    const w = await world(h);
    expect(await w.computer('mac', { do: 'take' })).toMatchObject({ shared: false, mine: true });
    expect(await h.ctx.repo.runners.find()).toEqual([]);
    expect(await w.cloud()).toMatchObject({ shared: true, mine: true, holder: 'cloud' });
    expect(await w.computer('mac')).toMatchObject({ shared: true, mine: false, holder: 'cloud' });
  });

  it('goes to the computer that takes it, whose runs start after what the cloud covered; the last to take it holds it', async () => {
    const h = await harness();
    const w = await world(h);
    await w.cloud();
    const upTo = h.now() + 30_000;
    await w.cloud({ coveredTo: upTo });
    const mac = await w.computer('mac', { do: 'take' });
    expect(mac).toMatchObject({ mine: true, holder: 'computer', name: 'mac', fromAt: upTo });
    expect(await w.cloud()).toMatchObject({ mine: false, holder: 'computer' });
    const pc = await w.computer('pc', { do: 'take' });
    expect(pc.mine).toBe(true);
    // the first learns with its next ask, and can't give away what it no longer has
    expect(await w.computer('mac', { epoch: mac.epoch })).toMatchObject({ mine: false, name: 'pc' });
    expect(await w.computer('mac', { epoch: mac.epoch, do: 'release' })).toMatchObject({ mine: false, holder: 'computer' });
    expect((await w.computer('pc', { epoch: pc.epoch })).mine).toBe(true);
  });

  it('lapses a minute after the last renewal: the cloud runs what came due after it, and an old turn is not renewed', async () => {
    const h = await harness();
    const w = await world(h);
    await w.cloud();
    const mac = await w.computer('mac', { do: 'take' });
    h.advance(50_000);
    const last = h.now();
    expect((await w.computer('mac', { epoch: mac.epoch, coveredTo: last })).mine).toBe(true);
    h.advance(RUNNER_TTL_MS - 1_000);
    await w.tick();
    expect((await w.cloud()).mine).toBe(false);
    h.advance(2_000);
    await w.tick();
    expect(await w.cloud()).toMatchObject({ mine: true, fromAt: last });
    expect((await w.computer('mac', { epoch: mac.epoch })).mine).toBe(false);
  });

  it('goes to the cloud at once when Labib quits', async () => {
    const h = await harness();
    const w = await world(h);
    await w.cloud();
    const mac = await w.computer('mac', { do: 'take' });
    const at = h.now() + 5;
    expect(await w.computer('mac', { epoch: mac.epoch, do: 'release', coveredTo: at })).toMatchObject({ mine: false, holder: 'cloud' });
    expect(await w.cloud()).toMatchObject({ mine: true, fromAt: at });
  });

  it('lets the cloud sleep through routines the computer runs, and wakes it for the next one once the computer is gone', async () => {
    const h = await harness({ IDLE_MINUTES: '15' });
    const w = await world(h);
    await w.cloud();
    let mac = await w.computer('mac', { do: 'take' });
    await w.beat({ nextWakeAt: h.now() + 30 * MINUTE });
    for (let i = 0; i < 120; i++) { // two hours, the cloud's own 30-minute routine among them
      h.advance(30_000);
      mac = await w.computer('mac', { epoch: mac.epoch, nextDueAt: h.now() + 3 * HOUR });
      if (i % 4 === 0) await w.tick();
    }
    expect((await comp(h)).state).toBe('asleep');
    expect(await h.ctx.repo.accessLog.find({ action: 'instance.start' })).toEqual([]);
    h.advance(2 * MINUTE);
    await w.tick();
    expect((await comp(h)).state).toBe('asleep'); // nothing due yet
    h.advance(3 * HOUR);
    await w.tick();
    expect((await comp(h)).state).toBe('running');
  });

  it('wakes the cloud at once for a goal under way', async () => {
    const h = await harness({ IDLE_MINUTES: '15' });
    const w = await world(h);
    await w.cloud();
    const mac = await w.computer('mac', { do: 'take' });
    await w.beat();
    for (let i = 0; i < 20; i++) { h.advance(50_000); await w.computer('mac', { epoch: mac.epoch, working: true }); }
    await w.tick();
    expect((await comp(h)).state).toBe('asleep');
    await w.computer('mac', { epoch: mac.epoch, do: 'release', working: true });
    await h.work();
    expect((await comp(h)).state).toBe('running');
  });

  it('is asked for with a session or the computer’s own token only', async () => {
    const h = await harness();
    const w = await world(h);
    expect((await h.call('POST', '/v1/runner', { body: { copy: 'x', coveredTo: 1 } })).status).toBe(401);
    expect((await h.call('POST', '/v1/computer/runner', { token: w.token, body: { coveredTo: 1 } })).status).toBe(401);
    expect((await h.call('POST', '/v1/runner', { token: w.token, body: { coveredTo: 1 } })).status).toBe(400);
  });

  it('gives two computers that take it at the same moment one holder (Postgres too, when there is one)', async () => {
    const url = await pgSchemaUrl();
    const h = await harness({}, url ? await pgRepo(url) : undefined);
    const w = await world(h);
    await w.cloud();
    const got = await Promise.all(['a', 'b', 'c', 'd'].map(async (copy) => ({ copy, r: await w.computer(copy, { do: 'take' }) })));
    expect(new Set(got.map((g) => g.r.epoch)).size).toBe(4);
    const still = await Promise.all(got.map((g) => w.computer(g.copy, { epoch: g.r.epoch })));
    expect(still.filter((r) => r.mine)).toHaveLength(1);
    await h.ctx.repo.close();
  });
});

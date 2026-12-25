/**
 * The home (docs/HOME-DESIGN.md, "On the backend"): the one place an account's Labib works. It moves only by
 * `POST /v1/home`, the lease follows it, and there are never two of them.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { CloudAccountSchema, CloudHomeResponseSchema, CloudRunnerSchema, RUNNER_TTL_MS, type CloudHomeResponse, type CloudRunner } from '@appubot/protocol';
import { backendTokenFor } from '../src/context';
import { pgRepo, type Repo } from '../src/db/repo';
import { DAY, MINUTE } from '../src/util';
import { harness, pgSchemaUrl, subscribe, type Harness } from './helpers';

const HOUR = 60 * MINUTE;
const EMAIL = 'you@example.com';
const SYNC = { SYNC_ACCOUNTS: EMAIL, IDLE_MINUTES: '15' };

const repos: Repo[] = [];
afterEach(async () => { for (const r of repos.splice(0)) await r.close(); });
/** Postgres when there is one (DATABASE_URL), else memory */
async function server(env: Record<string, string> = SYNC): Promise<Harness> {
  const url = await pgSchemaUrl();
  const h = await harness(env, url ? await pgRepo(url) : undefined);
  repos.push(h.ctx.repo);
  return h;
}

const comp = async (h: Harness) => (await h.ctx.repo.computers.find({}))[0]!;
const sub = async (h: Harness) => (await h.ctx.repo.subscriptions.find({}))[0]!;
const runnerRow = async (h: Harness) => (await h.ctx.repo.runners.find({}))[0]!;
const box = (h: Harness) => [...h.compute.boxes.values()][0]!;

/** a subscriber with sync on: their computers, their cloud computer, and what happens to their plan */
async function world(env?: Record<string, string>) {
  const h = await server(env);
  let { token } = await subscribe(h);
  const id = (await comp(h)).id;
  const bk = backendTokenFor(h.ctx, id);
  const lease = async (path: string, tok: string, body: Record<string, unknown>): Promise<CloudRunner> => {
    const r = await h.call('POST', path, { token: tok, body: { coveredTo: h.now(), ...body } });
    if (r.status !== 200) throw new Error(JSON.stringify(r.json));
    return CloudRunnerSchema.parse(r.json);
  };
  const tick = async () => { await h.services.runner.sweep(); await h.worker.schedule(); await h.work(); };
  const ask = (to: 'cloud' | 'computer', copy: string, body: Record<string, unknown> = {}) => h.call('POST', '/v1/home', { token, body: { to, copy, name: copy, coveredTo: h.now(), ...body } });
  return {
    h, tick, ask,
    token: () => token,
    signInAgain: async () => { token = await h.signIn(EMAIL); },
    computer: (copy: string, body: Record<string, unknown> = {}) => lease('/v1/runner', token, { copy, name: copy, ...body }),
    cloud: (body: Record<string, unknown> = {}) => lease('/v1/computer/runner', bk, body),
    /** a move that must be made */
    async move(to: 'cloud' | 'computer', copy: string, body: Record<string, unknown> = {}): Promise<CloudHomeResponse> {
      const r = await ask(to, copy, body);
      if (r.status !== 200) throw new Error(JSON.stringify(r.json));
      return CloudHomeResponseSchema.parse(r.json);
    },
    /** a move that must be refused */
    async refused(to: 'cloud' | 'computer', copy: string, body: Record<string, unknown> = {}): Promise<void> {
      // an empty lease row is as good as none
      const lease = async () => (await h.ctx.repo.runners.find({})).map((x) => [x.home ?? null, x.epoch, x.holder]).filter(([home, epoch, holder]) => home || epoch || holder);
      const before = await lease();
      const r = await ask(to, copy, body);
      expect([r.status, r.json?.error?.code]).toEqual([409, 'conflict']);
      expect(await lease()).toEqual(before);
    },
    beat: (body: Record<string, unknown> = {}) => h.call('POST', '/v1/computer/heartbeat', { token: bk, body: { busy: false, clients: 0, takeover: false, noticeSeq: 0, ...body } }),
    account: async () => CloudAccountSchema.parse((await h.call('GET', '/v1/account', { token })).json),
    /** the plan is cancelled and its period runs out */
    async end() {
      await h.ctx.repo.subscriptions.update((await sub(h)).id, { cancelAtPeriodEnd: true });
      h.advance(30 * DAY + 1000);
      await tick();
      expect((await sub(h)).status).toBe('expired');
    },
    /** the card kept failing: past its days of grace */
    async hold() {
      await h.ctx.repo.subscriptions.update((await sub(h)).id, { status: 'past_due', periodEnd: h.now() - 1, pastDueEndsAt: h.now() - 1 });
      h.advance(10 * MINUTE);
      await tick();
      expect((await sub(h)).status).toBe('on_hold');
    },
    async payAgain() {
      const co = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } });
      await h.pay(co.json.sessionId);
      await h.work();
    },
  };
}
type World = Awaited<ReturnType<typeof world>>;

/** synced, and moved up from the Mac */
async function inCloud(env?: Record<string, string>): Promise<World> {
  const w = await world(env);
  await w.cloud();
  await w.computer('mac', { do: 'take' });
  await w.move('cloud', 'mac');
  return w;
}
/** the cloud computer's idle quarter hour passes and it goes to sleep */
async function sleeps(w: World, beat: Record<string, unknown> = {}): Promise<void> {
  await w.beat(beat);
  w.h.advance(16 * MINUTE);
  await w.tick();
  expect((await comp(w.h)).state).toBe('asleep');
}

describe('an account that never moved', () => {
  it('has no home anywhere, and the lease decides as before', async () => {
    const w = await world();
    await w.cloud();
    const mac = await w.computer('mac', { do: 'take' });
    expect(mac).toMatchObject({ shared: true, mine: true, holder: 'computer' });
    expect(mac).not.toHaveProperty('home');
    expect(await w.cloud()).not.toHaveProperty('home');
    expect(await w.account()).not.toHaveProperty('home');
    w.h.advance(2 * MINUTE);
    await w.tick();
    expect(await w.cloud()).toMatchObject({ mine: true, holder: 'cloud' });
  });

  it('without sync, never gets one', async () => {
    const w = await world({});
    await w.refused('computer', 'mac');
    await w.cloud(); // (a cloud computer that shares the lease has begun to sync: SYNC_ACCOUNTS says for whom it begins)
    expect((await w.account()).sync).toBe(true);
    const other = await world({});
    await other.refused('cloud', 'mac');
    await other.refused('computer', 'mac');
    await other.end();
    expect(await other.computer('mac', { do: 'take' })).toEqual({ shared: false, mine: true, holder: 'computer', epoch: 0, fromAt: expect.any(Number), cloudWorked: false });
    await other.refused('computer', 'mac');
    expect(await other.account()).not.toHaveProperty('home');
  });
});

describe('the move up', () => {
  it('makes the cloud the home, and hands it the lease with what the computer covered', async () => {
    const w = await world();
    await w.cloud();
    const mac = await w.computer('mac', { do: 'take' });
    const at = w.h.now() + 20_000;
    const r = await w.move('cloud', 'mac', { coveredTo: at });
    expect(r.home).toEqual({ where: 'cloud', since: expect.any(Number) });
    expect(r.runner).toMatchObject({ shared: true, mine: false, holder: 'cloud', epoch: mac.epoch + 1, fromAt: at, home: r.home });
    expect(await w.cloud()).toMatchObject({ mine: true, fromAt: at, home: r.home });
    expect((await w.account()).home).toEqual(r.home);
  });

  it('asked again, answers the same and moves nothing, whatever the plan does meanwhile', async () => {
    const w = await inCloud();
    const first = await w.move('cloud', 'mac');
    w.h.advance(MINUTE);
    expect(await w.move('cloud', 'mac')).toEqual(first);
    await w.end();
    const later = await w.move('cloud', 'mac');
    expect([later.home, later.runner.epoch]).toEqual([first.home, first.runner.epoch]);
  });

  it('is refused until the cloud computer syncs', async () => {
    const w = await world();
    await w.refused('cloud', 'mac');
    await w.cloud();
    expect((await w.move('cloud', 'mac')).home.where).toBe('cloud');
  });

  it('is refused once the plan is on hold, and once it ended', async () => {
    const w = await world();
    await w.cloud();
    await w.hold();
    await w.refused('cloud', 'mac');
    const x = await world();
    await x.cloud();
    await x.end();
    await x.refused('cloud', 'mac');
  });

  it('is made while a failed payment is tried again', async () => {
    const w = await world();
    await w.cloud();
    await w.h.ctx.repo.subscriptions.update((await sub(w.h)).id, { status: 'past_due', pastDueEndsAt: w.h.now() + 3 * DAY });
    expect((await w.move('cloud', 'mac')).home.where).toBe('cloud');
  });

  it('is refused to a computer that isn’t the home, unless the person says it takes its place', async () => {
    const w = await world();
    await w.cloud();
    await w.move('computer', 'mac');
    await w.refused('cloud', 'pc');
    expect((await w.move('cloud', 'pc', { instead: true })).home.where).toBe('cloud');
  });
});

describe('the home in the cloud', () => {
  it('runs the cloud computer alone: no computer gets the lease, whatever it asks', async () => {
    const w = await inCloud();
    const { epoch } = await runnerRow(w.h);
    for (const body of [{ do: 'take' }, { do: 'renew', epoch }, { do: 'release', epoch }, { do: 'take', working: true }]) {
      for (const copy of ['mac', 'pc']) expect(await w.computer(copy, body)).toMatchObject({ shared: true, mine: false, holder: 'cloud', epoch, home: { where: 'cloud' } });
    }
    w.h.advance(HOUR);
    await w.tick();
    expect(await w.cloud()).toMatchObject({ shared: true, mine: true, holder: 'cloud', epoch });
    expect(await runnerRow(w.h)).toMatchObject({ holder: null, epoch });
  });

  it('wakes the cloud computer for a routine', async () => {
    const w = await inCloud();
    await sleeps(w, { nextWakeAt: w.h.now() + HOUR });
    w.h.advance(HOUR);
    await w.tick();
    expect((await comp(w.h)).state).toBe('running');
  });

  it('wakes a sleeping one at once for a goal the computer leaves it', async () => {
    const w = await world();
    await w.cloud();
    const mac = await w.computer('mac', { do: 'take' });
    await w.beat();
    for (let i = 0; i < 20; i++) { w.h.advance(50_000); await w.computer('mac', { epoch: mac.epoch }); }
    await w.tick();
    expect((await comp(w.h)).state).toBe('asleep');
    await w.move('cloud', 'mac', { working: true });
    await w.h.work();
    expect((await comp(w.h)).state).toBe('running');
  });
});

describe('the plan ended, or on hold, with the home in the cloud', () => {
  for (const how of ['end', 'hold'] as const) {
    it(`runs nothing anywhere (${how})`, async () => {
      const w = await inCloud();
      const { epoch } = await runnerRow(w.h);
      await w[how]();
      expect((await comp(w.h)).state).toBe(how === 'end' ? 'export-only' : 'on-hold');
      for (const copy of ['mac', 'pc']) expect(await w.computer(copy, { do: 'take' })).toMatchObject({ shared: true, mine: false, epoch, home: { where: 'cloud' } });
      expect(await w.cloud()).toMatchObject({ shared: true, mine: false, home: { where: 'cloud' } });
      expect((await w.account()).home?.where).toBe('cloud');
    });
  }

  it('gives the home to the computer that asks, which runs what came due after the cloud stopped', async () => {
    const w = await inCloud();
    const covered = w.h.now() + 40_000;
    await w.cloud({ coveredTo: covered });
    await w.end();
    await w.cloud(); // up for a copy: it covers nothing more
    const before = await runnerRow(w.h);
    const r = await w.move('computer', 'mac', { nextDueAt: covered + HOUR });
    expect(r.home).toEqual({ where: 'computer', since: expect.any(Number), copy: 'mac', name: 'mac' });
    expect(r.runner).toMatchObject({ shared: true, mine: true, holder: 'computer', name: 'mac', epoch: before.epoch + 1, fromAt: covered });
    w.h.advance(MINUTE);
    expect(await w.move('computer', 'mac')).toEqual(r);
    expect((await w.account()).home).toEqual(r.home);
  });

  it('gives it to one of two computers that ask at once', async () => {
    const w = await inCloud();
    await w.end();
    const got = await Promise.all(['a', 'b', 'c', 'd'].map(async (copy) => ({ copy, r: await w.ask('computer', copy) })));
    const won = got.filter((g) => g.r.status === 200);
    expect(won).toHaveLength(1);
    expect(got.filter((g) => g.r.json?.error?.code === 'conflict')).toHaveLength(3);
    for (const g of got) expect((await w.computer(g.copy, { do: 'take' })).mine).toBe(g.copy === won[0]!.copy);
    expect((await runnerRow(w.h)).homeCopy).toBe(won[0]!.copy);
  });

  it('keeps the home in the cloud after it is deleted, until a computer asks to be it', async () => {
    const w = await inCloud();
    await w.end();
    w.h.advance(61 * DAY);
    await w.tick(); await w.tick();
    expect((await comp(w.h)).state).toBe('deleted');
    await w.signInAgain();
    expect(await w.computer('mac', { do: 'take' })).toMatchObject({ shared: true, mine: false, home: { where: 'cloud' } });
    expect((await w.account()).home?.where).toBe('cloud');
    expect((await w.move('computer', 'mac')).home).toMatchObject({ where: 'computer', copy: 'mac' });
    expect((await w.computer('mac')).mine).toBe(true);
  });

  it('is the cloud’s to run again when they pay before anyone moved it back', async () => {
    const w = await inCloud();
    await w.end();
    await w.payAgain();
    expect(await w.cloud()).toMatchObject({ mine: true, home: { where: 'cloud' } });
    expect((await w.computer('mac', { do: 'take' })).mine).toBe(false);
  });

  it('refuses the move back while the plan works', async () => {
    const w = await inCloud();
    await w.refused('computer', 'mac');
    await w.refused('computer', 'mac', { instead: true });
    await w.h.ctx.repo.subscriptions.update((await sub(w.h)).id, { status: 'past_due', pastDueEndsAt: w.h.now() + 3 * DAY });
    await w.refused('computer', 'mac');
  });
});

describe('the home on a computer', () => {
  async function moved(): Promise<World> {
    const w = await inCloud();
    await w.end();
    await w.move('computer', 'mac');
    return w;
  }

  it('is that computer’s, on or off: its lease never lapses, and no other copy gets it', async () => {
    const w = await moved();
    const { epoch } = await runnerRow(w.h);
    w.h.advance(RUNNER_TTL_MS + 7 * DAY);
    await w.tick();
    expect(await w.computer('pc', { do: 'take' })).toMatchObject({ shared: true, mine: false, holder: 'computer', name: 'mac', epoch, home: { where: 'computer', copy: 'mac' } });
    expect(await w.cloud()).toMatchObject({ shared: true, mine: false, holder: 'computer' });
    expect(await w.computer('mac', { epoch })).toMatchObject({ mine: true, epoch });
    expect((await w.computer('mac', { do: 'take' })).mine).toBe(true);
    expect((await w.computer('mac', { epoch: (await runnerRow(w.h)).epoch, do: 'release' })).mine).toBe(true);
    w.h.advance(HOUR);
    await w.tick();
    expect(await runnerRow(w.h)).toMatchObject({ holder: 'mac', home: 'computer' });
  });

  it('runs what came due after what it had covered, when Labib opens again', async () => {
    const w = await moved();
    const epoch = (await runnerRow(w.h)).epoch;
    w.h.advance(HOUR);
    const quit = w.h.now();
    await w.computer('mac', { epoch, do: 'release' });
    // (the clock goes on while it asks: up to some milliseconds after `quit`)
    const { coveredTo } = await runnerRow(w.h);
    expect(coveredTo).toBeGreaterThanOrEqual(quit);
    expect(coveredTo - quit).toBeLessThan(MINUTE);
    w.h.advance(DAY);
    // it asks with no turn of its own yet
    expect(await w.computer('mac')).toMatchObject({ mine: true, fromAt: coveredTo, epoch });
    expect(await w.computer('mac', { epoch })).toMatchObject({ mine: true, fromAt: coveredTo });
  });

  it('keeps it when the plan is bought again, with a cloud computer that runs nothing scheduled and isn’t woken for it', async () => {
    const w = await moved();
    await w.payAgain();
    expect((await comp(w.h)).state).toBe('running');
    expect(await w.cloud()).toMatchObject({ mine: false, home: { where: 'computer', copy: 'mac' } });
    expect((await w.computer('mac')).mine).toBe(true);
    await sleeps(w, { nextWakeAt: w.h.now() + HOUR });
    w.h.advance(HOUR);
    await w.computer('mac', { nextDueAt: w.h.now(), working: true });
    await w.tick();
    expect((await comp(w.h)).state).toBe('asleep');
    // until the new move up is done
    expect((await w.move('cloud', 'mac')).home.where).toBe('cloud');
    expect(await w.cloud()).toMatchObject({ mine: true });
  });

  it('goes to another computer only when the person says so, and repeating it moves nothing', async () => {
    const w = await moved();
    await w.refused('computer', 'pc');
    const r = await w.move('computer', 'pc', { instead: true });
    expect(r.home).toMatchObject({ where: 'computer', copy: 'pc' });
    expect(await w.move('computer', 'pc', { instead: true })).toEqual(r);
    expect((await w.computer('mac', { do: 'take' })).mine).toBe(false);
    expect((await w.computer('pc')).mine).toBe(true);
  });

  it('is a computer’s with no cloud computer at all, and stays so after the sync list is gone', async () => {
    const h = await server();
    const token = await h.signIn(EMAIL);
    const at = { coveredTo: h.now(), copy: 'mac', name: 'mac' };
    expect((await h.call('POST', '/v1/home', { token, body: { ...at, to: 'cloud' } })).json.error.code).toBe('conflict');
    expect((await h.call('POST', '/v1/home', { token, body: { ...at, to: 'computer' } })).status).toBe(200);
    expect((await h.call('POST', '/v1/runner', { token, body: at })).json).toMatchObject({ shared: true, mine: true, holder: 'computer', home: { where: 'computer' } });
    expect((await h.call('POST', '/v1/runner', { token, body: { ...at, copy: 'pc' } })).json).toMatchObject({ shared: true, mine: false });
    h.ctx.config.syncAccounts.emails.length = 0;
    expect((await h.call('GET', '/v1/account', { token })).json).toMatchObject({ sync: true, home: { where: 'computer', copy: 'mac' } });
  });

  it('gives one home to two computers that ask at once, the first time', async () => {
    const w = await world();
    await w.cloud();
    const got = await Promise.all(['a', 'b'].map((copy) => w.ask('computer', copy)));
    expect(got.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('stays one when a computer takes the lease as another moves up', async () => {
    const w = await world();
    await w.cloud();
    await Promise.all([w.ask('cloud', 'mac'), w.computer('pc', { do: 'take' }), w.computer('pc', { do: 'take' })]);
    expect(await runnerRow(w.h)).toMatchObject({ home: 'cloud', holder: null });
  });

  it('is asked for with a session, naming the computer', async () => {
    const w = await world();
    expect((await w.h.call('POST', '/v1/home', { body: { to: 'computer', copy: 'x', coveredTo: 1 } })).status).toBe(401);
    expect((await w.h.call('POST', '/v1/home', { token: backendTokenFor(w.h.ctx, (await comp(w.h)).id), body: { to: 'computer', copy: 'x', coveredTo: 1 } })).status).toBe(401);
    expect((await w.h.call('POST', '/v1/home', { token: w.token(), body: { to: 'computer', coveredTo: 1 } })).status).toBe(400);
  });
});

describe('a plan that ends while an agent works', () => {
  const working = { busy: true, busyWhy: ['1 turn'] };
  /** the period runs out (or the card fails for good) just after the computer said `said` */
  async function over(w: World, said: Record<string, unknown>, how: 'end' | 'hold' = 'end'): Promise<void> {
    if (how === 'end') await w.h.ctx.repo.subscriptions.update((await sub(w.h)).id, { cancelAtPeriodEnd: true });
    else await w.h.ctx.repo.subscriptions.update((await sub(w.h)).id, { status: 'past_due', pastDueEndsAt: w.h.now() + 30 * DAY });
    w.h.advance(30 * DAY + 1000);
    await w.beat(said);
    await w.tick();
  }
  const minute = async (w: World, said: Record<string, unknown>) => { w.h.advance(MINUTE); await w.beat(said); await w.tick(); };

  for (const how of ['end', 'hold'] as const) {
    it(`lets it finish, starting nothing new, then stops (${how})`, async () => {
      const w = await inCloud();
      await over(w, working, how);
      for (let i = 0; i < 5; i++) await minute(w, working);
      expect(box(w.h).status).toBe('running');
      expect((await comp(w.h)).state).toBe('running');
      const covered = (await runnerRow(w.h)).coveredTo;
      expect(await w.cloud()).toMatchObject({ mine: false });
      expect((await runnerRow(w.h)).coveredTo).toBe(covered);
      // two places never work
      await w.refused('computer', 'mac');
      await minute(w, { busy: false, busyWhy: [] });
      await minute(w, { busy: false, busyWhy: [] });
      expect(box(w.h).status).toBe('stopped');
      expect((await comp(w.h)).state).toBe(how === 'end' ? 'export-only' : 'on-hold');
      expect((await w.move('computer', 'mac')).home.where).toBe('computer');
    });
  }

  it('doesn’t wait for a chat that only waits for an answer', async () => {
    const asking = { busy: true, busyWhy: ['1 waiting for an answer'] };
    const w = await inCloud();
    await over(w, asking);
    await minute(w, asking);
    expect(box(w.h).status).toBe('stopped');
    expect((await comp(w.h)).state).toBe('export-only');
    expect((await w.move('computer', 'mac')).home.where).toBe('computer');
  });

  it('stops after 30 minutes, whatever the computer says', async () => {
    const w = await inCloud();
    await over(w, working);
    for (let i = 0; i < 28; i++) await minute(w, working);
    expect(box(w.h).status).toBe('running');
    for (let i = 0; i < 3; i++) await minute(w, working);
    expect(box(w.h).status).toBe('stopped');
    expect((await comp(w.h)).state).toBe('export-only');
    // and nothing wakes it again
    await w.beat({ ...working, nextWakeAt: w.h.now() });
    w.h.advance(10 * MINUTE);
    await w.tick();
    expect(box(w.h).status).toBe('stopped');
  });

  it('keeps all its tries for stopping after the wait', async () => {
    const w = await inCloud();
    await over(w, working);
    for (let i = 0; i < 28; i++) await minute(w, working);
    w.h.compute.failNext = 'the host didn’t answer';
    for (let i = 0; i < 3; i++) await minute(w, working);
    expect(w.h.logs.filter((l) => l.includes('computer.stop') && l.includes('attempt 1 failed'))).toHaveLength(1);
    w.h.compute.failNext = null;
    for (let i = 0; i < 10; i++) await minute(w, working);
    expect(box(w.h).status).toBe('stopped');
  });

  it('counts a computer from before it said why as working', async () => {
    const w = await inCloud();
    await over(w, { busy: true });
    expect(box(w.h).status).toBe('running');
  });

  it('doesn’t wait for a screen watched or a channel left connected', async () => {
    const w = await inCloud();
    await over(w, { busy: true, busyWhy: ['1 watching the screen', '2 chat channels connected'] });
    expect(box(w.h).status).toBe('stopped');
  });

  it('that never had a home ends where it ran: the cloud, starting nothing new', async () => {
    const w = await world();
    await w.cloud();
    const row = await runnerRow(w.h);
    expect(row).toMatchObject({ holder: null });
    expect(row.home ?? null).toBeNull();
    await w.beat(working);
    await w.h.ctx.repo.subscriptions.update((await sub(w.h)).id, { status: 'expired' });
    expect(await w.cloud()).toMatchObject({ mine: false, home: { where: 'cloud' } });
    expect((await runnerRow(w.h)).home).toBe('cloud');
  });

  it('that never had a home leaves a computer that runs it alone', async () => {
    const w = await world();
    await w.cloud();
    await w.computer('mac', { do: 'take' });
    await w.h.ctx.repo.subscriptions.update((await sub(w.h)).id, { status: 'expired' });
    await w.cloud();
    expect(await runnerRow(w.h)).toMatchObject({ holder: 'mac' });
    expect((await runnerRow(w.h)).home ?? null).toBeNull();
  });

  it('doesn’t wait for an account whose home isn’t the cloud, or one without sync', async () => {
    const w = await world();
    await w.cloud();
    await over(w, working);
    expect(box(w.h).status).toBe('stopped');
    const x = await world({});
    await over(x, working);
    expect(box(x.h).status).toBe('stopped');
  });
});

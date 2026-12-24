/**
 * The rest of docs/HOME-PLAN.md, "Every case", on two real cores and the real backend. A move cut at a step is
 * homeCuts.*.e2e.test.ts; a subscriber who never had a computer is homeCases.e2e.test.ts.
 */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Core } from '../../desktop/src/main/core/app';
import { DAY } from '../../../labib/server/src/util';
import {
  agent, asked, backendHome, computerRow, endPlan, everyKind, finishCloud, folderFile, hasAll, later, look, lookUntil,
  memoryLine, movedBack, movedUp, onceRoutine, oneAtMost, runsOn, say, seen, sha, telegram, texts, until, write, type Thing,
} from './cuts';
import { atPeer, stopTwo, two, use, watchAsks } from './moves';
import { settled, twoCopies, type Copy, type TwoCopies } from './twoCopies';

afterEach(stopTwo);

/** what the computer's disk says is free */
let free = Number.MAX_SAFE_INTEGER;
const disk = { statfs: async () => ({ bsize: 1, blocks: Number.MAX_SAFE_INTEGER, bavail: free }) };
afterEach(() => { free = Number.MAX_SAFE_INTEGER; });

/** subscribed, with something of every kind on the computer; `before` the move up begins */
async function subscribed(before: (t: TwoCopies) => void = () => undefined): Promise<Thing[]> {
  use(await twoCopies(telegram, { mac: disk }));
  two.h.ctx.config.syncAccounts.all = true;
  const things = everyKind(two.mac.core);
  before(two);
  await two.cloud.core.services.runner!.tick();
  await two.mac.core.services.runner!.tick();
  await two.cloud.core.services.runner!.tick();
  return things;
}

async function movedToCloud(before?: (t: TwoCopies) => void): Promise<Thing[]> {
  const things = await subscribed(before);
  await lookUntil(two, movedUp(two), 'moved up');
  await two.cloud.core.services.runner!.tick();
  return things;
}

async function planOver(): Promise<void> {
  await endPlan(two);
  await finishCloud(two);
}

const botNamed = (c: Core, name: string) => c.services.bots.list().find((b) => b.name === name)!;
const status = (c: Copy) => c.core.services.home?.status() ?? {};
/** signed out, as the app leaves it (not told to the backend, so the same session signs in again) */
const signOut = (c: Copy) => (c.core.services.cloudAccount as unknown as { forget(): void }).forget();
const userId = async (token: string) => ((await two.h.call('GET', '/v1/account', { token })).json as { id: string }).id;
/** bought again, signed in anew (a session may have run out meanwhile) */
async function payAgain(): Promise<{ token: string; id: string }> {
  const token = await two.h.signIn('you@example.com');
  const co = await two.h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } });
  expect((await two.h.pay((co.json as { sessionId: string }).sessionId)).status).toBe(200);
  await two.h.work();
  return { token, id: await userId(token) };
}

describe('two computers of one account', () => {
  it('the second is asked; "here" makes it the home, and the first stays quiet', async () => {
    const things = await movedToCloud();
    await planOver();
    await lookUntil(two, movedBack(two), 'moved back to the first');

    const pc = await two.addComputer('pc');
    const own = agent(pc.core, 'PcOwn');
    two.signIn(pc);
    await lookUntil(two, () => status(pc).move?.step === 'ask', 'the second is asked', 6, pc);
    await look(two, pc);
    expect(status(pc).move, 'it waits for the answer').toEqual({ to: 'computer', step: 'ask' });
    expect((await two.h.ctx.repo.runners.find({}))[0]!.homeCopy).toBe(two.mac.core.services.sync!.node);
    expect(await runsOn(two.mac.core)).toBe(true);

    pc.core.services.home!.again(true);
    await lookUntil(two, () => status(pc).home?.here === true, 'the second is the home', 12, pc);
    expect((await two.h.ctx.repo.runners.find({}))[0]!.homeCopy).toBe(pc.core.services.sync!.node);
    hasAll(pc.core, [...things, ...own.things]);

    await look(two);
    await two.mac.core.services.runner!.tick();
    expect(status(two.mac).home).toMatchObject({ where: 'computer', here: false, name: 'pc' });
    await two.mac.core.services.runner!.tick();
    expect([await runsOn(two.mac.core), await runsOn(pc.core)]).toEqual([false, true]);
    hasAll(two.mac.core, things);
  }, 60_000);
});

describe('paying again within 60 days, after the computer worked for a while', () => {
  it('moves up again with what both sides have', async () => {
    const things = await movedToCloud();
    await planOver();
    await lookUntil(two, movedBack(two), 'moved back');
    const after = agent(two.mac.core, 'AfterThePlan');
    const writer = botNamed(two.mac.core, 'Writer').id;
    two.mac.core.services.bots.setMemory(writer, `${two.mac.core.services.bots.getMemory(writer).memory}- learnt on the computer\n`);
    two.mac.core.ctx.store.flush();

    two.h.advance(10 * DAY);
    const as = await payAgain();
    two.signIn(two.mac, as);
    await two.beatCloud();
    const differed = watchAsks();
    await lookUntil(two, movedUp(two), 'moved up again');
    await two.cloud.core.services.runner!.tick();

    expect(differed).toEqual([]);
    for (const c of [two.mac.core, two.cloud.core]) hasAll(c, [...things, ...after.things, memoryLine(writer, 'learnt on the computer')]);
    await oneAtMost(two, 'after paying again');
    expect(await runsOn(two.cloud.core)).toBe(true);
  }, 60_000);
});

describe('the cloud computer deleted after 60 days, and then a new one', () => {
  it('keeps everything on the computer, and the new one takes it all', async () => {
    const things = await movedToCloud();
    await planOver();
    await lookUntil(two, movedBack(two), 'moved back');
    two.h.advance(61 * DAY);
    await two.h.worker.schedule();
    await two.h.work();
    expect((await two.h.ctx.repo.computers.find({})).every((c) => c.state === 'deleted')).toBe(true);
    hasAll(two.mac.core, things);

    const as = await payAgain();
    await two.newCloud();
    expect(two.cloud.core.services.bots.list().some((b) => b.name === 'Ledger'), 'the new one is empty').toBe(false);
    two.signIn(two.mac, as);
    await two.beatCloud();
    const differed = watchAsks();
    await lookUntil(two, movedUp(two), 'moved up to the new one');
    expect(differed).toEqual([]);
    for (const c of [two.mac.core, two.cloud.core]) hasAll(c, things);
    await two.cloud.core.services.runner!.tick();
    await oneAtMost(two, 'on the new one');
  }, 60_000);
});

describe('too little space on the computer', () => {
  it('loses nothing, says how much is needed, and goes on once there is room', async () => {
    const things = await movedToCloud();
    const writer = botNamed(two.cloud.core, 'Writer').id;
    const big = folderFile(writer, 'outbox/from-cloud.bin', write(two.cloud.core, writer, 'outbox/from-cloud.bin', randomBytes(900_000)));
    await planOver();
    free = 1_000;
    await lookUntil(two, () => status(two.mac).move?.step === 'room', 'says there is no room', 6);
    expect((status(two.mac).move as { needs: number }).needs).toBeGreaterThanOrEqual(900_000);
    expect(await backendHome(two)).toBe('cloud');
    expect(await runsOn(two.mac.core)).toBe(false);
    hasAll(two.cloud.core, [...things, big]);

    free = Number.MAX_SAFE_INTEGER;
    await lookUntil(two, movedBack(two), 'moved back once there is room');
    hasAll(two.mac.core, [...things, big]);
  }, 60_000);
});

describe('signed out in the middle of a move', () => {
  it.each(['a file goes over', 'the compare'])('on the way up, as %s: nothing moves until signed in again, then it finishes', async (step) => {
    const things = await subscribed();
    let struck = false;
    atPeer((m, a) => (step === 'the compare' ? m === 'digest' : m === 'putBlob' && (a[1] as number) > 0), async () => { struck = true; signOut(two.mac); return false; });
    for (let i = 0; i < 4 && !struck; i++) await look(two);
    expect(struck).toBe(true);
    for (let i = 0; i < 3; i++) await look(two);
    expect(await backendHome(two), 'no move without an account').toBeNull();

    two.signIn(two.mac);
    const differed = watchAsks();
    await lookUntil(two, movedUp(two), 'moved up after signing in');
    expect(differed).toEqual([]);
    for (const c of [two.mac.core, two.cloud.core]) hasAll(c, things);
    await oneAtMost(two, 'after');
  }, 60_000);

  it('after the move: the computer goes on running nothing of the cloud’s', async () => {
    await movedToCloud();
    signOut(two.mac);
    await look(two);
    expect(await runsOn(two.mac.core)).toBe(false);
    await oneAtMost(two, 'signed out');
  }, 60_000);
});

describe('another account signed in', () => {
  it('starts nothing by itself, takes nothing to or from the first one, and the first is as it was on coming back', async () => {
    const things = await movedToCloud();
    const log = two.cloud.core.services.sync!.oplog.size;
    const other = await two.h.signIn('someone@else.com');
    two.signIn(two.mac, { token: other, id: await userId(other) });
    await two.mac.core.services.cloudAccount.refresh();
    await two.mac.core.services.home!.tick();
    expect(status(two.mac)).toEqual({});
    expect(await runsOn(two.mac.core)).toBe(false);
    expect(await backendHome(two)).toBe('cloud');
    expect(two.cloud.core.services.sync!.oplog.size).toBe(log);

    two.signIn(two.mac);
    await look(two);
    expect(status(two.mac).home).toEqual({ where: 'cloud', here: false });
    for (const c of [two.mac.core, two.cloud.core]) hasAll(c, things);
    await oneAtMost(two, 'back');
  }, 60_000);
});

describe('a backend from before homes (404 for /v1/home)', () => {
  it('leaves things as they were, and moves once it knows them', async () => {
    const things = await subscribed();
    two.net.noHome = true;
    for (let i = 0; i < 4; i++) await look(two);
    expect(status(two.mac)).toEqual({});
    expect(await backendHome(two)).toBeNull();
    expect(two.mac.core.services.home!.latched, 'not left latched').toBeNull();
    await oneAtMost(two, 'without homes');

    two.net.noHome = false;
    await two.mac.restart();
    await lookUntil(two, movedUp(two), 'moved up once the backend knows homes');
    for (const c of [two.mac.core, two.cloud.core]) hasAll(c, things);
  }, 60_000);
});

describe('the backend out of reach for days, as the move was asked', () => {
  /** `slow`: the turn of what comes due on the computer meanwhile is still beginning when the backend is back */
  const away = async (slow = false) => {
    const things = await subscribed();
    let due = 0;
    atPeer((m) => m === 'digest', async () => { two.net.backend = false; due = onceRoutine(two.mac.core, 'Call the bank today', 1500); return false; });
    for (let i = 0; i < 4 && !due; i++) await look(two);
    expect(due).toBeGreaterThan(0);
    let begin = () => undefined as void;
    if (slow) two.mac.runtime.gate = new Promise((r) => { begin = r; });
    // (nothing reaches the backend: the cloud computer is given the lease as the computer's runs out)
    await two.lapse();
    two.h.advance(3 * DAY);
    await two.cloud.core.services.runner!.tick();
    await until(due + 300);
    for (let i = 0; i < 3; i++) {
      later(two.mac.core, 60 * 60_000);
      await two.mac.core.services.home!.tick();
      await two.cloud.core.services.runner!.tick();
      await two.mac.core.services.runner!.tick();
      await oneAtMost(two, 'while the backend is away');
    }

    two.net.backend = true;
    await two.mac.core.services.cloudSync!.round('back');
    if (slow) {
      // it waits for that agent however often it looks, and this computer goes on being where Labib works
      for (let i = 0; i < 20; i++) await look(two);
      expect(two.mac.core.services.chat.busyThreads()).toBe(1);
      expect(two.mac.core.services.home!.status()).toEqual({ move: { to: 'cloud', step: 'waiting' } });
      expect(two.mac.core.services.home!.latched).toBeNull();
      expect(await backendHome(two)).toBeNull();
      begin();
    }
    await lookUntil(two, movedUp(two), 'moved up once the backend is back');
    await two.cloud.core.services.runner!.tick();
    await settled(two, 200);
    for (const c of [two.mac.core, two.cloud.core]) hasAll(c, things);
    expect(asked(two, 'Call the bank today')).toBe(1);
  };
  it('runs what comes due once, and finishes when the backend is back', () => away(), 60_000);
  it('waits for the agent still at work on it, and finishes once it has', () => away(true), 60_000);
});

describe('a copy whose clock is hours off', () => {
  it.each([-5, 5])('the cloud computer’s by %d hours: the later change still wins, both ways', async (hours) => {
    const things = await movedToCloud((t) => {
      (t.cloud.core.services.sync as unknown as { clock: { now: () => number } }).clock.now = () => Date.now() + hours * 3_600_000;
    });
    const writer = botNamed(two.cloud.core, 'Writer').id;
    two.cloud.core.services.bots.update(writer, { job: 'named in the cloud' });
    two.cloud.core.ctx.store.flush();
    await two.mac.core.services.cloudSync!.own({});
    two.mac.core.services.bots.update(writer, { instructions: 'told on the computer' });
    two.mac.core.ctx.store.flush();
    await two.mac.core.services.cloudSync!.own({});
    two.cloud.core.services.bots.update(writer, { job: 'renamed later in the cloud' });
    two.cloud.core.ctx.store.flush();
    await planOver();
    await lookUntil(two, movedBack(two), 'moved back');
    for (const c of [two.mac.core, two.cloud.core]) {
      hasAll(c, things);
      expect(c.services.bots.get(writer)).toMatchObject({ job: 'renamed later in the cloud', instructions: 'told on the computer' });
    }
  }, 60_000);
});

describe('files too big to move (over the limit a copy hashes)', () => {
  it('stay where they were made, are named, and hold no move up', async () => {
    const limit = 1_500_000;
    const shrink = (c: Core) => { (c.services.sync as unknown as { hashMax: number }).hashMax = limit; };
    const mine = randomBytes(2_000_000);
    let writer = '';
    const things = await movedToCloud((t) => {
      shrink(t.mac.core);
      shrink(t.cloud.core);
      writer = botNamed(t.mac.core, 'Writer').id;
      write(t.mac.core, writer, 'outbox/huge-here.bin', mine);
    });
    const theirs = write(two.cloud.core, writer, 'outbox/huge-there.bin', randomBytes(2_000_000));
    await planOver();
    await lookUntil(two, movedBack(two), 'moved back');
    hasAll(two.mac.core, [...things, folderFile(writer, 'outbox/huge-here.bin', mine)]);
    // the one made in the cloud is still there (kept 60 days), and the computer says it didn't come
    hasAll(two.cloud.core, [folderFile(writer, 'outbox/huge-there.bin', theirs)]);
    expect(() => readFileSync(join(two.mac.core.services.bots.get(writer)!.workspace, 'outbox', 'huge-there.bin'))).toThrow();
    const told = two.mac.core.services.sync!.tooBig();
    expect(told.names).toEqual(expect.arrayContaining(['outbox/huge-here.bin', 'outbox/huge-there.bin']));
    expect(sha(readFileSync(join(two.mac.core.services.bots.get(writer)!.workspace, 'outbox', 'huge-here.bin')))).toBe(sha(mine));
  }, 60_000);
});

describe('a chat written to all through the move', () => {
  it('still finishes, and every message that was taken is in both', async () => {
    const things = await subscribed();
    const c = () => two.mac.core;
    const threadId = c().services.threads.chatFor(botNamed(c(), 'Writer').id).id;
    const taken: string[] = [];
    let n = 0;
    // something is typed (and answered) at every exchange between the two, for as long as this computer takes it
    two.hook.peer = async () => {
      const text = `typed ${++n}`;
      try { c().services.chat.send({ threadId, text }); taken.push(text); } catch (e) { expect((e as { code?: string }).code).toBe('home_elsewhere'); }
      await seen(() => c().services.chat.busyThreads() === 0, 'answered');
    };
    await lookUntil(two, movedUp(two), 'moved up while being written to', 12);
    expect(taken.length).toBeGreaterThan(5);
    const writer = botNamed(c(), 'Writer').id;
    for (const core of [two.mac.core, two.cloud.core]) {
      hasAll(core, things);
      expect(texts(core, writer)).toEqual(expect.arrayContaining(taken));
    }
  }, 60_000);
});

describe('an account without synced copies', () => {
  it('has no home, and works as before: nothing of this shows or runs', async () => {
    use(await twoCopies(telegram, { met: false, off: true }));
    const things = everyKind(two.mac.core);
    const due = onceRoutine(two.mac.core, 'Call the bank today', 700);
    for (let i = 0; i < 3; i++) {
      await two.mac.core.services.cloudAccount.refresh();
      await two.mac.core.services.home?.tick();
      await two.mac.core.services.runner?.tick();
      await two.h.work();
    }
    await until(due + 300);
    expect(status(two.mac)).toEqual({});
    expect(await backendHome(two)).toBeNull();
    expect((await computerRow(two)).state).not.toBe('export-only');
    expect(await runsOn(two.mac.core)).toBe(true);
    expect(asked(two, 'Call the bank today')).toBe(1);
    hasAll(two.mac.core, things);
    expect(say(two.mac.core, botNamed(two.mac.core, 'Writer').id, 'still mine')).toBeTruthy();
  }, 60_000);
});

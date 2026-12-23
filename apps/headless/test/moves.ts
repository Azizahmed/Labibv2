/**
 * The two moves, run with a cut at one step (homeCuts.*.e2e.test.ts): the network going, the computer's core stopping
 * and starting again on the same files, or the cloud core restarting. Each goes on to the end with exactly one home, the
 * same on both copies as it is asked for, nothing gone, and the routine that came due meanwhile run once.
 */
import { randomBytes } from 'node:crypto';
import { expect } from 'vitest';
import { CloudApiError } from '@appubot/client';
import {
  agent, asked, backendHome, endPlan, everyKind, finishCloud, folderFile, hasAll, later, look, lookUntil, memoryLine, movedBack, movedUp, onceRoutine,
  oneAtMost, runsOn, say, sameOnBoth, seen, sleep, telegram, texts, until, write, type Thing,
} from './cuts';
import { settled, twoCopies, type TwoCopies } from './twoCopies';

export let two: TwoCopies;
export const stopTwo = async () => { await two?.stop(); };
/** when the routine that must run once comes due: the move has begun by then on a slow machine too (it waits while an agent works) */
const DUE_MS = 4000;
/** a test's own start of the two: what the helpers here and it work with */
export const use = (t: TwoCopies) => (two = t);

/** what happens at the moment of the cut; true: the call under way is lost with it */
export const CUTS = {
  network: async () => { two.net.online = false; return true; },
  computer: async () => { two.mac.snapshot(); two.net.online = false; return true; },
  cloud: async () => { await two.restartCloud(); return false; },
};
export type Cut = keyof typeof CUTS;
export const ALL_CUTS = Object.keys(CUTS) as Cut[];

type Strike = () => Promise<boolean>;
type Account = { home(req: unknown): Promise<unknown>; exportStart(): Promise<unknown> };
const account = () => two.mac.core.services.cloudAccount as unknown as Account;
const lost = () => new CloudApiError('network', 'the line was cut', 0);

export function atPeer(when: (method: string, args: unknown[]) => boolean, strike: Strike): void {
  two.hook.peer = async (method, args) => {
    if (!when(method, args)) return;
    delete two.hook.peer;
    if (await strike()) throw new Error('the line was cut');
  };
}

/**
 * The ask (`POST /v1/home`): the two copies are read as each one goes out, and `strike`, if given, takes the place of the
 * first. Answers what differed at any of them (nothing, when all is well).
 */
export function watchAsks(first?: (send: () => Promise<unknown>) => Promise<unknown>): string[] {
  const differed: string[] = [];
  let once = first;
  const wrap = () => {
    const a = account();
    const real = a.home.bind(a);
    a.home = async (req) => {
      try { sameOnBoth(two); } catch (e) { differed.push(String(e)); }
      const instead = once;
      once = undefined;
      return instead ? instead(() => real(req)) : real(req);
    };
  };
  wrap();
  // (a computer started again has a new account service)
  const restart = two.mac.restart;
  two.mac.restart = async () => { await restart(); wrap(); };
  return differed;
}

const askSteps = {
  'the ask, which never arrives': (strike: Strike) => async () => { await strike(); throw lost(); },
  'the ask, whose answer is lost': (strike: Strike) => async (send: () => Promise<unknown>) => { await send(); await strike(); throw lost(); },
};

/* ------------------------------------------------------------------------------------------------------ the move up */

const world = () => (two.mac.core.services.home as unknown as { o: { world: { latched(): Promise<void> } } }).o.world;

/** each arranges that `strike` happens at its step, once */
const UP: Record<string, (strike: Strike) => void> = {
  'the first merge': (strike) => atPeer((m) => m === 'receive', strike),
  'the copy, in the middle of a file': (strike) => atPeer((m, a) => m === 'putBlob' && (a[1] as number) > 0, strike),
  'just latched': (strike) => {
    const w = world();
    const real = w.latched.bind(w);
    w.latched = async () => { w.latched = real; await strike(); await real(); };
  },
  'the compare': (strike) => atPeer((m) => m === 'digest', strike),
};

export async function moveUp(step: string, cut: Cut): Promise<void> {
  two = await twoCopies(telegram, { met: false });
  two.h.ctx.config.syncAccounts.all = true;
  // a cloud computer already in use, so the first merge joins two sets
  const theirs = agent(two.cloud.core, 'Cloudy');
  const things = [...everyKind(two.mac.core), ...theirs.things];
  await two.cloud.core.services.runner!.tick();
  await two.mac.core.services.runner!.tick();
  await two.cloud.core.services.runner!.tick();
  const botId = two.mac.core.services.bots.list().find((b) => b.name === 'Writer')!.id;
  const due = onceRoutine(two.mac.core, 'Call the bank today', DUE_MS);

  let struck = false;
  const during: string[] = [];
  /** something made while the move is on its way, then the cut */
  const strike = async (): Promise<boolean> => {
    struck = true;
    during.push('said during the move');
    say(two.mac.core, botId, 'said during the move');
    two.mac.core.ctx.store.flush(); // saved, as a person's words are, before anything dies
    const file = write(two.mac.core, botId, 'outbox/during.txt', 'made during the move');
    things.push(folderFile(botId, 'outbox/during.txt', file));
    return CUTS[cut]();
  };
  const atAsk = askSteps[step as keyof typeof askSteps];
  const differed = watchAsks(atAsk?.(strike));
  UP[step]?.(strike);

  later(two.mac.core);
  await two.mac.core.services.home!.tick();
  if (step === 'right after') {
    await lookUntil(two, movedUp(two), 'moved up before the cut');
    await strike();
  }
  expect(struck, 'the step was reached').toBe(true);

  await whileCut(cut, due);
  await lookUntil(two, movedUp(two), 'moved up');
  await oneAtMost(two, 'after');
  // what came due is taken up by the cloud, and has finished
  await two.cloud.core.services.runner!.tick();
  await settled(two, 150);
  // the next day Labib is started again (its folders are looked at), and the daily copy carries what came after the compare
  await two.mac.restart();
  await two.mac.core.services.cloudSync!.round('daily');

  expect(differed, 'the two were the same as the move was asked').toEqual([]);
  expect(await backendHome(two)).toBe('cloud');
  expect(two.mac.core.services.home!.status()).toEqual({ home: { where: 'cloud', here: false } });
  expect([await runsOn(two.mac.core), await runsOn(two.cloud.core)]).toEqual([false, true]);
  for (const c of [two.mac.core, two.cloud.core]) {
    hasAll(c, things);
    expect(texts(c, botId)).toEqual(expect.arrayContaining(during));
  }
  sameOnBoth(two);
  expect(asked(two, 'Call the bank today'), 'the routine that came due ran once').toBe(1);
}

/** while cut: the routine comes due, the lease runs out, and at no moment do both run; then the line is back */
async function whileCut(cut: Cut, due: number): Promise<void> {
  if (cut === 'computer') await two.mac.restart();
  await oneAtMost(two, 'as it is cut');
  await until(due + 300);
  if (cut !== 'cloud') await two.lapse();
  for (let i = 0; i < 2; i++) {
    later(two.mac.core);
    await two.cloud.core.services.runner!.tick();
    await two.mac.core.services.runner!.tick();
    await two.mac.core.services.home!.tick();
    await oneAtMost(two, 'while cut');
  }
  two.net.online = true;
}

/* ---------------------------------------------------------------------------------------------------- the move back */

const BACK: Record<string, (strike: Strike) => void> = {
  'the cloud computer opened for the copy': (strike) => {
    const wrap = () => {
      const a = account();
      const real = a.exportStart.bind(a);
      a.exportStart = async () => { a.exportStart = real; if (await strike()) throw lost(); return real(); };
    };
    wrap();
  },
  'the copy, in the middle of a file': (strike) => atPeer((m, a) => m === 'blob' && (a[1] as number) > 0, strike),
  'the compare': (strike) => atPeer((m) => m === 'digest', strike),
};
export const WHILE_FINISHING = 'the cloud computer still finishing';

/** moved up, worked in the cloud, and the plan ends with an agent at work there */
export async function workedInCloud(): Promise<{ things: Thing[]; botId: string; session: string; due: number }> {
  two = await twoCopies(telegram);
  two.h.ctx.config.syncAccounts.all = true;
  const things = everyKind(two.mac.core);
  await two.cloud.core.services.runner!.tick();
  await two.mac.core.services.runner!.tick();
  await two.cloud.core.services.runner!.tick();
  await lookUntil(two, movedUp(two), 'moved up');

  const c = two.cloud.core;
  await c.services.runner!.tick();
  things.push(...agent(c, 'Nimbus').things);
  const botId = c.services.bots.list().find((b) => b.name === 'Writer')!.id;
  c.services.bots.setMemory(botId, `${c.services.bots.getMemory(botId).memory}- learnt in the cloud\n`);
  things.push(memoryLine(botId, 'learnt in the cloud'));
  things.push(folderFile(botId, 'outbox/from-cloud.bin', write(c, botId, 'outbox/from-cloud.bin', randomBytes(1_300_000))));
  const asked0 = two.cloud.runtime.prompts.length;
  c.services.chat.send({ threadId: c.services.threads.chatFor(botId).id, text: 'slow job' });
  await seen(() => two.cloud.runtime.prompts.length > asked0, 'the slow turn began');
  const session = two.cloud.runtime.prompts.at(-1)!.sessionId;
  await endPlan(two);
  return { things, botId, session, due: onceRoutine(c, 'Call the bank today', DUE_MS) };
}

export async function moveBack(step: string, cut: Cut): Promise<void> {
  const { things, botId, session, due } = await workedInCloud();
  let struck = false;
  const during: string[] = [];
  const finishing = step === WHILE_FINISHING;
  const afterCompare = step in askSteps || step === 'right after';
  const strike = async (): Promise<boolean> => {
    struck = true;
    // (after the compare nothing writes there any more: the plan is over and its last task done)
    if (!afterCompare) {
      during.push('said in the cloud during the move');
      say(two.cloud.core, botId, 'said in the cloud during the move');
      two.cloud.core.ctx.store.flush();
      things.push(folderFile(botId, 'outbox/during.txt', write(two.cloud.core, botId, 'outbox/during.txt', 'made during the move')));
    }
    return CUTS[cut]();
  };
  const atAsk = askSteps[step as keyof typeof askSteps];
  const differed = watchAsks(atAsk?.(strike));

  const lastTask = async () => {
    two.cloud.runtime.finishSlow(session);
    // (a cloud computer started again has no turn under way any more)
    await seen(() => two.cloud.core.services.chat.busyThreads() === 0, 'the last task ended');
    await finishCloud(two);
  };
  if (finishing) {
    await look(two);
    expect(two.mac.core.services.home!.status().move).toEqual({ to: 'computer', step: 'waiting' });
    await oneAtMost(two, 'while the cloud finishes');
    // what a person types there now is kept, and starts nothing
    const c = two.cloud.core;
    await c.services.runner!.tick();
    const prompts = two.cloud.runtime.prompts.length;
    c.services.chat.send({ threadId: c.services.threads.create({ botId }).id, text: 'typed after the plan ended' });
    await sleep(150);
    expect(two.cloud.runtime.prompts.length, 'no new turn once the plan has ended').toBe(prompts);
    during.push('typed after the plan ended');
    c.ctx.store.flush();
    await strike();
  } else {
    await lastTask();
    BACK[step]?.(strike);
    if (step === 'right after') {
      await lookUntil(two, movedBack(two), 'moved back before the cut');
      await strike();
    } else {
      for (let i = 0; i < 4 && !struck; i++) await look(two);
    }
  }
  expect(struck, 'the step was reached').toBe(true);

  await whileCut(cut, due);
  if (finishing) await lastTask();
  await lookUntil(two, movedBack(two), 'moved back');
  await two.mac.core.services.runner!.tick();
  await settled(two, 150);
  await oneAtMost(two, 'after');

  expect(differed, 'the two were the same as the move was asked').toEqual([]);
  expect(await backendHome(two)).toBe('computer');
  expect(two.mac.core.services.home!.status()).toEqual({ home: { where: 'computer', here: true } });
  expect([await runsOn(two.mac.core), await runsOn(two.cloud.core)]).toEqual([true, false]);
  for (const c of [two.mac.core, two.cloud.core]) {
    hasAll(c, things);
    expect(texts(c, botId)).toEqual(expect.arrayContaining(during));
  }
  expect(texts(two.mac.core, botId)).toEqual(expect.arrayContaining(['slow job', 'The slow thing is done.'].slice(0, finishing && cut === 'cloud' ? 1 : 2)));
  expect(asked(two, 'Call the bank today'), 'the routine that came due ran once').toBe(1);
}

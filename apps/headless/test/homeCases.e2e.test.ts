/** The cases of docs/HOME-PLAN.md, "Every case", that aren't a move cut at a step (those: homeCuts.*.e2e.test.ts). */
import { afterEach, describe, expect, it } from 'vitest';
import { agent, asked, backendHome, computerRow, endPlan, everyKind, finishCloud, hasAll, lookUntil, movedBack, onceRoutine, oneAtMost, runsOn, seen, telegram, until } from './cuts';
import { atPeer, CUTS, stopTwo, two, use, watchAsks, type Cut } from './moves';
import { settled, twoCopies } from './twoCopies';

afterEach(stopTwo);

/**
 * Someone who subscribed on a phone and never opened Labib on a computer: all there is, is in the cloud, no home was
 * ever set, and the plan ends. Then Labib is installed on a computer.
 */
async function phoneOnly(sync = true) {
  // (an account without synced copies: nothing is forced, each core does as the account says)
  use(await twoCopies(telegram, { met: false, off: !sync }));
  two.h.ctx.config.syncAccounts.all = sync;
  const c = two.cloud.core;
  if (!sync) { await endPlan(two); await finishCloud(two); return { things: [], due: 0 }; }
  await c.services.runner!.tick();
  const things = everyKind(c);
  const ran = onceRoutine(c, 'Ran in the cloud', 700);
  await until(ran + 100);
  await seen(() => asked(two, 'Ran in the cloud') === 1 && c.services.chat.busyThreads() === 0, 'the cloud ran it');
  await endPlan(two);
  const due = onceRoutine(c, 'Call the bank today', 2500);
  await finishCloud(two);
  return { things, due };
}

describe('a subscriber who never opened Labib on a computer, after the plan ended', () => {
  async function comesDown(cut?: Cut) {
    const { things, due } = await phoneOnly();
    // the computer isn't new to its owner: what it has stays beside what comes down
    const own = agent(two.mac.core, 'Mine');
    const differed = watchAsks();
    let struck = false;
    if (cut) atPeer((m, a) => m === 'blob' && (a[1] as number) > 0, async () => { struck = true; return CUTS[cut](); });

    if (cut) {
      for (let i = 0; i < 4 && !struck; i++) await lookUntil(two, () => struck, 'the cut', 4);
      if (cut === 'computer') await two.mac.restart();
      await oneAtMost(two, 'while cut');
      two.net.online = true;
    }
    await until(due + 300);
    await lookUntil(two, movedBack(two), 'moved to the computer');
    await two.mac.core.services.runner!.tick();
    await settled(two, 150);

    expect(differed, 'the two were the same as the move was asked').toEqual([]);
    expect(await backendHome(two)).toBe('computer');
    expect(two.mac.core.services.home!.status()).toEqual({ home: { where: 'computer', here: true } });
    expect([await runsOn(two.mac.core), await runsOn(two.cloud.core)]).toEqual([true, false]);
    hasAll(two.mac.core, [...things, ...own.things]);
    expect([asked(two, 'Ran in the cloud'), asked(two, 'Call the bank today')], 'nothing runs twice, or never').toEqual([1, 1]);
  }

  it('takes everything, and the computer is the home', () => comesDown(), 60_000);
  it.each(['network', 'computer', 'cloud'] as const)('cut in the middle of a file by the %s: goes on to the same end', (cut) => comesDown(cut), 60_000);

  it('without synced copies: the kept computer isn’t woken, and nothing is shown', async () => {
    await phoneOnly(false);
    const before = (await computerRow(two)).openState;
    for (let i = 0; i < 3; i++) {
      await two.mac.core.services.cloudAccount.refresh();
      await two.mac.core.services.home?.tick();
      await two.h.work();
    }
    expect(two.mac.core.services.home?.status() ?? {}).toEqual({});
    expect((await computerRow(two)).openState).toEqual(before);
    expect(await backendHome(two)).toBeNull();
  }, 60_000);
});

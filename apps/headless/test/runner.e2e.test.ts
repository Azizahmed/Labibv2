/**
 * One Labib on two machines (docs/SYNC-PLAN.md, Phase 3), end to end in one process (twoCopies.ts). A routine both have
 * runs on one of them each time: the computer's while it is there, the cloud's once it is gone, the computer's again once
 * it is back.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Core } from '../../desktop/src/main/core/app';
import { twoCopies, type Copy, type TwoCopies } from './twoCopies';

let two: TwoCopies;
let mac: Copy;
let cloud: Copy;
const settle = () => new Promise((r) => setTimeout(r, 400));

beforeAll(async () => {
  two = await twoCopies();
  ({ mac, cloud } = two);
});
afterAll(() => two?.stop());

describe('one Labib on a computer and in the cloud', () => {
  it('runs a routine once each time, on whichever of them is the one that runs', async () => {
    const bot = mac.core.services.bots.list()[0]!;
    // far from any real minute, so only the test's own times come
    const r = mac.core.services.routines.create({ botId: bot.id, name: 'Brief', prompt: 'Morning brief', schedule: '0 0 1 1 *', enabled: true, deliverTo: 'thread' });
    await cloud.core.services.runner!.tick();
    await mac.core.services.runner!.tick(); // fetches the cloud's changes, then takes the lease
    expect([mac.core.services.runner!.mine, (await cloud.core.services.runner!.tick(), cloud.core.services.runner!.mine)]).toEqual([true, false]);
    await mac.core.services.cloudSync!.round('test');
    expect(cloud.core.services.routines.list().map((x) => x.id)).toContain(r.id);

    const runs = () => ({ mac: mac.runtime.prompts.length, cloud: cloud.runtime.prompts.length });
    const both = async () => {
      const at = Date.now();
      const was = runs();
      mac.core.services.routines.due(r.id, at);
      cloud.core.services.routines.due(r.id, at);
      await settle();
      return { mac: runs().mac - was.mac, cloud: runs().cloud - was.cloud };
    };

    expect(await both()).toEqual({ mac: 1, cloud: 0 });

    two.net.online = false;
    // cut off, but not a minute yet: nobody else may start it, and this one can't ask
    expect(await both()).toEqual({ mac: 0, cloud: 0 });
    await two.lapse();
    expect(await both()).toEqual({ mac: 0, cloud: 1 });

    two.net.online = true;
    await mac.core.services.runner!.tick();
    expect(mac.core.services.runner!.mine).toBe(true);
    expect(await both()).toEqual({ mac: 1, cloud: 0 });

    // and both have the whole chat
    await mac.core.services.cloudSync!.round('test');
    const replies = (c: Core) => c.ctx.store.threads.list().filter((t) => t.botId === bot.id)
      .flatMap((t) => c.ctx.store.threads.getMessages(t.id)).filter((m) => m.role === 'agent').flatMap((m) => m.parts).flatMap((p) => (p.type === 'text' ? [p.text] : []))
      .filter((x) => x.startsWith('done on')).sort();
    expect(replies(mac.core)).toEqual(['done on cloud', 'done on mac', 'done on mac']);
    expect(replies(cloud.core)).toEqual(replies(mac.core));
  }, 30_000);

  it('gives the lease to the cloud computer as Labib quits on the computer', async () => {
    expect(mac.core.services.runner!.mine).toBe(true);
    await mac.core.stop();
    await cloud.core.services.runner!.tick();
    expect(cloud.core.services.runner!.mine).toBe(true);
  });
});

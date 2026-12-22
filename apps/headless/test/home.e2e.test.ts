/**
 * The home (docs/HOME-DESIGN.md), end to end in one process (twoCopies.ts): two real cores and labib/server itself. The
 * account's Labib moves up to the cloud computer, works there, and comes back after the plan ends, with never two places
 * running it, nothing lost and no routine run twice.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CloudApiError } from '@appubot/client';
import type { Core } from '../../desktop/src/main/core/app';
import { backendTokenFor } from '../../../labib/server/src/context';
import { DAY, MINUTE } from '../../../labib/server/src/util';
import { twoCopies, type Copy, type TwoCopies } from './twoCopies';

let two: TwoCopies;
let mac: Copy;
let cloud: Copy;
const settle = () => new Promise((r) => setTimeout(r, 400));

beforeAll(async () => {
  two = await twoCopies();
  ({ mac, cloud } = two);
  two.h.ctx.config.syncAccounts.all = true;
});
afterAll(() => two?.stop());

const home = () => mac.core.services.home!;
const backendHome = async () => (await two.h.ctx.repo.runners.find({}))[0]?.home ?? null;
const computerRow = async () => (await two.h.ctx.repo.computers.find({}))[0]!;
/** what the backend does on its own, as time passes */
const backendTick = async () => { await two.h.services.runner.sweep(); await two.h.worker.schedule(); await two.h.work(); };
const texts = (c: Core, botId: string) => c.ctx.store.threads.list().filter((t) => t.botId === botId)
  .flatMap((t) => c.ctx.store.threads.getMessages(t.id)).flatMap((m) => m.parts.map((p) => (p.type === 'text' || p.type === 'system' ? p.text : ''))).filter(Boolean);
const lines = (c: Core, botId: string, line: string) => texts(c, botId).filter((x) => x === line);
/** the cloud computer's word to the backend: whether an agent is at work there */
const beat = async (busy: boolean) => two.h.call('POST', '/v1/computer/heartbeat', { token: backendTokenFor(two.h.ctx, (await computerRow()).id), body: { busy, busyWhy: busy ? ['1 turn'] : [], clients: 0, takeover: false, noticeSeq: 0 } });
/** turns that were asked with these words */
const asked = (c: Copy, words: string) => c.runtime.prompts.filter((p) => JSON.stringify(p).includes(words)).length;
/** turns asked of an agent on each copy while `fn` runs */
async function ran(fn: () => void): Promise<{ mac: number; cloud: number }> {
  const was = { mac: mac.runtime.prompts.length, cloud: cloud.runtime.prompts.length };
  fn();
  await settle();
  return { mac: mac.runtime.prompts.length - was.mac, cloud: cloud.runtime.prompts.length - was.cloud };
}

describe('Labib’s home', () => {
  let botId: string;
  let routineId: string;

  it('moves to the cloud, with the answer lost on the way, and runs in one place at each moment', async () => {
    botId = mac.core.services.bots.list()[0]!.id;
    routineId = mac.core.services.routines.create({ botId, name: 'Brief', prompt: 'Morning brief', schedule: '0 0 1 1 *', enabled: true, deliverTo: 'thread' }).id;
    const thread = mac.core.services.threads.chatFor(botId);
    mac.core.services.chat.send({ threadId: thread.id, text: 'remember the blue folder' });
    await settle();
    await cloud.core.services.runner!.tick();
    await mac.core.services.runner!.tick();
    await cloud.core.services.runner!.tick();
    expect(mac.core.services.runner!.mine).toBe(true);
    const before = Date.now();
    expect(await ran(() => mac.core.services.routines.due(routineId, before))).toEqual({ mac: 1, cloud: 0 });

    // one that comes due while the move is on its way
    const once = Date.now() + 4_000;
    mac.core.services.routines.create({ botId, name: 'Call', prompt: 'Call the bank today', schedule: '', once, enabled: true, deliverTo: 'thread' });

    const account = mac.core.services.cloudAccount;
    const real = account.home.bind(account);
    account.home = async (req) => {
      // its time passes before anyone has been told who runs it: neither does
      await new Promise((r) => setTimeout(r, Math.max(0, once - Date.now()) + 800));
      expect([asked(mac, 'Call the bank'), asked(cloud, 'Call the bank')]).toEqual([0, 0]);
      await real(req);
      throw new CloudApiError('network', 'the answer never came', 0);
    };
    await home().tick();
    account.home = real;
    expect(await backendHome()).toBe('cloud');
    expect(home().away).toBe(true); // it may have moved, so nothing runs here
    expect(home().latched).not.toBeNull();
    expect(() => mac.core.services.chat.send({ threadId: thread.id, text: 'still there?' })).toThrowError(expect.objectContaining({ code: 'home_elsewhere' }));
    expect(() => mac.core.services.routines.due(routineId, Date.now())).not.toThrow();

    // the account tells it
    await mac.core.services.cloudAccount.refresh();
    expect(home().latched).toBeNull();
    expect(home().away).toBe(true);
    expect(home().status()).toEqual({ home: { where: 'cloud', here: false } });

    // the cloud computer is told with the lease, and takes up from what the computer had covered
    await cloud.core.services.runner!.tick();
    expect(cloud.core.services.runner!.mine).toBe(true);
    await settle();
    expect([asked(mac, 'Call the bank'), asked(cloud, 'Call the bank')]).toEqual([0, 1]); // not missed, and once
    expect(await ran(() => cloud.core.services.routines.due(routineId, before))).toEqual({ mac: 0, cloud: 0 }); // ran already

    const after = Date.now();
    expect(await ran(() => { mac.core.services.routines.due(routineId, after); cloud.core.services.routines.due(routineId, after); })).toEqual({ mac: 0, cloud: 1 });

    // one line in the chat for the move, on both, and none doubled by the round
    await mac.core.services.cloudSync!.round('test');
    for (const c of [mac.core, cloud.core]) expect(lines(c, botId, 'Labib moved to the cloud')).toHaveLength(1);
    expect(texts(cloud.core, botId)).toContain('remember the blue folder');
    // told again after a restart, the chat has no second line
    await two.restartCloud();
    await cloud.core.services.runner!.tick();
    await mac.core.services.cloudSync!.round('test');
    for (const c of [mac.core, cloud.core]) expect(lines(c, botId, 'Labib moved to the cloud')).toHaveLength(1);
  }, 60_000);

  it('comes back after the plan ends, once the cloud computer has finished its last task, with all of it', async () => {
    const thread = cloud.core.services.threads.chatFor(botId);
    cloud.core.services.chat.send({ threadId: thread.id, text: 'count the invoices' });
    await settle();

    const sub = (await two.h.ctx.repo.subscriptions.find({}))[0]!;
    await two.h.ctx.repo.subscriptions.update(sub.id, { cancelAtPeriodEnd: true });
    two.h.advance(30 * DAY + 1000);
    await two.h.ctx.repo.computers.update((await computerRow()).id, { state: 'running' });
    await beat(true);
    await backendTick();
    expect((await two.h.ctx.repo.subscriptions.find({}))[0]!.status).toBe('expired');
    expect((await computerRow()).state).toBe('running');

    await mac.core.services.cloudAccount.refresh();
    await home().tick();
    expect(home().status().move).toEqual({ to: 'computer', step: 'waiting' });
    expect(await backendHome()).toBe('cloud');
    expect(home().away).toBe(true);
    // nothing new starts in the cloud meanwhile
    await cloud.core.services.runner!.tick();
    expect(cloud.core.services.runner!.mine).toBe(false);
    expect(await ran(() => { mac.core.services.routines.due(routineId, Date.now()); cloud.core.services.routines.due(routineId, Date.now()); })).toEqual({ mac: 0, cloud: 0 });
    // the end of the last task
    cloud.core.services.threads.addMessage({ id: 'msg_last', threadId: thread.id, role: 'agent', parts: [{ type: 'text', text: 'there are 12 invoices' }], via: 'desktop', status: 'complete', createdAt: Date.now(), updatedAt: Date.now() });

    two.h.advance(MINUTE);
    await beat(false);
    await backendTick();
    expect((await computerRow()).state).toBe('export-only');

    // opened for the copy, then copied, compared and moved
    for (let i = 0; i < 4 && home().away; i++) {
      await mac.core.services.cloudAccount.refresh();
      await home().tick();
      await two.h.work();
    }
    expect(home().status()).toEqual({ home: { where: 'computer', here: true } });
    expect(await backendHome()).toBe('computer');
    expect(home().away).toBe(false);
    expect(texts(mac.core, botId)).toEqual(expect.arrayContaining(['remember the blue folder', 'count the invoices', 'done on cloud', 'there are 12 invoices']));
    expect(lines(mac.core, botId, 'Labib moved to the cloud')).toHaveLength(1);
    expect(lines(mac.core, botId, 'Labib is back on your computer')).toHaveLength(1);

    await mac.core.services.runner!.tick();
    expect(mac.core.services.runner!.mine).toBe(true);
    await settle();
    const now = Date.now();
    expect(await ran(() => { mac.core.services.routines.due(routineId, now); cloud.core.services.routines.due(routineId, now); })).toEqual({ mac: 1, cloud: 0 });
    mac.core.services.chat.send({ threadId: mac.core.services.threads.chatFor(botId).id, text: 'welcome back' });
    await settle();
    expect(texts(mac.core, botId)).toContain('welcome back');
  }, 60_000);
});

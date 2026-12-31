/**
 * An account is given one synced Labib (docs/SYNC-PLAN.md, Phase 6) while its two Labibs run: both hear of it from the
 * backend and begin there and then, with nothing restarted, nothing run twice and nothing they already had missed.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CoreDeps } from '../../desktop/src/main/core/context';
import { SyncSwitch } from '../../desktop/src/main/core/sync/switch';
import { syncStatus } from '../../desktop/src/main/core/sync/status';
import { createOfficeHost } from '../../../labib/packages/office-mcp/src/host';
import { settled, twoCopies, type Copy, type TwoCopies } from './twoCopies';

let two: TwoCopies;
afterEach(() => two?.stop());

const office: Partial<CoreDeps> = { office: (ctx) => createOfficeHost(ctx as never) as never };
const settle = () => settled(two);
const until = async (ok: () => boolean) => { const t0 = Date.now(); while (!ok()) { if (Date.now() - t0 > 10_000) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 20)); } };
const noted = (c: Copy) => existsSync(join(c.dataDir, 'sync', 'on.json'));
const routine = (c: Copy, name: string) => {
  const bot = c.core.services.bots.create({ name, providerId: 'claude-code' });
  return c.core.services.routines.create({ botId: bot.id, name: `${name} brief`, prompt: 'Brief', schedule: '0 0 1 1 *', enabled: true, deliverTo: 'thread' });
};

/** the apps on their own servers a copy offers */
const ownApps = async (c: Copy) => (await Promise.all(['jadawel', 'paypal'].map((search) => c.core.services.composio.catalog({ search, limit: 60 })))).flatMap((r) => r.toolkits.map((t) => t.slug)).filter((s) => s.endsWith('_direct'));

describe('an account given one synced Labib', () => {
  it('has two Labibs until then, and one from then on', async () => {
    two = await twoCopies(undefined, { off: true, mac: office });
    const { mac, cloud } = two;
    routine(mac, 'Local');
    const theirs = routine(cloud, 'Cloudy');
    // nothing is said of it while the account hasn't got it
    await mac.core.services.cloudAccount.refresh();
    for (const c of [mac, cloud]) {
      expect(c.core.services.sync).toBeUndefined();
      expect(syncStatus(c.core.ctx)).toEqual({ on: false, one: false });
      expect(existsSync(join(c.dataDir, 'sync'))).toBe(false);
    }
    // LABIB: Jadawel can be connected on a cloud computer by itself; PayPal only comes with one Labib
    expect(await ownApps(cloud)).toEqual(['jadawel_direct']);
    const manager = mac.core.ctx.s.system.info().officeManagerId!;
    const said: unknown[] = [];
    mac.core.ctx.bus.on((e) => { if (e.event === 'sync.updated') said.push(e.payload); });

    await two.switchOn();
    expect([noted(mac), noted(cloud)]).toEqual([true, true]);
    expect(await mac.core.services.cloudSync!.round('test')).not.toBeNull();
    await mac.core.services.cloudSync!.round('test');
    await cloud.core.services.runner!.tick();
    await mac.core.services.runner!.tick();

    // one Labib, with what the cloud computer had before anything was logged there, and the one leader agent
    expect(mac.core.services.bots.list().map((b) => b.name).sort()).toEqual(cloud.core.services.bots.list().map((b) => b.name).sort());
    expect(mac.core.services.bots.list().map((b) => b.name)).toContain('Cloudy');
    expect(mac.core.services.bots.list().map((b) => b.name)).toContain('Local');
    expect(cloud.core.ctx.s.system.info().officeManagerId).toBe(manager);
    expect(await ownApps(cloud)).toEqual(expect.arrayContaining(['jadawel_direct', 'paypal_direct']));
    expect(syncStatus(mac.core.ctx)).toMatchObject({ on: true, one: true, runs: { where: 'computer', here: true } });
    expect(said.at(-1)).toMatchObject({ one: true });

    const at = Date.now();
    const was = [mac.runtime.prompts.length, cloud.runtime.prompts.length];
    mac.core.services.routines.due(theirs.id, at);
    cloud.core.services.routines.due(theirs.id, at);
    await settle();
    expect([mac.runtime.prompts.length - was[0]!, cloud.runtime.prompts.length - was[1]!]).toEqual([1, 0]);

    // an account no longer named keeps it, on the backend and on a computer started anew
    two.h.ctx.config.syncAccounts.all = false;
    expect((await mac.core.services.cloudAccount.refresh()).account?.sync).toBe(true);
    await two.restartCloud();
    expect(cloud.core.services.sync).toBeTruthy();
    expect(cloud.core.services.bots.list().map((b) => b.name)).toContain('Cloudy');
  }, 60_000);

  it('that is new: its cloud computer takes what the computer has, the leader agent too', async () => {
    two = await twoCopies(undefined, { off: true, mac: office });
    const { mac, cloud } = two;
    const r = routine(mac, 'Local');
    await two.switchOn();
    const follows = [vi.spyOn(mac.core.services.channels, 'follow'), vi.spyOn(cloud.core.services.channels, 'follow')];
    await mac.core.services.cloudSync!.round('test');
    expect(cloud.core.services.bots.list().map((b) => b.name)).toContain('Local');
    expect(cloud.core.services.routines.list().map((x) => x.id)).toEqual([r.id]);
    expect(cloud.core.ctx.s.system.info().officeManagerId).toBe(mac.core.ctx.s.system.info().officeManagerId);
    // the chat channels go where the lease does
    await cloud.core.services.runner!.tick();
    await mac.core.services.runner!.tick();
    for (const f of follows) expect(f).toHaveBeenCalled();
  }, 60_000);

  it('waits for the work under way to end, and carries a workflow run that waits', async () => {
    two = await twoCopies(undefined, { off: true });
    const { cloud } = two;
    const s = cloud.core.services;
    const bot = s.bots.list()[0]!;
    const w = s.workflows.create({
      name: 'Wait',
      nodes: [{ id: 'n0', x: 0, y: 0, kind: 'trigger', trigger: { type: 'manual' } }, { id: 'n1', x: 0, y: 0, kind: 'wait', minutes: 60 }] as never,
      edges: [{ id: 'e0', from: 'n0', to: 'n1' }] as never,
    });
    s.workflows.run(w.id, {});
    await until(() => s.workflows.runs(w.id)[0]?.status === 'waiting');
    const thread = s.threads.create({ botId: bot.id });
    s.threads.update(thread.id, { status: 'running' }, false);

    Object.assign(s.syncSwitch!, { lookAgainMs: 100 });
    await two.switchOn();
    await new Promise((r) => setTimeout(r, 250));
    expect(s.sync).toBeUndefined();
    expect(noted(cloud)).toBe(false);
    s.threads.update(thread.id, { status: 'idle' }, false);
    await until(() => !!s.sync);
    expect(noted(cloud)).toBe(true);
    // the run is this copy's, and says so to the others
    expect(s.workflows.runs(w.id)[0]!.on).toBe(s.sync!.node);
    expect(s.sync!.state.keys('workflowRuns')).toHaveLength(1);
  }, 60_000);

  it('is never one again by being named no more, and a team’s or another workspace’s never begins', async () => {
    two = await twoCopies(undefined, { off: true });
    const s = two.mac.core.services;
    s.syncSwitch!.said(undefined);
    s.syncSwitch!.said(false);
    expect(s.sync).toBeUndefined();
    const { paths } = two.mac.core.ctx;
    const elsewhere = { ...two.mac.core.ctx, paths: { ...paths, dataDir: join(paths.dataDir, 'other'), systemDir: paths.dataDir } };
    let begun = 0;
    const other = new SyncSwitch(elsewhere as never, () => { begun++; });
    other.said(true);
    expect([begun, other.on]).toEqual([0, false]);
    const kill = process.env.LABIB_SYNC;
    process.env.LABIB_SYNC = '0';
    try { s.syncSwitch!.said(true); expect(s.sync).toBeUndefined(); } finally { if (kill === undefined) delete process.env.LABIB_SYNC; else process.env.LABIB_SYNC = kill; }
    s.syncSwitch!.said(true);
    expect(s.sync).toBeTruthy();
    const { sync } = s;
    s.syncSwitch!.said(false);
    s.syncSwitch!.said(true);
    expect(s.sync).toBe(sync);
  }, 60_000);
});

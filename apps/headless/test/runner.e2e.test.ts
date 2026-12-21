/**
 * One Labib on two machines (docs/SYNC-PLAN.md, Phase 3), end to end in one process: the person's computer and their
 * cloud computer are real cores, the backend is labib/server itself. A routine both have runs on one of them each time:
 * the computer's while it is there, the cloud's once it is gone, the computer's again once it is back. Faked: the agents,
 * the machine under the cloud computer, and the channel between the two (they swap changes in memory).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCore, type Core } from '../../desktop/src/main/core/app';
import type { CoreDeps } from '../../desktop/src/main/core/context';
import { FakeRuntime } from '../../desktop/src/main/core/testing/fakeRuntime';
import { silentLogger } from '../../desktop/src/main/core/util';
import { CloudSyncLink } from '../../desktop/src/main/core/sync/cloudLink';
import { localPeer } from '../../desktop/src/main/core/sync/peer';
import { backendTokenFor } from '../../../labib/server/src/context';
import { harness, subscribe, type Harness } from '../../../labib/server/test/helpers';

const wasSync = process.env.LABIB_SYNC;
let root: string;
let h: Harness;
let mac: { core: Core; runtime: FakeRuntime };
let cloud: { core: Core; runtime: FakeRuntime };
let online = true;

async function core(name: string, extra: Partial<CoreDeps>): Promise<{ core: Core; runtime: FakeRuntime }> {
  const dir = join(root, name);
  let runtime!: FakeRuntime;
  const c = createCore({
    paths: { dataDir: join(dir, 'data'), botsRoot: join(dir, 'bots'), filesDir: join(dir, 'data', 'files'), logsDir: join(dir, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: name, log: silentLogger, validate: true, port: 0, host: '127.0.0.1', quiet: true,
    computerBackends: () => [], helperTransport: () => null, ...extra,
  });
  await c.start();
  runtime.reply = () => `done on ${name}`;
  return { core: c, runtime };
}
const settle = () => new Promise((r) => setTimeout(r, 400));

beforeAll(async () => {
  process.env.LABIB_SYNC = '1';
  root = mkdtempSync(join(tmpdir(), 'labib-runner-'));
  h = await harness();
  const { token } = await subscribe(h);
  const toServer = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(url instanceof Request ? url.url : url));
    return h.app.request(u.pathname + u.search, init);
  }) as typeof fetch;
  const row = (await h.ctx.repo.computers.find())[0]!;
  cloud = await core('cloud', { cloud: { publicUrl: row.publicUrl!, controlToken: 'ctl', backendUrl: 'https://api.test', backendToken: backendTokenFor(h.ctx, row.id), maxLiveSessions: 3 }, fetch: toServer });
  mac = await core('mac', { cloudBackendUrl: 'https://api.test', cloudFetch: (async (...a: Parameters<typeof fetch>) => { if (!online) throw new Error('offline'); return toServer(...a); }) as typeof fetch });
  // signed in and paired, as the browser sign-in and the pairing leave it
  const acc = mac.core.services.cloudAccount as unknown as { account: unknown; api: { setToken(t: string): void } };
  acc.account = { token, sealed: false, cloud: { publicUrl: row.publicUrl, key: 'k', token: 't', sealed: false, deviceId: 'd', hostName: 'cloud', role: 'owner', pairedAt: 1 } };
  acc.api.setToken(token);
  mac.core.services.cloudSync = new CloudSyncLink(mac.core.ctx, mac.core.services.sync!, undefined, async () => {
    if (!online) throw new Error('offline');
    return { peer: localPeer(cloud.core.services.sync!), close: () => undefined };
  });
});

afterAll(async () => {
  await mac?.core.stop();
  await cloud?.core.stop();
  rmSync(root, { recursive: true, force: true });
  if (wasSync === undefined) delete process.env.LABIB_SYNC; else process.env.LABIB_SYNC = wasSync;
});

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

    online = false;
    // cut off, but not a minute yet: nobody else may start it, and this one can't ask
    expect(await both()).toEqual({ mac: 0, cloud: 0 });
    h.advance(61_000);
    await h.services.runner.sweep();
    expect(await both()).toEqual({ mac: 0, cloud: 1 });

    online = true;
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

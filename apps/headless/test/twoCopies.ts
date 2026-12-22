/**
 * One Labib on two machines, in one process: the person's computer and their cloud computer are real cores, the backend
 * is labib/server itself. Faked: the agents, the machine under the cloud computer, and the channel between the two (they
 * swap changes in memory).
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCore, type Core } from '../../desktop/src/main/core/app';
import type { CoreDeps } from '../../desktop/src/main/core/context';
import { cloudSecretBox, keyedSecretBox } from '../../desktop/src/main/core/secretBox';
import { FakeRuntime } from '../../desktop/src/main/core/testing/fakeRuntime';
import { silentLogger } from '../../desktop/src/main/core/util';
import { CloudSyncLink } from '../../desktop/src/main/core/sync/cloudLink';
import { localPeer } from '../../desktop/src/main/core/sync/peer';
import { backendTokenFor } from '../../../labib/server/src/context';
import type { HeadlessConfig } from '../src/config';
import { Heartbeat } from '../src/heartbeat';
import { harness, subscribe, type Harness } from '../../../labib/server/test/helpers';

export interface Copy { core: Core; runtime: FakeRuntime; dataDir: string }
export interface TwoCopies {
  h: Harness; mac: Copy; cloud: Copy;
  /** the cloud computer's public address */
  publicUrl: string;
  /** whether the computer reaches anything */
  net: { online: boolean };
  /** the account has one synced Labib from now, and both hear of it as they do outside a test (`off`) */
  switchOn(): Promise<void>;
  /** the cloud computer stopped, and a new core started on its files */
  restartCloud(): Promise<void>;
  /** the computer has been gone for longer than the lease lasts, and the backend noticed */
  lapse(): Promise<void>;
  stop(): Promise<void>;
}

/**
 * `outside`: what either copy reaches on the internet beside the backend (Telegram); `met: false`: the two haven't
 * become one Labib yet (their first round does that); `both`: more parts for each core; `off`: the account has no
 * synced Labib yet (sync/switch.ts), until `switchOn`
 */
export async function twoCopies(outside?: (copy: 'mac' | 'cloud') => typeof fetch, o: { met?: boolean; mac?: Partial<CoreDeps>; both?: (copy: 'mac' | 'cloud') => Partial<CoreDeps>; off?: boolean } = {}): Promise<TwoCopies> {
  const wasSync = process.env.LABIB_SYNC;
  if (o.off) delete process.env.LABIB_SYNC; else process.env.LABIB_SYNC = '1';
  const root = mkdtempSync(join(tmpdir(), 'labib-two-'));
  const net = { online: true };
  const core = async (name: 'mac' | 'cloud', extra: Partial<CoreDeps>): Promise<Copy> => {
    const dir = join(root, name);
    let runtime!: FakeRuntime;
    const c = createCore({
      paths: { dataDir: join(dir, 'data'), botsRoot: join(dir, 'bots'), filesDir: join(dir, 'data', 'files'), logsDir: join(dir, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
      runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
      openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
      version: '0.0.0-test', hostName: name, log: silentLogger, validate: true, port: 0, host: '127.0.0.1', quiet: true,
      computerBackends: () => [], helperTransport: () => null, ...o.both?.(name), ...extra,
    });
    await c.start();
    runtime.reply = () => `done on ${name}`;
    return { core: c, runtime, dataDir: join(dir, 'data') };
  };
  const h = await harness();
  const { token } = await subscribe(h);
  const toServer = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(url instanceof Request ? url.url : url));
    if (u.host !== 'api.test' && outside) return outside('cloud')(url, init);
    return h.app.request(u.pathname + u.search, init);
  }) as typeof fetch;
  const plugged = (f: typeof fetch) => (async (...a: Parameters<typeof fetch>) => { if (!net.online) throw new Error('offline'); return f(...a); }) as typeof fetch;
  const row = (await h.ctx.repo.computers.find())[0]!;
  const cloudDeps = { publicUrl: row.publicUrl!, controlToken: 'ctl', backendUrl: 'https://api.test', backendToken: backendTokenFor(h.ctx, row.id), maxLiveSessions: 3 };
  const startCloud = () => core('cloud', { cloud: cloudDeps, fetch: toServer, secretBox: cloudSecretBox('control-token-of-the-cloud') });
  const cloud = await startCloud();
  const mac = await core('mac', {
    cloudBackendUrl: 'https://api.test', cloudFetch: plugged(toServer), secretBox: keyedSecretBox(Buffer.alloc(32, 7)),
    ...(outside ? { fetch: plugged(outside('mac')) } : {}), ...o.mac,
  });
  // signed in and paired, as the browser sign-in and the pairing leave it
  const acc = mac.core.services.cloudAccount as unknown as { account: unknown; view: object; api: { setToken(t: string): void } };
  acc.account = { token, sealed: false, cloud: { publicUrl: row.publicUrl, key: 'k', token: 't', sealed: false, deviceId: 'd', hostName: 'cloud', role: 'owner', pairedAt: 1 } };
  acc.view = { signedIn: true, paired: true, account: { id: row.ownerId } };
  acc.api.setToken(token);
  const link = () => {
    mac.core.services.cloudSync = new CloudSyncLink(mac.core.ctx, mac.core.services.sync!, undefined, async () => {
      if (!net.online) throw new Error('offline');
      return { peer: localPeer(cloud.core.services.sync!), close: () => undefined };
    });
  };
  if (!o.off) link();
  if (o.met !== false && !o.off) await mac.core.services.cloudSync!.round('first');
  return {
    h, mac, cloud, net, publicUrl: row.publicUrl!,
    switchOn: async () => {
      h.ctx.config.syncAccounts.all = true;
      const cfg = { systemDir: cloud.dataDir, heartbeatMs: 60_000, revision: 1 } as unknown as HeadlessConfig;
      await new Heartbeat({ cfg, cloud: cloudDeps, log: silentLogger, core: () => cloud.core, fetch: toServer }).tick();
      await mac.core.services.cloudAccount.refresh();
      if (mac.core.services.sync) link();
    },
    restartCloud: async () => { await cloud.core.stop(); Object.assign(cloud, await startCloud()); },
    lapse: async () => { h.advance(61_000); await h.services.runner.sweep(); },
    stop: async () => {
      await mac.core.stop();
      await cloud.core.stop();
      rmSync(root, { recursive: true, force: true });
      if (wasSync === undefined) delete process.env.LABIB_SYNC; else process.env.LABIB_SYNC = wasSync;
    },
  };
}

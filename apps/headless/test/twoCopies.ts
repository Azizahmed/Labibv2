/**
 * One Labib on two machines, in one process: the person's computer and their cloud computer are real cores, the backend
 * is labib/server itself. Faked: the agents, the machine under the cloud computer, and the channel between the two (they
 * swap changes in memory, as JSON, answering as the gateway does).
 */
import { cpSync, lstatSync, mkdtempSync, readlinkSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { createCore, type Core } from '../../desktop/src/main/core/app';
import type { CoreDeps } from '../../desktop/src/main/core/context';
import { cloudSecretBox, keyedSecretBox } from '../../desktop/src/main/core/secretBox';
import { FakeRuntime } from '../../desktop/src/main/core/testing/fakeRuntime';
import { RpcError, silentLogger } from '../../desktop/src/main/core/util';
import { createLearningHost } from '@labib/learning';
import { CloudSyncLink } from '../../desktop/src/main/core/sync/cloudLink';
import { localPeer, type SyncPeer } from '../../desktop/src/main/core/sync/peer';
import { backendTokenFor } from '../../../labib/server/src/context';
import type { ComputerRow } from '../../../labib/server/src/db/tables';
import type { HeadlessConfig } from '../src/config';
import { Heartbeat } from '../src/heartbeat';
import { LocaleState } from '../src/locale';
import { harness, subscribe, type Harness } from '../../../labib/server/test/helpers';

/** a folder copied with its junctions as they are (cpSync makes a real folder of one on Windows) */
function copyDir(from: string, to: string): void {
  const links: [string, string][] = [];
  cpSync(from, to, { recursive: true, filter: (src) => {
    if (!lstatSync(src).isSymbolicLink()) return true;
    links.push([readlinkSync(src), join(to, relative(from, src))]);
    return false;
  } });
  for (const [target, at] of links) symlinkSync(target, at, 'junction');
}

export interface Copy {
  core: Core; runtime: FakeRuntime; dataDir: string;
  /** every runtime this copy has had, over its restarts */
  runtimes: FakeRuntime[];
  /** the copy's folder as it stands this moment: the next restart starts from it, as after a process that died here */
  snapshot(): void;
  /** stopped and started again on its files */
  restart(): Promise<void>;
}
export interface TwoCopies {
  h: Harness; mac: Copy; cloud: Copy;
  /** the session of the account */
  token: string;
  /** the cloud computer's public address */
  publicUrl: string;
  /** whether the computer reaches anything */
  net: { online: boolean; backend: boolean; noHome: boolean };
  /** told before each thing a computer asks of the cloud computer (it may throw: the line is cut there) */
  hook: { peer?: (method: keyof SyncPeer, args: unknown[]) => void | Promise<void> };
  /** the account has one synced Labib from now, and both hear of it as they do outside a test (`off`) */
  switchOn(): Promise<void>;
  /** the cloud computer stopped, and a new core started on its files */
  restartCloud(): Promise<void>;
  /** one heartbeat of the cloud computer's: the backend hears whether it is busy, it hears its state */
  beatCloud(): Promise<void>;
  /** another of the person's computers, signed in to the same account */
  addComputer(name: string): Promise<Copy>;
  /** signed in on a computer, as the browser sign-in and the pairing leave it (by default: this account) */
  signIn(copy: Copy, as?: { token: string; id: string }): void;
  /** the backend made a new cloud computer (the old one was deleted): a new core on empty folders */
  newCloud(): Promise<void>;
  /** the computer has been gone for longer than the lease lasts, and the backend noticed */
  lapse(): Promise<void>;
  stop(): Promise<void>;
}

/**
 * What was begun on either copy has had its time: no agent is at work, and none was asked anything new for `ms`. Counted
 * in many small waits, not one: on a slow machine one wait is over before what was begun has had its turn at all.
 */
export async function settled(two: TwoCopies, ms = 400): Promise<void> {
  const steps = 40;
  const cores = () => [two.mac, two.cloud];
  const asked = () => cores().map((c) => c.runtime.prompts.length).join();
  const end = Date.now() + 15_000;
  let was = asked();
  for (let still = 0; still < steps && Date.now() < end; still++) {
    await new Promise((r) => setTimeout(r, ms / steps));
    if (asked() !== was || cores().some((c) => c.core.services.chat.busyThreads() > 0)) { was = asked(); still = -1; }
  }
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
  const net = { online: true, backend: true, noHome: false };
  const hook: TwoCopies['hook'] = {};
  const copies: Copy[] = [];
  const gone: string[] = [];

  const core = async (name: string, extra: () => Partial<CoreDeps>, started: (c: Core) => void = () => undefined): Promise<Copy> => {
    const dir = join(root, name);
    let runtime!: FakeRuntime;
    let snap: string | null = null;
    const start = async (): Promise<Core> => {
      const c = createCore({
        paths: { dataDir: join(dir, 'data'), botsRoot: join(dir, 'bots'), filesDir: join(dir, 'data', 'files'), logsDir: join(dir, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
        runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
        openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
        version: '0.0.0-test', hostName: name, log: silentLogger, validate: true, port: 0, host: '127.0.0.1', quiet: true,
        computerBackends: () => [], helperTransport: () => null,
        learning: (ctx) => createLearningHost(ctx, { fail: (code, message) => new RpcError(code, message) }), ...o.both?.(name === 'cloud' ? 'cloud' : 'mac'), ...extra(),
      });
      await c.start();
      runtime.reply = () => `done on ${name}`;
      return c;
    };
    const first = await start();
    const copy: Copy = {
      core: first, runtime, runtimes: [runtime], dataDir: join(dir, 'data'),
      snapshot: () => {
        snap = mkdtempSync(join(tmpdir(), 'labib-snap-'));
        gone.push(snap);
        copyDir(dir, snap);
      },
      restart: async () => {
        // a process that died says nothing more as it goes
        const was = net.online;
        if (snap) net.online = false;
        await copy.core.stop();
        net.online = was;
        if (snap) {
          rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
          copyDir(snap, dir);
          snap = null;
        }
        copy.core = await start();
        copy.runtime = runtime;
        copy.runtimes.push(runtime);
        started(copy.core);
      },
    };
    started(first);
    copies.push(copy);
    return copy;
  };

  const h = await harness();
  const { token } = await subscribe(h);
  const toServer = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(url instanceof Request ? url.url : url));
    if (u.host !== 'api.test' && outside) return outside('cloud')(url, init);
    return h.app.request(u.pathname + u.search, init);
  }) as typeof fetch;
  const plugged = (f: typeof fetch) => (async (...a: Parameters<typeof fetch>) => { if (!net.online) throw new Error('offline'); return f(...a); }) as typeof fetch;
  // what a computer reaches of the backend: it may be out of reach, or be one from before homes
  const fromComputer = (async (url: string | URL | Request, init?: RequestInit) => {
    if (!net.backend) throw new Error('the backend is out of reach');
    if (net.noHome && String(url instanceof Request ? url.url : url).endsWith('/v1/home')) return new Response(JSON.stringify({ error: { code: 'not_found', message: 'No such page' } }), { status: 404 });
    return toServer(url, init);
  }) as typeof fetch;

  const rowNow = async (): Promise<ComputerRow> => (await h.ctx.repo.computers.find()).find((c) => c.state !== 'deleted')!;
  let row = await rowNow();
  const account = row.ownerId;
  const publicUrl = row.publicUrl!;
  let cloudDeps = { publicUrl, controlToken: 'ctl', backendUrl: 'https://api.test', backendToken: backendTokenFor(h.ctx, row.id), maxLiveSessions: 3 };
  const cloud = await core('cloud', () => ({ cloud: cloudDeps, fetch: toServer, secretBox: cloudSecretBox('control-token-of-the-cloud') }));

  /** what the gateway answers with (handlers.ts `sync.*`), over a line that may be cut, everything as JSON */
  const peerNow = (): SyncPeer => {
    const born = cloud.core;
    const sync = born.services.sync!;
    const local = localPeer(sync);
    const real: SyncPeer = {
      ...local,
      digest: async () => { for (const b of born.ctx.store.bots.get()) sync.scanAgent(b); return local.digest(); },
    };
    const wire = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)) as T);
    return Object.fromEntries(Object.entries(real).map(([method, fn]) => [method, async (...args: unknown[]) => {
      if (!net.online) throw new Error('offline');
      await hook.peer?.(method as keyof SyncPeer, args);
      if (cloud.core !== born) throw new Error('the cloud computer went away');
      return wire(await (fn as (...a: unknown[]) => Promise<unknown>)(...wire(args)));
    }])) as unknown as SyncPeer;
  };

  const signedInAs = new WeakMap<Copy, { token: string; id: string }>();
  type Account = { account: unknown; view: object; api: { setToken(t: string): void }; save(a: unknown): void; publish(n: object): void };
  const attach = (copy: Copy, c: Core) => {
    const as = signedInAs.get(copy) ?? { token, id: account };
    const acc = c.services.cloudAccount as unknown as Account;
    acc.account = { token: as.token, sealed: false, cloud: { publicUrl: row.publicUrl, key: 'k', token: 't', sealed: false, deviceId: 'd', hostName: 'cloud', role: 'owner', pairedAt: 1 } };
    acc.view = { signedIn: true, paired: true, account: { id: as.id } };
    acc.api.setToken(as.token);
    // the pairing is the faked channel's: a cloud computer made new has the new address
    (c.services.cloudAccount as unknown as { pair(): Promise<unknown> }).pair = async () => {
      const a = acc.account as { cloud?: object } | null;
      if (a) a.cloud = { publicUrl: row.publicUrl, key: 'k', token: 't', sealed: false, deviceId: 'd', hostName: 'cloud', role: 'owner', pairedAt: Date.now() };
      return { paired: true, deviceId: 'd' };
    };
    if (c.services.sync) link(c);
  };
  const link = (c: Core) => {
    c.services.cloudSync = new CloudSyncLink(c.ctx, c.services.sync!, undefined, async () => {
      if (!net.online) throw new Error('offline');
      return { peer: peerNow(), close: () => undefined };
    });
  };
  const computer = async (name: string, more: Partial<CoreDeps> = {}): Promise<Copy> => {
    let made: Copy | undefined;
    const copy = await core(name, () => ({
      cloudBackendUrl: 'https://api.test', cloudFetch: plugged(fromComputer), secretBox: keyedSecretBox(Buffer.alloc(32, name.length + 4)),
      ...(outside ? { fetch: plugged(outside('mac')) } : {}), ...more,
    }), (c) => { if (made) attach(made, c); });
    made = copy;
    attach(copy, copy.core);
    return copy;
  };
  const mac = await computer('mac', o.mac);
  if (o.met !== false && !o.off) await mac.core.services.cloudSync!.round('first');

  const beatCloud = async () => {
    const cfg = { systemDir: cloud.dataDir, heartbeatMs: 60_000, revision: 1 } as unknown as HeadlessConfig;
    await new Heartbeat({ cfg, cloud: cloudDeps, locale: new LocaleState(cloud.dataDir, {}), log: silentLogger, core: () => cloud.core, fetch: toServer }).tick();
  };
  return {
    h, mac, cloud, net, hook, token, publicUrl,
    switchOn: async () => {
      h.ctx.config.syncAccounts.all = true;
      await beatCloud();
      await mac.core.services.cloudAccount.refresh();
      if (mac.core.services.sync) link(mac.core);
    },
    restartCloud: () => cloud.restart(),
    beatCloud,
    addComputer: (name) => computer(name),
    signIn: (copy, as) => {
      signedInAs.set(copy, as ?? { token, id: account });
      attach(copy, copy.core);
      copy.core.services.home?.accountChanged();
    },
    newCloud: async () => {
      row = await rowNow();
      cloudDeps = { publicUrl: row.publicUrl!, controlToken: 'ctl', backendUrl: 'https://api.test', backendToken: backendTokenFor(h.ctx, row.id), maxLiveSessions: 3 };
      await cloud.core.stop();
      rmSync(join(root, 'cloud'), { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
      await cloud.restart();
    },
    lapse: async () => { h.advance(61_000); await h.services.runner.sweep(); },
    stop: async () => {
      for (const c of copies) await c.core.stop();
      for (const d of [root, ...gone]) rmSync(d, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
      if (wasSync === undefined) delete process.env.LABIB_SYNC; else process.env.LABIB_SYNC = wasSync;
    },
  };
}

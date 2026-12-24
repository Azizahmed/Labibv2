/**
 * Phase 6.4 and 6.5 end to end, with nothing faked but the money and the machine room:
 *
 *   labib/server (in this process, its fake EdfaPay) ── HttpControl ──► the packed `labib-headless` (a real process, started
 *   by a stand-in for CranL with the environment the backend gives a sandbox) ◄── the desktop's own `CloudAccountService`
 *   and `GatewayClient` over the end-to-end channel, as the app uses them.
 *
 * A person signs in, pays, gets a computer, pairs, talks to a bot, sets a routine, and leaves: the routine runs without
 * the laptop. Then the exports, the backups and a repair, and the rules the computer switcher and "only in the cloud"
 * read from what the backend says.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as netServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { WebSocket } from 'ws';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CloudApi, GatewayClient, cloudDirectUrl, closeRelaySessions, directSession, parseSignedInLink, pathOfUrl, relayFetch, startPkce, type RelayTransportCtor } from '@appubot/client';
import { CLOUD_SIGNED_IN_LINK, fromBase64Url, type CloudConnection, type Message } from '@appubot/protocol';
import { cloudOnlyInEffect, cloudOnlyOffered, cloudPhase, hasComputer, workingClouds } from '@appubot/chat-core';
import { CloudAccountService } from '../../desktop/src/main/core/services/cloudAccount';
import type { CoreCtx } from '../../desktop/src/main/core/context';
import { silentLogger } from '../../desktop/src/main/core/util';
import { loadConfig } from '../../../labib/server/src/config';
import { build, type Built } from '../../../labib/server/src/build';
import { HttpControl } from '../../../labib/server/src/adapters/compute/control';
import { DevMessenger } from '../../../labib/server/src/adapters/messaging';
import { FakePaymentProvider } from '../../../labib/server/src/adapters/payment/fake';
import { ProcessComputerProvider } from './processProvider';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../..');
const SECRET = 'e2e-secret-e2e-secret-e2e-secret-0123456789';

let root: string;
let bundle: string;
let base: string;
let b: Built;
let payments: FakePaymentProvider;
let compute: ProcessComputerProvider;
let mail: DevMessenger;
let stop: () => void;
let offset = 0;

const freePort = (): Promise<number> => new Promise((res, rej) => {
  const s = netServer();
  s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => res(p)); });
  s.on('error', rej);
});
const until = async <T>(fn: () => Promise<T> | T, ok: (v: T) => boolean, ms = 30_000): Promise<T> => {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (ok(v)) return v;
    if (Date.now() - t0 > ms) throw new Error(`timed out; last: ${JSON.stringify(v).slice(0, 400)}${compute.procs.size ? `\ncomputer log: ${compute.first.out.join('').slice(-1500)}` : ''}`);
    await new Promise((r) => setTimeout(r, 50));
  }
};

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-e2e-'));
  bundle = join(root, 'bundle');
  // the very bundle the image installs
  execFileSync('node', [join(repo, 'apps/headless/scripts/pack.mjs'), '--out', bundle], { stdio: 'ignore' });
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  const config = loadConfig({
    MEMORY_DB: '1', SERVER_SECRET: SECRET, PUBLIC_URL: base, WEB_URL: 'https://web.test', APP_SCHEME: 'labib', RATE_LIMIT_IP_PER_MIN: '100000', RATE_LIMIT_ACCOUNT_PER_MIN: '100000',
  });
  payments = new FakePaymentProvider();
  compute = new ProcessComputerProvider({ bundle, agent: join(here, 'agent.mjs'), root: join(root, 'computers') });
  mail = new DevMessenger(() => undefined);
  b = await build(config, { payments, compute, control: new HttpControl(), messenger: mail, log: () => undefined, clock: () => Date.now() + offset });
  const server = serve({ fetch: b.app.fetch, port, hostname: '127.0.0.1' });
  await new Promise((r) => setTimeout(r, 50));
  b.worker.start(40);
  stop = () => { b.worker.stop(); server.close(); };
}, 120_000);

afterAll(() => {
  closeRelaySessions();
  compute?.killAll();
  stop?.();
  rmSync(root, { recursive: true, force: true });
});

const device = { name: 'Aziz’s Mac', platform: 'macos' as const };

/** the person in the browser: the sign-in page, the code from "email", the link back to the app */
async function browser(url: string, email: string): Promise<{ code: string; state: string }> {
  expect((await fetch(url)).status).toBe(200);
  const u = new URL(url);
  offset += 31_000;
  const asked = await fetch(`${base}/sign-in/otp/request`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier: email }) });
  expect(asked.status).toBe(200);
  const done = await fetch(`${base}/sign-in/otp/complete`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ identifier: email, code: mail.lastCode(email), challenge: u.searchParams.get('challenge'), state: u.searchParams.get('state'), redirect: u.searchParams.get('redirect') }),
  });
  expect(done.status).toBe(200);
  return parseSignedInLink(((await done.json()) as { redirectUrl: string }).redirectUrl)!;
}

async function signedInApi(email: string): Promise<CloudApi> {
  const api = new CloudApi({ baseUrl: base });
  const pk = await startPkce(base, CLOUD_SIGNED_IN_LINK);
  const { code } = await browser(pk.url, email);
  await api.redeemGrant(code, pk.verifier, device);
  return api;
}

/** the window's second gateway client, as `cloudClient.ts` makes it, over the channel straight to the computer */
async function connect(info: CloudConnection): Promise<{ client: GatewayClient; fetch: typeof fetch; close(): void }> {
  const session = () => directSession({ url: cloudDirectUrl(info.publicUrl), macKey: fromBase64Url(info.key)!, cloud: true, WebSocketImpl: relayWs() });
  const client = new GatewayClient({
    baseUrl: info.publicUrl, token: info.token, device: { id: info.deviceId, name: 'Aziz’s Mac', platform: 'desktop', appVersion: '1.0.0' },
    WebSocketImpl: ws(), openSocket: (u) => session().openSocket(pathOfUrl(u)), connectTimeoutMs: 20_000, callTimeoutMs: 30_000,
  });
  client.connect();
  await until(() => client.state, (s) => s === 'connected');
  return { client, fetch: relayFetch(session), close: () => { client.close(); session().close(); } };
}
const ws = (): typeof globalThis.WebSocket => WebSocket as unknown as typeof globalThis.WebSocket;
const relayWs = (): RelayTransportCtor => WebSocket as unknown as RelayTransportCtor;

/** the names in a zip's central directory (the export writes entries with data descriptors: only the directory at the end is complete) */
function zipNames(zip: Buffer): string[] {
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--;
  expect(end).toBeGreaterThanOrEqual(0);
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  const names: string[] = [];
  for (let i = 0; i < count; i++) {
    expect(zip.readUInt32LE(at)).toBe(0x02014b50);
    const n = zip.readUInt16LE(at + 28), x = zip.readUInt16LE(at + 30), c = zip.readUInt16LE(at + 32);
    names.push(zip.subarray(at + 46, at + 46 + n).toString('utf8'));
    at += 46 + n + x + c;
  }
  return names;
}

const text = (m: Message): string => m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('');

describe('a person buys a Labib computer and uses it from the app', () => {
  const email = 'aziz-e2e@example.com';
  let acc: CloudAccountService;
  let api: CloudApi;
  let info: CloudConnection;
  let link: Awaited<ReturnType<typeof connect>>;
  let botId: string;
  const dataDir = () => join(root, 'laptop');

  beforeAll(() => {
    mkdirSync(dataDir(), { recursive: true });
    const ctx = {
      deps: { hostName: 'Aziz’s Mac', version: '1.0.0', openExternal: () => undefined, windowHidden: () => false, log: silentLogger, cloudBackendUrl: base },
      paths: { dataDir: dataDir() }, log: silentLogger, bus: { emit: () => undefined }, s: { notifications: { notify: () => undefined } }, gateway: { port: 0 },
    } as unknown as CoreCtx;
    acc = new CloudAccountService(ctx);
  });
  afterAll(() => { link?.close(); acc.shutdown(); });

  it('signs in, pays, and the computer comes up as a real process the backend bootstrapped', async () => {
    const { url } = await acc.startSignIn();
    await acc.finishSignIn(await browser(url, email));
    api = await signedInApi(email);
    const co = await acc.checkout({ plan: 'pro', interval: 'monthly' });
    const paid = payments.webhookFor(co.sessionId);
    expect((await fetch(`${base}/v1/webhooks/edfapay`, { method: 'POST', headers: paid.headers, body: paid.body })).status).toBe(200);
    await acc.afterCheckout();
    const v = await until(() => acc.status(true), (x) => x.computer?.state === 'running', 90_000);
    expect(v.computer?.computer?.publicUrl).toBe(`http://127.0.0.1:${compute.first.port}`);
    expect(v.computer?.computer?.hostName).toBeTruthy();
    // the backend bootstrapped it: the computer knows its address and answers as a cloud computer
    const health = await (await fetch(`${v.computer!.computer!.publicUrl}/api/health`)).json();
    expect(health).toMatchObject({ ok: true, hostName: v.computer!.computer!.hostName });
  }, 150_000);

  it('sends heartbeats the backend records', async () => {
    const owner = (await b.ctx.repo.accounts.find({ email }))[0]!;
    const row = await until(async () => (await b.ctx.repo.computers.find({ ownerId: owner.id }))[0]!, (c) => c.lastHeartbeatAt !== null && c.version === 1);
    expect(row.lastHeartbeatAt).toBeGreaterThan(0);
  });

  it('is a computer the switcher lists, and "only in the cloud" reads it as a computer that can work', async () => {
    const view = await acc.status(true);
    // what the switcher (ComputerMenu → cloudTargets) lists a computer by: the account has one, and it is running
    expect(hasComputer(view)).toBe(true);
    expect(cloudPhase(view)).toBe('running');
    const usable = workingClouds(view);
    expect(usable).toEqual([{}]);
    expect(cloudOnlyOffered({ chosen: false, usable })).toBe(true);
    expect(cloudOnlyInEffect({ chosen: true, usable })).toBe(true);
    // the plan lapses on the backend: the choice stops holding, so this laptop is a place bots work again
    const owner = (await b.ctx.repo.accounts.find({ email }))[0]!;
    const comp = (await b.ctx.repo.computers.find({ ownerId: owner.id }))[0]!;
    await b.ctx.repo.computers.update(comp.id, { state: 'on-hold' });
    try {
      const held = await acc.refresh();
      expect(workingClouds(held)).toEqual([]);
      expect(cloudOnlyInEffect({ chosen: true, usable: workingClouds(held) })).toBe(false);
      expect(cloudOnlyOffered({ chosen: true, usable: workingClouds(held) })).toBe(true);
    } finally {
      await b.ctx.repo.computers.update(comp.id, { state: 'running' });
      await acc.refresh();
    }
  });

  it('pairs the app to it through the backend: the code, the pinned key, and the end-to-end channel', async () => {
    const r = await acc.pair();
    expect(r.paired).toBe(true);
    info = acc.connection()!;
    expect(info).toMatchObject({ role: 'owner', publicUrl: `http://127.0.0.1:${compute.first.port}` });
    expect(fromBase64Url(info.key)).toHaveLength(32);
    expect((await acc.devices()).devices).toHaveLength(1);
    link = await connect(info);
    // the test before put it on hold for a moment: a heartbeat in that moment told the computer so, and its next one tells it otherwise
    const sys = await until(() => link.client.call('system.info'), (i) => i.cloud?.state === 'ok', 10_000);
    expect(sys.cloud).toMatchObject({ state: 'ok', publicUrl: info.publicUrl });
    expect(link.client.role).toBe('owner');
  });

  it('talks to a bot on the computer, which runs the agent, and keeps the backend’s secrets from it', async () => {
    const bots = await link.client.call('bots.list');
    botId = bots[0]!.id;
    const asked = await link.client.call('chat.send', { botId, text: 'hello' });
    const reply = await until(() => link.client.call('threads.messages', { id: asked.userMessage.threadId }), (ms) => ms.some((m) => m.id === asked.agentMessageId && m.status === 'complete'));
    expect(text(reply.find((m) => m.id === asked.agentMessageId)!)).toBe('Hello, world');
    // the agent is a child of the computer's process: neither token is in what it can read
    for (const name of ['LABIB_CLOUD_CONTROL_TOKEN', 'LABIB_CLOUD_BACKEND_TOKEN']) {
      const q = await link.client.call('chat.send', { botId, text: `env:${name}` });
      const ms = await until(() => link.client.call('threads.messages', { id: q.userMessage.threadId }), (x) => x.some((m) => m.id === q.agentMessageId && m.status === 'complete'));
      expect(text(ms.find((m) => m.id === q.agentMessageId)!)).toMatch(/\(unset\)/);
    }
  }, 60_000);

  it('runs a routine while the laptop is gone, and the backend hears the bot finished', async () => {
    const rt = await link.client.call('routines.create', { botId, name: 'Morning', prompt: 'good morning', schedule: '*/2 * * * * *' });
    // the laptop closes: no window, no channel, no account polling
    link.close();
    acc.shutdown();
    closeRelaySessions();
    const ran = await until(async () => {
      const again = await connect(info);
      try { return { link: again, rt: (await again.client.call('routines.list')).find((r) => r.id === rt.id)! }; } finally { again.close(); }
    }, (x) => !!x.rt.lastRunAt && !!x.rt.lastThreadId, 30_000);
    expect(ran.rt.lastRunAt).toBeGreaterThan(rt.createdAt);
    link = await connect(info);
    const thread = await link.client.call('threads.get', { id: ran.rt.lastThreadId! });
    expect(thread.messages.some((m) => m.role === 'agent' && text(m) === 'Hello, world')).toBe(true);
    await link.client.call('routines.delete', { id: rt.id });
    // the computer's heartbeat carried the notice (the bot's name and the kind: never the words)
    const n = await until(() => api.notices(0), (x) => x.items.length > 0);
    expect(n.items.map((i) => i.kind)).toContain('done');
    expect(JSON.stringify(n)).not.toContain('Hello, world');
  }, 90_000);

  it('exports the bots as a zip over the channel, with the secrets left out (6.5)', async () => {
    writeFileSync(join(compute.first.root, 'bots', 'notes-for-export.txt'), 'remember the milk');
    const exp = await link.client.call('cloud.export');
    expect(exp.size).toBeGreaterThan(100);
    const res = await link.fetch(`${info.publicUrl}/files/${exp.fileId}?download=1`, { headers: { authorization: `Bearer ${info.token}` } });
    expect(res.ok).toBe(true);
    const zip = join(root, 'export.zip');
    writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
    const names = zipNames(readFileSync(zip));
    expect(names.some((n) => n.endsWith('notes-for-export.txt'))).toBe(true);
    for (const secret of ['devices.json', 'connect.json', 'agent-keys.json', 'vault.json']) expect(names.some((n) => n.endsWith(secret))).toBe(false);
    expect(execFileSync('unzip', ['-p', zip, names.find((n) => n.endsWith('notes-for-export.txt'))!], { encoding: 'utf8' })).toBe('remember the milk');
  });

  it('lists the backups and survives a repair: the computer is rebuilt, told its address again, and still answers (6.5)', async () => {
    const owner = (await b.ctx.repo.accounts.find({ email }))[0]!;
    const comp = (await b.ctx.repo.computers.find({ ownerId: owner.id }))[0]!;
    await compute.createBackup(comp.providerId!, 'manual');
    const list = await acc.backups();
    expect(list.backups.map((x) => x.kind)).toContain('manual');
    await acc.repair({ kind: 'recover' });
    await until(() => api.computer(), (c) => c.repair?.state === 'done', 40_000);
    const calls = await link.client.call('system.info');
    expect(calls.cloud).toMatchObject({ state: 'ok', publicUrl: info.publicUrl });
    expect(await acc.start()).toMatchObject({ state: 'running' });
  }, 90_000);

  it('removes the paired device when the person removes it in their account, and the computer refuses it from then on', async () => {
    const devices = await acc.devices();
    await acc.removeDevice(devices.devices[0]!.id);
    link.close();
    const answer = await until(async () => {
      const c = new GatewayClient({
        baseUrl: info.publicUrl, token: info.token, device: { id: info.deviceId, name: 'Aziz’s Mac', platform: 'desktop', appVersion: '1.0.0' }, WebSocketImpl: ws(),
        openSocket: (u) => directSession({ url: cloudDirectUrl(info.publicUrl), macKey: fromBase64Url(info.key)!, cloud: true, WebSocketImpl: relayWs() }).openSocket(pathOfUrl(u)), connectTimeoutMs: 5000,
      });
      c.connect();
      const end = Date.now() + 8000; // a loaded machine: the channel can take seconds to open
      while (c.state !== 'connected' && c.state !== 'unauthorized' && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
      const state = c.state;
      c.close();
      return state;
    }, (s) => s === 'unauthorized', 50_000); // the removal reaches the computer with its next heartbeat
    expect(answer).toBe('unauthorized');
  }, 90_000);
});

describe('the control token and the pass', () => {
  it('a stranger cannot reach /control on the computer', async () => {
    const owner = (await b.ctx.repo.accounts.find({ email: 'aziz-e2e@example.com' }))[0]!;
    const comp = (await b.ctx.repo.computers.find({ ownerId: owner.id }))[0]!;
    const r = await fetch(`${comp.publicUrl}/control/status`, { headers: { authorization: 'Bearer nope' } });
    expect(r.status).toBe(401);
    expect(readFileSync(join(root, 'bundle', 'package.json'), 'utf8')).toContain('@trycua/cua-driver');
  });
});

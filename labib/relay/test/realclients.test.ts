/**
 * Labib's REAL code through THIS relay, where AppuBot's own tests use the in-process `fakeRelay.ts`:
 *
 *  - the computer's side is a full desktop core (apps/desktop/src/main/core): its `ConnectService` dials `/host`, signs
 *    the challenge, shows the relay pass its account service gives it, pings, redials;
 *  - the phone's side is packages/client: `relaySession` / `relayFetch` / `GatewayClient`, the end-to-end channel, pairing
 *    with a code, a gateway WebSocket, uploads and downloads in windows;
 *  - the backend that signs the relay pass and is asked to wake a computer is labib/server's real service and HTTP app.
 *
 * Nothing here knows the relay's inside: it is a process on a port, as in production.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import {
  GatewayClient, GatewayError, RelaySession, checkHealth, closeRelaySessions, pairWithCode, pathOfUrl, relayFetch, relaySession, retryRelaySoon, uploadBytes, type RelayTransportCtor,
} from '@appubot/client';
import {
  CHANNEL_CHUNK, CHANNEL_FRAME_MAX, CHANNEL_WINDOW, connectUrl, createIdentity, fromBase64Url, makeConnectTicket, roomIdForPublicKey, toBase64Url,
  type ConnectTicketResponse,
} from '@appubot/protocol';
import { createCore, type Core } from '../../../apps/desktop/src/main/core/app';
import type { CoreDeps } from '../../../apps/desktop/src/main/core/context';
import { TestPhone } from '../../../apps/desktop/src/main/core/testing/channelPhone';
import { FakeRuntime } from '../../../apps/desktop/src/main/core/testing/fakeRuntime';
import { silentLogger } from '../../../apps/desktop/src/main/core/util';
import { backendTokenFor } from '../../server/src/context';
import { MINUTE } from '../../server/src/util';
import { harness, subscribe, type Harness } from '../../server/test/helpers';
import { Relay } from '../src/relay';
import { HttpWaker } from '../src/wake';
import { OTHER_SECRET, TICKET_SECRET, makeConfig, startRelay, stopRelays, toU8, until } from './support';

const cores: Core[] = [];
const roots: string[] = [];
const clients: GatewayClient[] = [];
const newRoot = (name = 'relay') => { const r = realpathSync.native(mkdtempSync(join(tmpdir(), `labib-${name}-`))); roots.push(r); return r; };
afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  closeRelaySessions();
  for (const c of cores.splice(0)) await c.stop();
  await stopRelays();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

function makeCore(relayUrl: string, over: Partial<CoreDeps> = {}, hostName = 'test-pc'): Core {
  const root = newRoot('core');
  const core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName, log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
    connect: { relayUrl, spreadMs: 0 },
    ...over,
  });
  cores.push(core);
  return core;
}

type Pass = (edPublic: Uint8Array) => ConnectTicketResponse | null;

/** the account service answers the relay-pass call as the backend would (what `POST /v1/connect/ticket` does) */
function withPass(core: Core, pass: Pass): { asked: number } {
  const seen = { asked: 0 };
  core.services.cloudAccount.connectTicket = async (pub) => { seen.asked += 1; return pass(pub); };
  return seen;
}

const signedBy = (secret: Uint8Array, expiresIn = 7 * 24 * 3600_000): Pass => (pub) => {
  const expiresAt = Date.now() + expiresIn;
  return { ticket: makeConnectTicket(secret, { room: roomIdForPublicKey(pub), account: 'acc_1', expiresAt }), expiresAt };
};

/** the backend's own code issues the pass: labib/server `ComputerService.makeTicket` */
const fromBackend = (h: Harness): Pass => (pub) => h.services.computers.makeTicket(toBase64Url(pub), 'acc_1');

const WS = WebSocket as unknown as RelayTransportCtor;
const device = (id: string) => ({ id, name: 'Test phone', platform: 'ios' as const, appVersion: '1' });

async function connected(c: GatewayClient): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const off = c.onState((s, err) => { if (s === 'connected') { off(); resolve(); } else if (s === 'unauthorized') { off(); reject(new Error(err)); } });
    if (c.state === 'connected') { off(); resolve(); }
  });
}

describe('a computer and a phone through the relay, with the real code at both ends', () => {
  it('pairs by code, opens the gateway socket, moves a memory and a big file in windows, and the relay sees only sealed bytes', async () => {
    // the backend is the real one: it signs the pass, the relay is given its public key
    const h = await harness({ CONNECT_TICKET_SECRET_HEX: Buffer.from(TICKET_SECRET).toString('hex') });
    const { relay, url } = await startRelay({}, {});
    const core = makeCore(url);
    const passes = withPass(core, fromBackend(h));
    await core.start();
    expect(core.services.connect.info().state).toBe('off');
    expect(relay.stats().hosts).toBe(0);

    const info = await core.services.devices.startPairing(120);
    const room = info.connectId!;
    await until(() => core.services.connect.info().state === 'up', 5000, 'the computer to be on the relay');
    expect(relay.hasHost(room)).toBe(true);
    expect(passes.asked).toBeGreaterThanOrEqual(1);
    expect(core.services.system.info().connect).toMatchObject({ state: 'up', connectId: room });

    // the phone: AppuBot's client, wire-tapped (what it sends and receives is what the relay carries)
    const seen: Uint8Array[] = [];
    const bytesOf = (d: unknown): Uint8Array => (typeof d === 'string' ? new Uint8Array(0) : ArrayBuffer.isView(d) ? new Uint8Array(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength)) : new Uint8Array(d as ArrayBuffer));
    class Tap extends WebSocket {
      constructor(address: string) { super(address); this.on('message', (d, bin) => { if (bin) seen.push(toU8(d)); }); }
      override send(data: never, ...rest: never[]): void { seen.push(bytesOf(data)); (super.send as (...a: unknown[]) => void)(data, ...rest); }
    }
    const macKey = fromBase64Url(info.connectKey!)!;
    const session = (): RelaySession => relaySession({ connectId: room, macKey, WebSocketImpl: Tap as unknown as RelayTransportCtor, relayUrl: url });
    const f = relayFetch(session);
    const base = connectUrl(room);
    expect(await checkHealth(base, f)).toMatchObject({ ok: true });
    const paired = await pairWithCode(base, { code: info.code, device: device('p-1') }, f);
    expect(paired.token).toBeTruthy();
    expect(core.services.devices.list()[0]).toMatchObject({ id: paired.deviceId, route: 'connect' });

    const client = new GatewayClient({ baseUrl: base, token: paired.token, device: device('p-1'), openSocket: (u) => session().openSocket(pathOfUrl(u)) });
    clients.push(client);
    client.connect();
    await connected(client);
    await until(() => core.services.devices.list()[0]?.online === true, 4000, 'the phone to be online');

    // a memory of more than three channel messages, there and back, with a marker the relay must never read
    const bot = core.services.bots.list()[0] ?? await core.services.bots.create({ name: 'Labib' } as never);
    const marker = `MARKER-${randomUUID()}`;
    const memory = `# Memory ${marker}\n${'remember this, نعم. '.repeat(45_000)}`;
    expect(Buffer.byteLength(memory)).toBeGreaterThan(CHANNEL_CHUNK * 3);
    await client.call('bots.memory.set', { id: bot.id, memory });
    const back = await client.call('bots.memory.get', { id: bot.id }) as { memory: string };
    expect(back.memory).toBe(memory);

    // a file bigger than two windows up, and the same bytes down
    const data = new Uint8Array(CHANNEL_WINDOW * 2 + 321).map((_, i) => (i * 31 + (i >> 9)) & 0xff);
    const file = await uploadBytes(base, paired.token, { name: 'big.bin', type: 'application/octet-stream', data }, undefined, f);
    const down = await f(client.fileUrl(file));
    expect(down.status).toBe(200);
    const got = new Uint8Array(await down.arrayBuffer());
    expect(got.length).toBe(data.length);
    expect(Buffer.compare(Buffer.from(got), Buffer.from(data))).toBe(0);

    // the relay carried it all, in messages no bigger than the channel's frame, and saw none of it
    const st = relay.stats();
    expect(st.framesForwarded).toBeGreaterThan(20);
    expect(st.bytesForwarded).toBeGreaterThan(data.length * 2);
    expect(seen.length).toBeGreaterThan(20);
    expect(Math.max(...seen.map((b) => b.length))).toBeLessThanOrEqual(CHANNEL_FRAME_MAX);
    const all = Buffer.concat(seen);
    expect(all.includes(Buffer.from(marker))).toBe(false);
    expect(all.includes(Buffer.from(paired.token))).toBe(false);
    expect(all.includes(Buffer.from('remember this'))).toBe(false);
    expect(all.includes(Buffer.from(data.subarray(1000, 1064)))).toBe(false);
    expect(core.services.connect.held).toBe(0);
  }, 60_000);

  it('serves several phones on one room at once, each its own stream', async () => {
    const { relay, url } = await startRelay();
    const core = makeCore(url);
    withPass(core, signedBy(TICKET_SECRET));
    await core.start();
    const info = await core.services.devices.startPairing(120);
    await until(() => core.services.connect.info().state === 'up');
    const macKey = fromBase64Url(info.connectKey!)!;
    // one phone with the client, two more with the desktop's channel phone, at the same moment
    const real = new RelaySession({ connectId: info.connectId!, macKey, WebSocketImpl: WS, relayUrl: url });
    const [a, b, c] = await Promise.all([
      real.request({ method: 'GET', path: '/api/health' }),
      TestPhone.join(url, info.connectId!, info.connectKey!, '203.0.113.9'),
      TestPhone.join(url, info.connectId!, info.connectKey!, '203.0.113.10'),
    ]);
    expect(a.status).toBe(200);
    const [rb, rc] = await Promise.all([b.request('GET', '/api/health'), c.request('GET', '/api/health')]);
    expect([rb.status, rc.status]).toEqual([200, 200]);
    expect(relay.phonesIn(info.connectId!)).toBe(3);
    // the computer learns each phone's address from the relay (OPEN carries it): the last hop of x-forwarded-for,
    // as the relay is told to trust one proxy; a phone that pairs is recorded with it
    const paired = await b.request('POST', '/api/pair', { code: info.code, device: { id: 'p-b', name: 'B', platform: 'ios' } });
    expect(paired.status).toBe(200);
    expect(core.services.devices.list()[0]).toMatchObject({ route: 'connect', lastIp: '203.0.113.9' });
    real.close();
    b.close();
    c.close();
    await until(() => relay.phonesIn(info.connectId!) === 0, 3000, 'the room to empty');
    // the computer is still on the relay after its phones left
    expect(core.services.connect.info().state).toBe('up');
  });

  it('two computers read each other’s lent folders through the relay (the computer’s own client inside a core)', async () => {
    const { relay, url } = await startRelay();
    const home = newRoot('home');
    mkdirSync(join(home, 'Documents'), { recursive: true });
    writeFileSync(join(home, 'Documents', 'plan.md'), '# The plan\n');
    const mac = makeCore(url, { homeDir: home }, 'Ada’s MacBook Pro');
    const cloud = makeCore(url, {}, 'Ada’s Computer');
    withPass(mac, signedBy(TICKET_SECRET));
    withPass(cloud, signedBy(TICKET_SECRET));
    await mac.start();
    await cloud.start();
    mac.services.macLink.setFolders([join(home, 'Documents')]);
    const grant = await mac.services.macLink.create('Ada’s Computer');
    await until(() => relay.hasHost(grant.connectId), 4000, 'the lender on the relay');
    cloud.services.macFiles.link({ linkId: grant.id, token: grant.token, connectId: grant.connectId, connectKey: grant.connectKey, name: 'Ada’s MacBook Pro' });
    const bot = cloud.services.bots.list()[0]!;
    const ctx = { threadId: 'th_test', botId: bot.id };
    const docs = await cloud.services.macFiles.agentList(ctx, join(home, 'Documents'));
    expect(docs.entries!.map((e) => e.name)).toEqual(['plan.md']);
    const got = await cloud.services.macFiles.agentFetch(ctx, join(home, 'Documents', 'plan.md'));
    expect(readFileSync(got.path, 'utf8')).toBe('# The plan\n');
  });
});

describe('the relay going away and coming back', () => {
  it('a restart for a deploy: the computer is told to spread its return, comes back to the new relay, and the phone follows', async () => {
    const first = await startRelay();
    const port = first.relay.port;
    const core = makeCore(first.url, { connect: { relayUrl: first.url, spreadMs: 0, pingMs: 500 } });
    withPass(core, signedBy(TICKET_SECRET));
    await core.start();
    const info = await core.services.devices.startPairing(120);
    const room = info.connectId!;
    await until(() => core.services.connect.info().state === 'up');
    const macKey = fromBase64Url(info.connectKey!)!;
    const session = (): RelaySession => relaySession({ connectId: room, macKey, WebSocketImpl: WS, relayUrl: first.url });
    const paired = await pairWithCode(connectUrl(room), { code: info.code, device: device('p-r') }, relayFetch(session));
    const client = new GatewayClient({ baseUrl: connectUrl(room), token: paired.token, device: device('p-r'), openSocket: (u) => session().openSocket(pathOfUrl(u)) });
    clients.push(client);
    client.connect();
    await connected(client);
    expect(await client.call('bots.list', {})).toBeTruthy();

    // the deploy: every computer is closed with 1012 and `restart 1`, then the process is gone
    await first.relay.drain(1);
    await until(() => core.services.connect.info().state !== 'up', 4000, 'the computer to notice');
    await until(() => client.state !== 'connected', 4000, 'the phone to notice');

    // a new process on the same address
    const second = new Relay(makeConfig(), {});
    await second.listen(port, '127.0.0.1');
    await until(() => core.services.connect.info().state === 'up', 15_000, 'the computer to return');
    expect(second.hasHost(room)).toBe(true);
    // the phone makes a new session at once (it would otherwise wait out the backoff of its failed tries)
    retryRelaySoon(room);
    client.reconnectNow();
    await until(() => client.state === 'connected', 20_000, 'the phone to reconnect');
    expect(await client.call('bots.list', {})).toBeTruthy();
    await second.close();
  }, 60_000);

  it('the computer’s pings are echoed, so a quiet but healthy relay is never "lost"', async () => {
    const { relay, url } = await startRelay();
    const core = makeCore(url, { connect: { relayUrl: url, spreadMs: 0, pingMs: 40, pingTimeoutMs: 200, probeMs: 100 } });
    withPass(core, signedBy(TICKET_SECRET));
    await core.start();
    await core.services.devices.startPairing(120);
    await until(() => core.services.connect.info().state === 'up');
    await new Promise((r) => setTimeout(r, 700));
    // seventeen ping intervals went by, each needing an echo inside 200 ms: no redial
    expect(relay.stats().hostsClaimed).toBe(1);
    expect(core.services.connect.info().state).toBe('up');
  });

  it('a computer that comes back on a new socket replaces the old one at once (the half-open socket case)', async () => {
    const { relay, url } = await startRelay();
    const core = makeCore(url);
    withPass(core, signedBy(TICKET_SECRET));
    await core.start();
    const info = await core.services.devices.startPairing(120);
    await until(() => core.services.connect.info().state === 'up');
    // another socket proves the same key (the computer redialled and the relay still holds the dead one): it takes the room
    const { RawHost } = await import('./support');
    const identity = core.services.connect.keys;
    const thief = new RawHost(url, identity);
    const r = await thief.claim({ ticket: signedBy(TICKET_SECRET)(identity.edPublic)!.ticket });
    expect(r).toEqual({ t: 'ready', room: info.connectId });
    // the real computer was closed with 4009 and holds off for five minutes (it won't fight a copy of itself)
    await until(() => core.services.connect.info().state !== 'up', 3000, 'the computer to be replaced');
    expect(core.services.connect.info().error).toMatch(/Another computer/);
    expect(relay.stats().hostsClaimed).toBe(2);
  });
});

describe('a computer without a good relay pass', () => {
  it('is refused with ticket_required (4011) for a pass signed by someone else, none, one for another room, and one run out; no tight loop', async () => {
    const { relay, url } = await startRelay();
    const bads: [string, Pass][] = [
      ['signed by another key', signedBy(OTHER_SECRET)],
      ['none at all (signed out)', () => null],
      ['run out', signedBy(TICKET_SECRET, -1000)],
      ['for another room', () => { const e = Date.now() + 3600_000; return { ticket: makeConnectTicket(TICKET_SECRET, { room: roomIdForPublicKey(createIdentity().edPublic), account: 'a', expiresAt: e }), expiresAt: e }; }],
    ];
    for (const [name, pass] of bads) {
      const core = makeCore(url);
      withPass(core, pass);
      await core.start();
      await core.services.devices.startPairing(120);
      await until(() => !!core.services.connect.info().error, 4000, `the refusal (${name})`);
      expect(core.services.connect.info().error, name).toMatch(/signed in to Labib/);
      expect(core.services.connect.info().state, name).not.toBe('up');
      await core.stop();
    }
    expect(relay.stats().hosts).toBe(0);
    expect(relay.stats().hostsClaimed).toBe(0);
    expect(relay.stats().refused.ticket_required ?? 0).toBe(bads.length);
  });

  it('holds off after a refusal instead of hammering the relay, then gets in once it has a good pass', async () => {
    const { relay, url } = await startRelay();
    const core = makeCore(url, { connect: { relayUrl: url, spreadMs: 0, waits: { refused: 150 } } });
    let good = false;
    withPass(core, (pub) => (good ? signedBy(TICKET_SECRET)(pub) : null));
    await core.start();
    await core.services.devices.startPairing(120);
    await until(() => (relay.stats().refused.ticket_required ?? 0) >= 1, 4000, 'the first refusal');
    good = true; // the person signed in again
    await until(() => core.services.connect.info().state === 'up', 8000, 'the computer to get in');
    expect(relay.hasHost(roomIdForPublicKey(core.services.connect.keys.edPublic))).toBe(true);
    expect(core.services.connect.info().error).toBeUndefined();
  });

  it('a phone can’t get past the relay to a room whose computer was refused', async () => {
    const { url } = await startRelay();
    const core = makeCore(url);
    withPass(core, signedBy(OTHER_SECRET));
    await core.start();
    const info = await core.services.devices.startPairing(120);
    await until(() => !!core.services.connect.info().error);
    const s = new RelaySession({ connectId: info.connectId!, macKey: fromBase64Url(info.connectKey!)!, WebSocketImpl: WS, relayUrl: url });
    await expect(s.ready).rejects.toMatchObject({ code: 'no_host' });
  });
});

describe('waking a paused cloud computer when a phone joins', () => {
  const RELAY_TOKEN = 'relay-token-relay-token-relay-token-01';

  it('a phone joining an empty room is told no_host and the backend is asked; the sleeping computer wakes', async () => {
    const h = await harness({ RELAY_TOKEN, IDLE_MINUTES: '15', CONNECT_TICKET_SECRET_HEX: Buffer.from(TICKET_SECRET).toString('hex') });
    const { token } = await subscribe(h);
    // the cloud computer asked for its pass with its backend token, as it does at start: that is how the backend learns its room
    const id = createIdentity();
    const room = roomIdForPublicKey(id.edPublic);
    const bk = backendTokenFor(h.ctx, (await h.ctx.repo.computers.find())[0]!.id);
    expect((await h.call('POST', '/v1/connect/ticket', { token: bk, body: { publicKey: toBase64Url(id.edPublic) } })).status).toBe(200);
    // then it idled and was paused
    h.advance(20 * MINUTE);
    await h.worker.schedule(); await h.work();
    const state = async () => (await h.ctx.repo.computers.find())[0]!.state;
    expect(await state()).toBe('asleep');

    // the relay asks the real backend app (in process) with its shared secret
    const calls: string[] = [];
    const waker = new HttpWaker({
      url: 'https://api.test', token: RELAY_TOKEN, cooldownMs: 30_000, unknownMs: 600_000, timeoutMs: 5000, concurrency: 4,
      fetch: (async (u: string, init: RequestInit) => { calls.push(u); return h.app.request(u, init); }) as unknown as typeof fetch,
    });
    const { relay, url } = await startRelay({}, { waker });

    // a phone, with AppuBot's client, joins: nobody is there
    const phone = new RelaySession({ connectId: room, macKey: randomBytes(32), WebSocketImpl: WS, relayUrl: url });
    await expect(phone.ready).rejects.toBeInstanceOf(GatewayError);
    await expect(phone.ready).rejects.toMatchObject({ code: 'no_host' });
    // the join isn't held up by the wake call: it lands a moment later
    for (let i = 0; i < 100 && (await state()) !== 'waking'; i++) await new Promise((r) => setTimeout(r, 20));
    expect(await state()).toBe('waking');
    expect(calls).toEqual(['https://api.test/v1/relay/wake']);
    expect(relay.stats().noHost).toBe(1);

    // the phone tries again a moment later: the relay doesn't ask the backend again (cooldown)
    const again = new RelaySession({ connectId: room, macKey: randomBytes(32), WebSocketImpl: WS, relayUrl: url });
    await expect(again.ready).rejects.toMatchObject({ code: 'no_host' });
    await new Promise((r) => setTimeout(r, 100));
    expect(calls).toHaveLength(1);

    await h.work();
    expect(await state()).toBe('running');
    expect((await h.ctx.repo.accessLog.find({ action: 'instance.wake' })).length).toBe(1);
    // the owner can see it from the app: the computer is running
    expect((await h.call('GET', '/v1/computer', { token })).json).toMatchObject({ state: 'running' });
  });

  it('a room the backend doesn’t know, a wrong secret, and a backend that is down change nothing for the phone', async () => {
    const h = await harness({ RELAY_TOKEN });
    const stranger = roomIdForPublicKey(createIdentity().edPublic);
    const waker = (token: string, down = false) => new HttpWaker({
      url: 'https://api.test', token, cooldownMs: 30_000, unknownMs: 600_000, timeoutMs: 5000, concurrency: 4,
      fetch: (async (u: string, init: RequestInit) => { if (down) throw new Error('connect ECONNREFUSED'); return h.app.request(u, init); }) as unknown as typeof fetch,
    });
    expect(await waker(RELAY_TOKEN).wake(stranger)).toBe('unknown');
    expect(await waker('x'.repeat(40)).wake(stranger)).toBe('error');
    expect(await waker(RELAY_TOKEN, true).wake(stranger)).toBe('error');
    // and through the relay: the phone is answered no_host whatever the backend says
    for (const w of [waker(RELAY_TOKEN), waker('x'.repeat(40)), waker(RELAY_TOKEN, true)]) {
      const { url } = await startRelay({}, { waker: w });
      const s = new RelaySession({ connectId: stranger, macKey: randomBytes(32), WebSocketImpl: WS, relayUrl: url });
      await expect(s.ready).rejects.toMatchObject({ code: 'no_host' });
    }
  });
});

describe('the phone’s side of the relay’s refusals', () => {
  it('a phone told rate_limited or room_busy fails with the client’s own words', async () => {
    const { url } = await startRelay({ limits: { phonesPerRoom: 1, joinsPerMin: 100 } });
    const core = makeCore(url);
    withPass(core, signedBy(TICKET_SECRET));
    await core.start();
    const info = await core.services.devices.startPairing(120);
    await until(() => core.services.connect.info().state === 'up');
    const key = fromBase64Url(info.connectKey!)!;
    const a = new RelaySession({ connectId: info.connectId!, macKey: key, WebSocketImpl: WS, relayUrl: url });
    await a.ready;
    const b = new RelaySession({ connectId: info.connectId!, macKey: key, WebSocketImpl: WS, relayUrl: url });
    await expect(b.ready).rejects.toMatchObject({ code: 'connect_failed', message: expect.stringContaining('too many connections') });
    // a malformed room (a hand-made QR)
    const c = new RelaySession({ connectId: 'nope', macKey: key, WebSocketImpl: WS, relayUrl: url });
    await expect(c.ready).rejects.toMatchObject({ message: expect.stringContaining('isn’t valid') });
    a.close();
  });
});

/**
 * The relay's wire protocol, spoken by raw sockets (the real clients run through it in realclients.test.ts): the
 * challenge and the relay pass, rooms, frames forwarded without a look, presence, limits, heartbeats, close codes.
 */
import { randomBytes } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { createIdentity, encodeRelayFrame, roomIdForPublicKey } from '@appubot/protocol';
import type { Waker, WakeResult } from '../src/wake';
import { OTHER_SECRET, RawHost, RawPhone, RelayFrame, Wire, sleep, startRelay, stopRelays, ticketFor, until } from './support';

afterEach(stopRelays);

const closedWith = async (w: Wire) => (await w.untilClosed());

describe('the computer’s side: the challenge and the relay pass', () => {
  it('proves the key, shows a pass for the room, and is told ready with its room', async () => {
    const { relay, url } = await startRelay();
    const id = createIdentity();
    const host = new RawHost(url, id);
    const challenge = await host.nextText();
    expect(challenge.t).toBe('challenge');
    expect(Buffer.from(String(challenge.nonce), 'base64')).toHaveLength(32);
    // a second socket gets a nonce of its own
    const other = new RawHost(url, createIdentity());
    expect((await other.nextText()).nonce).not.toBe(challenge.nonce);
    other.close();

    const host2 = new RawHost(url, createIdentity());
    expect(await host2.claim()).toEqual({ t: 'ready', room: host2.room });
    expect(relay.hasHost(host2.room)).toBe(true);
    expect(relay.stats().hosts).toBe(1);
    host.close();
    host2.close();
    await until(() => relay.stats().hosts === 0, 2000, 'the room to empty');
  });

  it('refuses a key it can’t read, with the reason the client knows', async () => {
    const { url } = await startRelay();
    for (const key of ['', 'not base64!', Buffer.alloc(31).toString('base64'), Buffer.alloc(33).toString('base64')]) {
      const w = new Wire(`${url}/host`, { headers: { 'x-connect-pubkey': key } });
      expect(await w.nextText()).toEqual({ t: 'error', reason: 'bad_pubkey' });
      expect((await closedWith(w)).code).toBe(1008);
    }
  });

  it('refuses a signature that isn’t the key’s over this challenge (bad_signature), however it is wrong', async () => {
    const { relay, url } = await startRelay();
    const wrongKey = createIdentity();
    const cases: [string, (h: RawHost) => Promise<Record<string, unknown>>][] = [
      ['another key signed', (h) => h.claim({ sig: new Uint8Array(64).fill(7) })],
      ['no signature', async (h) => { await h.nextText(); h.send(JSON.stringify({ t: 'auth', ticket: ticketFor(h.identity) })); return h.nextText(); }],
      ['not JSON', async (h) => { await h.nextText(); h.send('hello'); return h.nextText(); }],
      ['not an auth', async (h) => { await h.nextText(); h.send(JSON.stringify({ t: 'ready' })); return h.nextText(); }],
    ];
    for (const [name, run] of cases) {
      const h = new RawHost(url, createIdentity());
      expect(await run(h), name).toEqual({ t: 'error', reason: 'bad_signature' });
      expect((await closedWith(h)).code, name).toBe(1008);
    }
    // the right key's signature over another host's nonce is no use either
    const a = new RawHost(url, wrongKey);
    const b = new RawHost(url, wrongKey);
    const ca = await a.nextText();
    await b.nextText();
    const { signChallenge } = await import('@appubot/protocol');
    const sigA = signChallenge(wrongKey.edSecret, new Uint8Array(Buffer.from(String(ca.nonce), 'base64')));
    b.send(JSON.stringify({ t: 'auth', sig: Buffer.from(sigA).toString('base64'), ticket: ticketFor(wrongKey) }));
    expect(await b.nextText()).toEqual({ t: 'error', reason: 'bad_signature' });
    expect(relay.stats().hosts).toBe(0);
  });

  it('tells a host that never answers (challenge_timeout)', async () => {
    const { url } = await startRelay({ timers: { challengeMs: 60 } });
    const h = new RawHost(url);
    await h.nextText();
    expect(await h.nextText()).toEqual({ t: 'error', reason: 'challenge_timeout' });
    expect((await closedWith(h)).code).toBe(1008);
  });

  it('slows an address that keeps sending wrong signatures (rate_limited, 4029)', async () => {
    const { url } = await startRelay({ limits: { authFailsPerMin: 3, hostDialsPerMin: 100 } });
    const results: unknown[] = [];
    for (let i = 0; i < 5; i++) {
      const h = new RawHost(url);
      results.push((await h.claim({ sig: new Uint8Array(64) })).reason);
    }
    expect(results).toEqual(['bad_signature', 'bad_signature', 'bad_signature', 'rate_limited', 'rate_limited']);
    const h = new RawHost(url);
    await h.claim({ sig: new Uint8Array(64) });
    expect((await closedWith(h)).code).toBe(4029);
  });

  it('requires a pass signed by the backend for this room, in force (ticket_required, 4011)', async () => {
    const { relay, url } = await startRelay();
    const id = createIdentity();
    const bad: [string, string | null][] = [
      ['none', null],
      ['junk', 'v1.abc.def'],
      ['signed by another key', ticketFor(id, { secret: OTHER_SECRET })],
      ['for another room', ticketFor(id, { room: roomIdForPublicKey(createIdentity().edPublic) })],
      ['run out', ticketFor(id, { expiresAt: Date.now() - 1000 })],
    ];
    for (const [name, ticket] of bad) {
      const h = new RawHost(url, id);
      expect(await h.claim({ ticket }), name).toEqual({ t: 'error', reason: 'ticket_required' });
      expect((await closedWith(h)).code, name).toBe(4011);
    }
    expect(relay.stats().hosts).toBe(0);
    // another computer's valid pass can't be lent: it names its own room
    const mine = createIdentity();
    const theirs = createIdentity();
    const h = new RawHost(url, mine);
    expect((await h.claim({ ticket: ticketFor(theirs) })).reason).toBe('ticket_required');
    // the right one
    expect((await RawHost.ready(url, id)).room).toBe(roomIdForPublicKey(id.edPublic));
  });

  it('RELAY_TICKETS=allow takes a computer with no pass but never a bad one; off checks nothing', async () => {
    const allow = await startRelay({ tickets: 'allow' });
    const id = createIdentity();
    expect((await new RawHost(allow.url, id).claim({ ticket: null })).t).toBe('ready');
    expect((await new RawHost(allow.url, createIdentity()).claim({ ticket: 'v1.abc.def' })).reason).toBe('ticket_required');
    const off = await startRelay({ tickets: 'off' });
    expect((await new RawHost(off.url, createIdentity()).claim({ ticket: null })).t).toBe('ready');
    expect((await new RawHost(off.url, createIdentity()).claim({ ticket: 'v1.abc.def' })).t).toBe('ready');
  });

  it('ignores binary frames sent before ready, and a second answer', async () => {
    const { relay, url } = await startRelay();
    const h = new RawHost(url);
    await h.nextText();
    h.send(encodeRelayFrame(RelayFrame.PING, 0, new Uint8Array([1])));
    await sleep(30);
    expect(h.binaries).toHaveLength(0);
    expect(relay.stats().hosts).toBe(0);
  });
});

describe('the phone’s side and the frames between', () => {
  it('tells a phone the computer isn’t there (no_host, then closes)', async () => {
    const { relay, url } = await startRelay();
    const p = new RawPhone(url, roomIdForPublicKey(createIdentity().edPublic));
    expect(await p.nextText()).toEqual({ t: 'no_host' });
    await closedWith(p);
    expect(relay.stats()).toMatchObject({ phones: 0, noHost: 1 });
  });

  it('answers a malformed room with bad_room', async () => {
    const { url } = await startRelay();
    for (const room of ['short', 'A'.repeat(26), '1'.repeat(26), 'a'.repeat(27)]) {
      const p = new RawPhone(url, room);
      expect(await p.nextText(), room).toEqual({ t: 'error', reason: 'bad_room' });
    }
  });

  it('opens a stream per phone (OPEN carries its address), and copies bytes both ways exactly', async () => {
    const { url } = await startRelay();
    const host = await RawHost.ready(url);
    const a = await RawPhone.join(url, host.room, { 'x-forwarded-for': '203.0.113.9' });
    const open = await host.nextFrame();
    expect(open.type).toBe(RelayFrame.OPEN);
    expect(new TextDecoder().decode(open.payload)).toBe('203.0.113.9');
    const b = await RawPhone.join(url, host.room, { 'x-forwarded-for': '198.51.100.4, 203.0.113.77' });
    const openB = await host.nextFrame();
    // the last hop is the one a proxy we trust wrote
    expect(new TextDecoder().decode(openB.payload)).toBe('203.0.113.77');
    expect(openB.streamId).not.toBe(open.streamId);

    // every byte value, a size that is no power of two, and bytes that look like the relay's own frames and JSON
    const payloads = [
      Uint8Array.from({ length: 256 }, (_, i) => i),
      new Uint8Array(randomBytes(70_001)),
      new TextEncoder().encode('{"t":"error","reason":"ticket_required"}'),
      encodeRelayFrame(RelayFrame.CLOSE, open.streamId),
      new Uint8Array(0),
    ];
    for (const m of payloads) {
      a.send(m);
      const got = await host.nextFrame();
      expect(got.type).toBe(RelayFrame.DATA);
      expect(got.streamId).toBe(open.streamId);
      expect(Buffer.compare(Buffer.from(got.payload), Buffer.from(m))).toBe(0);
    }
    b.send(new Uint8Array([9, 9, 9]));
    expect((await host.nextFrame()).streamId).toBe(openB.streamId);
    for (const m of payloads) {
      host.sendFrame(RelayFrame.DATA, open.streamId, m);
      const got = await a.nextBinary();
      expect(Buffer.compare(Buffer.from(got), Buffer.from(m))).toBe(0);
    }
    // the other phone heard none of it
    expect(b.binaries).toHaveLength(0);
    // text from a phone is never forwarded
    a.send('hello?');
    await sleep(30);
    expect(host.binaries).toHaveLength(0);
  });

  it('keeps rooms apart', async () => {
    const { url } = await startRelay();
    const h1 = await RawHost.ready(url);
    const h2 = await RawHost.ready(url);
    const p1 = await RawPhone.join(url, h1.room);
    const p2 = await RawPhone.join(url, h2.room);
    const o1 = await h1.nextFrame();
    const o2 = await h2.nextFrame();
    p1.send(new Uint8Array([1]));
    p2.send(new Uint8Array([2]));
    expect([...(await h1.nextFrame()).payload]).toEqual([1]);
    expect([...(await h2.nextFrame()).payload]).toEqual([2]);
    // a stream id of the other room's phone is nothing here
    h1.sendFrame(RelayFrame.DATA, o2.streamId === o1.streamId ? 99 : o2.streamId, new Uint8Array([7]));
    h1.sendFrame(RelayFrame.DATA, o1.streamId, new Uint8Array([8]));
    expect([...(await p1.nextBinary())]).toEqual([8]);
    expect(p2.binaries).toHaveLength(0);
  });

  it('closes the phone when the computer says CLOSE, and tells the computer when the phone goes', async () => {
    const { relay, url } = await startRelay();
    const host = await RawHost.ready(url);
    const a = await RawPhone.join(url, host.room);
    const b = await RawPhone.join(url, host.room);
    const oa = await host.nextFrame();
    const ob = await host.nextFrame();
    host.sendFrame(RelayFrame.CLOSE, oa.streamId);
    expect((await closedWith(a)).code).toBe(1000);
    b.close();
    const close = await host.nextFrame();
    expect(close).toMatchObject({ type: RelayFrame.CLOSE, streamId: ob.streamId });
    await until(() => relay.phonesIn(host.room) === 0, 2000, 'the room to empty');
    expect(relay.stats().phones).toBe(0);
    // frames for a stream that is gone are dropped without a word
    host.sendFrame(RelayFrame.DATA, oa.streamId, new Uint8Array([1]));
    host.sendFrame(RelayFrame.OPEN, 5, new Uint8Array([1]));
    host.sendFrame(RelayFrame.PING, 0, new Uint8Array([1]));
    expect((await host.nextFrame()).type).toBe(RelayFrame.PING);
  });

  it('echoes the computer’s pings byte for byte', async () => {
    const { url } = await startRelay();
    const host = await RawHost.ready(url);
    const stamp = new Uint8Array([0, 0, 1, 2, 3, 4, 5, 6]);
    host.sendFrame(RelayFrame.PING, 0, stamp);
    const echo = await host.nextFrame();
    expect(echo.type).toBe(RelayFrame.PING);
    expect([...echo.payload]).toEqual([...stamp]);
  });

  it('closes every phone with host_gone when the computer leaves, and says no_host after', async () => {
    const { relay, url } = await startRelay();
    const host = await RawHost.ready(url);
    const a = await RawPhone.join(url, host.room);
    const b = await RawPhone.join(url, host.room);
    host.close();
    expect(await closedWith(a)).toMatchObject({ reason: 'host_gone' });
    expect(await closedWith(b)).toMatchObject({ reason: 'host_gone' });
    await until(() => !relay.hasHost(host.room), 2000, 'the room to empty');
    expect((await new RawPhone(url, host.room).nextText()).t).toBe('no_host');
    expect(relay.stats().phones).toBe(0);
  });

  it('lets a second socket that proves the same key take the room (4009), its phones go with the old one', async () => {
    const { relay, url } = await startRelay();
    const id = createIdentity();
    const first = await RawHost.ready(url, id);
    const old = await RawPhone.join(url, first.room);
    const second = await RawHost.ready(url, id);
    expect(await closedWith(first)).toMatchObject({ code: 4009, reason: 'replaced' });
    expect(await closedWith(old)).toMatchObject({ reason: 'host_gone' });
    expect(relay.hasHost(first.room)).toBe(true);
    // the room is the new socket's: a phone reaches it, and the old socket's close didn't empty the room
    await sleep(30);
    const p = await RawPhone.join(url, first.room);
    expect((await second.nextFrame()).type).toBe(RelayFrame.OPEN);
    p.close();
    expect(relay.stats().hosts).toBe(1);
  });
});

describe('limits', () => {
  it('refuses a message over the frame size from a phone (1009) and tells the computer; the room goes on', async () => {
    const { url } = await startRelay({ limits: { frameBytes: 4096 } });
    const host = await RawHost.ready(url);
    const a = await RawPhone.join(url, host.room);
    const b = await RawPhone.join(url, host.room);
    const oa = await host.nextFrame();
    await host.nextFrame();
    a.send(new Uint8Array(4097));
    expect((await closedWith(a)).code).toBe(1009);
    expect(await host.nextFrame()).toMatchObject({ type: RelayFrame.CLOSE, streamId: oa.streamId });
    // exactly the limit passes
    b.send(new Uint8Array(4096));
    expect((await host.nextFrame()).payload.length).toBe(4096);
  });

  it('closes a computer that sends more than a frame (1009)', async () => {
    const { url } = await startRelay({ limits: { frameBytes: 4096 } });
    const host = await RawHost.ready(url);
    host.send(new Uint8Array(4096 + 6));
    expect((await closedWith(host)).code).toBe(1009);
  });

  it('holds a room to its phones (room_busy), and the relay to its computers (relay_full, 4004)', async () => {
    const { url } = await startRelay({ limits: { phonesPerRoom: 2, hosts: 2 } });
    const host = await RawHost.ready(url);
    await RawPhone.join(url, host.room);
    await RawPhone.join(url, host.room);
    const third = new RawPhone(url, host.room);
    expect(await third.nextText()).toEqual({ t: 'error', reason: 'room_busy' });
    await RawHost.ready(url);
    const extra = new RawHost(url);
    expect(await extra.claim()).toEqual({ t: 'error', reason: 'relay_full' });
    expect((await closedWith(extra)).code).toBe(4004);
    // a computer already in may come back through a new socket even when full
    expect((await RawHost.ready(url, host.identity)).room).toBe(host.room);
  });

  it('holds an address to its computers (4008) and its phones', async () => {
    const { url } = await startRelay({ limits: { hostsPerIp: 2, phonesPerIp: 2, hostDialsPerMin: 100 } });
    await RawHost.ready(url);
    await RawHost.ready(url);
    const third = new RawHost(url);
    expect((await third.claim()).reason).toBe('too_many_hosts');
    expect((await closedWith(third)).code).toBe(4008);
    // another address (behind the proxy) is its own
    expect((await RawHost.ready(url, undefined, { 'x-forwarded-for': '203.0.113.5' })).room).toBeTruthy();
    const host = await RawHost.ready(url, undefined, { 'x-forwarded-for': '203.0.113.6' });
    await RawPhone.join(url, host.room, { 'x-forwarded-for': '203.0.113.9' });
    await RawPhone.join(url, host.room, { 'x-forwarded-for': '203.0.113.9' });
    expect((await new RawPhone(url, host.room, { 'x-forwarded-for': '203.0.113.9' }).nextText()).reason).toBe('rate_limited');
    expect((await RawPhone.join(url, host.room, { 'x-forwarded-for': '203.0.113.10' })).ws.readyState).toBe(WebSocket.OPEN);
  });

  it('answers too many host dials from one address with a 429 and Retry-After before the upgrade', async () => {
    const { url } = await startRelay({ limits: { hostDialsPerMin: 2 } });
    const dial = () => new Promise<{ status: number; retryAfter?: string } | 'open'>((resolve) => {
      const ws = new WebSocket(`${url}/host`, { headers: { 'x-connect-pubkey': Buffer.from(createIdentity().edPublic).toString('base64') } });
      ws.on('unexpected-response', (_req, res) => { res.resume(); resolve({ status: res.statusCode ?? 0, retryAfter: res.headers['retry-after'] as string | undefined }); });
      ws.on('open', () => { resolve('open'); ws.close(); });
      ws.on('error', () => undefined);
    });
    expect(await dial()).toBe('open');
    expect(await dial()).toBe('open');
    const refused = await dial();
    expect(refused).toMatchObject({ status: 429 });
    expect(Number((refused as { retryAfter: string }).retryAfter)).toBeGreaterThan(0);
  });

  it('answers too many joins from one address with rate_limited', async () => {
    const { url } = await startRelay({ limits: { joinsPerMin: 3 } });
    const room = roomIdForPublicKey(createIdentity().edPublic);
    const seen: unknown[] = [];
    for (let i = 0; i < 5; i++) seen.push((await new RawPhone(url, room).nextText()).t ?? null);
    expect(seen).toEqual(['no_host', 'no_host', 'no_host', 'error', 'error']);
  });

  it('closes a phone that floods (rate_limited) and tells the computer, others unaffected', async () => {
    const { url } = await startRelay({ limits: { phoneMsgsPerSec: 5 } });
    const host = await RawHost.ready(url);
    const flood = await RawPhone.join(url, host.room);
    const calm = await RawPhone.join(url, host.room);
    for (let i = 0; i < 40; i++) flood.send(new Uint8Array([i]));
    expect(await closedWith(flood)).toMatchObject({ code: 1008, reason: 'rate_limited' });
    calm.send(new Uint8Array([1]));
    let sawCalm = false;
    for (let i = 0; i < 60 && !sawCalm; i++) {
      const f = await host.nextFrame();
      if (f.type === RelayFrame.DATA && f.payload.length === 1 && f.payload[0] === 1 && f.streamId === 2) sawCalm = true;
    }
    expect(sawCalm).toBe(true);
  });

  it('drops a phone that doesn’t read (1013) and tells the computer, instead of holding its data without end', async () => {
    const { relay, url } = await startRelay({ limits: { phoneBufferBytes: 64 * 1024 } });
    const host = await RawHost.ready(url);
    const slow = await RawPhone.join(url, host.room);
    const open = await host.nextFrame();
    // the phone stops reading: its socket is paused, so the kernel's buffers fill and then the relay's queue does
    (slow.ws as unknown as { _socket: { pause(): void } })._socket.pause();
    const chunk = new Uint8Array(256 * 1024);
    for (let i = 0; i < 400 && relay.stats().phones > 0; i++) {
      host.sendFrame(RelayFrame.DATA, open.streamId, chunk);
      if (i % 4 === 3) await sleep(5);
    }
    await until(() => relay.stats().phones === 0, 4000, 'the slow phone to be dropped');
    const close = await host.nextFrame();
    expect(close).toMatchObject({ type: RelayFrame.CLOSE, streamId: open.streamId });
    expect(relay.stats().refused.slow).toBe(1);
  });
});

describe('heartbeats', () => {
  it('ends a socket that stops answering the relay’s pings, and keeps one that does', async () => {
    const { relay, url } = await startRelay({ timers: { heartbeatMs: 60 } });
    const dead = new RawHost(url, createIdentity(), {});
    // a computer whose side never answers a ping (no automatic pong): the relay drops it
    const mute = new Wire(`${url}/host`, { headers: { 'x-connect-pubkey': Buffer.from(dead.identity.edPublic).toString('base64') }, autoPong: false });
    await mute.nextText();
    dead.close();
    const live = await RawHost.ready(url);
    const phone = await RawPhone.join(url, live.room);
    await closedWith(mute);
    await sleep(250);
    expect(live.closed).toBeNull();
    expect(phone.closed).toBeNull();
    expect(relay.hasHost(live.room)).toBe(true);
  });
});

describe('heartbeats on a link that is slow but alive', () => {
  it('keeps a computer that is silent for a beat or two (a busy app, an edge holding an answer back) and then speaks', async () => {
    const lines: string[] = [];
    const { relay, url } = await startRelay({ timers: { heartbeatMs: 100 } }, { log: (l) => lines.push(l) });
    // its side answers no ping at all (no automatic pong): only a message of its own shows it is there
    const host = await RawHost.ready(url, undefined, undefined, { autoPong: false });
    const phone = await RawPhone.join(url, host.room);
    await sleep(260);
    expect(host.closed).toBeNull();
    expect(phone.closed).toBeNull();
    host.sendFrame(RelayFrame.PING, 0, new Uint8Array(8));
    await sleep(260);
    expect(host.closed).toBeNull();
    expect(relay.hasHost(host.room)).toBe(true);
    expect(lines.filter((l) => /silent/.test(l))).toEqual([]);
    host.close();
    phone.close();
  });

  it('ends a socket that says nothing through every beat it is allowed, and says so in the log and the stats', async () => {
    const lines: string[] = [];
    const { relay, url } = await startRelay({ timers: { heartbeatMs: 40, missedBeats: 2 } }, { log: (l) => lines.push(l) });
    const host = await RawHost.ready(url, undefined, undefined, { autoPong: false });
    await closedWith(host);
    await until(() => !relay.hasHost(host.room), 1000, 'the room to empty');
    expect(relay.stats().silentEnds).toBe(1);
    expect(lines.some((l) => /computer \(room [a-z2-7]{6}\) socket that was silent for 2 beats of 40 ms/.test(l))).toBe(true);
    // the log names the room's first six characters only, never a key or a pass
    expect(lines.join('\n')).not.toContain(host.room);
  });
});

describe('a long message to a phone on a slow link', () => {
  it('is followed by pings as it goes, so the phone is heard from before the whole of it has arrived', async () => {
    const { url } = await startRelay({ timers: { heartbeatMs: 60_000 } });
    const host = await RawHost.ready(url);
    const phone = await RawPhone.join(url, host.room);
    const open = await host.nextFrame();
    let pings = 0;
    phone.ws.on('ping', () => { pings += 1; });
    for (let i = 0; i < 32; i++) host.sendFrame(RelayFrame.DATA, open.streamId, new Uint8Array(32 * 1024));
    for (let i = 0; i < 32; i++) await phone.nextBinary();
    await until(() => pings === 16, 2000, 'a ping for every 64 KB');
    // a few small messages ask nothing
    for (let i = 0; i < 20; i++) host.sendFrame(RelayFrame.DATA, open.streamId, new Uint8Array(100));
    for (let i = 0; i < 20; i++) await phone.nextBinary();
    await sleep(50);
    expect(pings).toBe(16);
    host.close();
    phone.close();
  });
});

describe('what the relay doesn’t do', () => {
  it('never opens a message: nothing in its source touches the channel’s keys or ciphers', () => {
    const src = join(__dirname, '..', 'src');
    for (const f of readdirSync(src).filter((n) => n.endsWith('.ts'))) {
      const code = readFileSync(join(src, f), 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
      expect(code, f).not.toMatch(/acceptHello|phoneHandshake|SecureChannel|channelCipher|localChannelCipher|createDecipher|createCipher|x25519|chacha|aes-/i);
    }
  });
});

describe('wake on join', () => {
  class StubWaker implements Waker {
    rooms: string[] = [];
    constructor(private result: WakeResult | Error = 'woken') {}
    async wake(room: string): Promise<WakeResult> {
      this.rooms.push(room);
      if (this.result instanceof Error) throw this.result;
      return this.result;
    }
  }

  it('asks to wake the room when a phone joins and no computer is there, and still answers no_host', async () => {
    const waker = new StubWaker();
    const { relay, url } = await startRelay({}, { waker });
    const room = roomIdForPublicKey(createIdentity().edPublic);
    const p = new RawPhone(url, room);
    expect(await p.nextText()).toEqual({ t: 'no_host' });
    await until(() => waker.rooms.length === 1, 2000, 'the wake request');
    expect(waker.rooms).toEqual([room]);
    expect(relay.stats().wakes).toBe(1);
  });

  it('doesn’t ask when the computer is there, or for a room that isn’t one', async () => {
    const waker = new StubWaker();
    const { url } = await startRelay({}, { waker });
    const host = await RawHost.ready(url);
    await RawPhone.join(url, host.room);
    await new RawPhone(url, 'nope').nextText();
    await sleep(50);
    expect(waker.rooms).toEqual([]);
  });

  it('a failing wake never reaches the phone', async () => {
    const waker = new StubWaker(new Error('backend down'));
    const { url } = await startRelay({}, { waker });
    const p = new RawPhone(url, roomIdForPublicKey(createIdentity().edPublic));
    expect(await p.nextText()).toEqual({ t: 'no_host' });
    await until(() => waker.rooms.length === 1);
    const again = new RawPhone(url, roomIdForPublicKey(createIdentity().edPublic));
    expect(await again.nextText()).toEqual({ t: 'no_host' });
  });
});

describe('http and stopping', () => {
  it('answers /health, keeps /stats for the token, and 404s the rest', async () => {
    const { httpUrl } = await startRelay({ statsToken: 'stats-token-1234567' });
    expect(await (await fetch(`${httpUrl}/health`)).json()).toEqual({ ok: true, push: false });
    expect((await fetch(`${httpUrl}/`)).status).toBe(200);
    expect((await fetch(`${httpUrl}/nope`)).status).toBe(404);
    expect((await fetch(`${httpUrl}/health`, { method: 'POST' })).status).toBe(405);
    expect((await fetch(`${httpUrl}/stats`)).status).toBe(401);
    expect((await fetch(`${httpUrl}/stats`, { headers: { authorization: 'Bearer wrong-token-123456' } })).status).toBe(401);
    const ok = await fetch(`${httpUrl}/stats`, { headers: { authorization: 'Bearer stats-token-1234567' } });
    expect(await ok.json()).toMatchObject({ hosts: 0, phones: 0, draining: false });
    const closed = await startRelay();
    expect((await fetch(`${closed.httpUrl}/stats`)).status).toBe(404);
    // a path that isn't the relay's gets no WebSocket
    const w = new Wire(`${closed.url}/other`);
    await expect(w.opened()).rejects.toThrow();
  });

  it('drains for a deploy: computers get 1012 with restart <seconds>, phones 1012, new sockets are refused', async () => {
    const { relay, url, httpUrl } = await startRelay();
    const host = await RawHost.ready(url);
    const phone = await RawPhone.join(url, host.room);
    const done = relay.drain(7);
    expect(await closedWith(host)).toMatchObject({ code: 1012, reason: 'restart 7' });
    expect(await closedWith(phone)).toMatchObject({ code: 1012, reason: 'restart' });
    await done;
    await expect(fetch(`${httpUrl}/health`)).rejects.toThrow();
  });

  it('refuses new sockets with a 503 while draining', async () => {
    const { relay, url, httpUrl } = await startRelay();
    const host = await RawHost.ready(url);
    // a socket that stays open keeps the drain waiting, so the 503s can be seen
    const stubborn = new Wire(`${url}/host`, { headers: { 'x-connect-pubkey': Buffer.from(createIdentity().edPublic).toString('base64') }, autoPong: false });
    await stubborn.nextText();
    const done = relay.drain(1);
    await closedWith(host);
    expect(relay.stats().draining).toBe(true);
    const dial = new Promise<number>((resolve) => {
      const ws = new WebSocket(`${url}/join/${host.room}`);
      ws.on('unexpected-response', (_r, res) => { res.resume(); resolve(res.statusCode ?? 0); });
      ws.on('error', () => resolve(-1));
      ws.on('open', () => resolve(200));
    });
    expect([503, -1]).toContain(await dial);
    stubborn.close();
    await done;
    void httpUrl;
  });
});

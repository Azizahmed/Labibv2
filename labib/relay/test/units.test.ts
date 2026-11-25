import { describe, expect, it } from 'vitest';
import { connectTicketPublicKey } from '@appubot/protocol';
import { defaultLimits, loadRelayConfig } from '../src/config';
import { Bucket, Tally, WindowCounter } from '../src/limits';
import { HttpWaker } from '../src/wake';
import { TICKET_PUBLIC, TICKET_SECRET } from './support';

const PUB_HEX = Buffer.from(TICKET_PUBLIC).toString('hex');
const TOKEN = 'relay-token-relay-token-relay-token-01';
const ROOM = 'abcdefghijklmnopqrstuvwxyz';

describe('configuration', () => {
  it('reads the environment, with the defaults of a production relay', () => {
    const c = loadRelayConfig({ CONNECT_TICKET_PUBLIC_KEY_HEX: PUB_HEX, BACKEND_URL: 'https://api.labib.azoz.cloud/', BACKEND_TOKEN: TOKEN });
    expect(c).toMatchObject({ port: 8080, host: '0.0.0.0', tickets: 'require', trustProxy: 1, statsToken: null });
    expect(Buffer.from(c.ticketPublicKey!).toString('hex')).toBe(PUB_HEX);
    expect(c.backend).toMatchObject({ url: 'https://api.labib.azoz.cloud', token: TOKEN, cooldownMs: 30_000 });
    expect(c.limits).toEqual(defaultLimits());
  });

  it('takes every limit and timer from its variable', () => {
    const c = loadRelayConfig({
      CONNECT_TICKET_PUBLIC_KEY_HEX: PUB_HEX, PORT: '9000', TRUST_PROXY: '0', MAX_FRAME_BYTES: '65536', MAX_PHONES_PER_ROOM: '5', HEARTBEAT_MS: '1000',
      WAKE_COOLDOWN_SECONDS: '2', STATS_TOKEN: 'a-long-enough-token',
    });
    expect(c).toMatchObject({ port: 9000, trustProxy: 0, statsToken: 'a-long-enough-token' });
    expect(c.limits).toMatchObject({ frameBytes: 65536, phonesPerRoom: 5 });
    expect(c.timers.heartbeatMs).toBe(1000);
    expect(c.backend).toMatchObject({ url: null, token: null, cooldownMs: 2000 });
  });

  it('refuses a configuration that would let anyone in, and says every problem at once', () => {
    expect(() => loadRelayConfig({})).toThrow(/CONNECT_TICKET_PUBLIC_KEY_HEX is required/);
    expect(() => loadRelayConfig({ CONNECT_TICKET_PUBLIC_KEY_HEX: 'abc' })).toThrow(/64 hex/);
    expect(() => loadRelayConfig({ RELAY_TICKETS: 'maybe', CONNECT_TICKET_PUBLIC_KEY_HEX: PUB_HEX })).toThrow(/require, allow or off/);
    expect(() => loadRelayConfig({ CONNECT_TICKET_PUBLIC_KEY_HEX: PUB_HEX, BACKEND_URL: 'api.labib.azoz.cloud' })).toThrow(/http\(s\)/);
    expect(() => loadRelayConfig({ CONNECT_TICKET_PUBLIC_KEY_HEX: PUB_HEX, BACKEND_URL: 'https://x.test' })).toThrow(/BACKEND_TOKEN is required/);
    expect(() => loadRelayConfig({ CONNECT_TICKET_PUBLIC_KEY_HEX: PUB_HEX, BACKEND_URL: 'https://x.test', BACKEND_TOKEN: 'short' })).toThrow(/32 characters/);
    expect(() => loadRelayConfig({ CONNECT_TICKET_PUBLIC_KEY_HEX: PUB_HEX, MAX_HOSTS: 'many' })).toThrow(/MAX_HOSTS/);
    expect(() => loadRelayConfig({ RELAY_TICKETS: 'x', BACKEND_URL: 'nope' })).toThrow(/require, allow or off[\s\S]*http\(s\)/);
    // development: no pass checked, so no key needed
    expect(loadRelayConfig({ RELAY_TICKETS: 'off' }).ticketPublicKey).toBeNull();
  });

  it('the public key printed for the backend’s secret is the one the relay is given', () => {
    expect(Buffer.from(connectTicketPublicKey(TICKET_SECRET)).toString('hex')).toBe(PUB_HEX);
  });
});

describe('limiters', () => {
  it('a window counter counts per key and starts over after the window', () => {
    let t = 1000;
    const c = new WindowCounter(2, 1000, () => t);
    expect(c.hit('a').ok).toBe(true);
    expect(c.hit('a').ok).toBe(true);
    const third = c.hit('a');
    expect(third).toMatchObject({ ok: false, retryAfter: 1 });
    expect(c.hit('b').ok).toBe(true);
    t += 1000;
    expect(c.hit('a').ok).toBe(true);
  });

  it('a bucket allows a burst, then the rate', () => {
    let t = 0;
    const b = new Bucket(10, 20, () => t);
    for (let i = 0; i < 20; i++) expect(b.take()).toBe(true);
    expect(b.take()).toBe(false);
    t += 100; // one token
    expect(b.take()).toBe(true);
    expect(b.take()).toBe(false);
    t += 10_000;
    for (let i = 0; i < 20; i++) expect(b.take()).toBe(true);
    expect(b.take()).toBe(false);
  });

  it('a tally forgets a key when it reaches zero', () => {
    const t = new Tally();
    t.add('a'); t.add('a'); t.add('b');
    t.remove('a');
    expect(t.get('a')).toBe(1);
    t.remove('a'); t.remove('b'); t.remove('b');
    expect(t.size).toBe(0);
  });
});

describe('the wake call', () => {
  function waker(answer: (url: string, init: RequestInit) => Response | Promise<Response>, over: Partial<ConstructorParameters<typeof HttpWaker>[0]> = {}) {
    const calls: { url: string; init: RequestInit }[] = [];
    let t = 1_000_000;
    const w = new HttpWaker({
      url: 'https://api.test', token: TOKEN, cooldownMs: 30_000, unknownMs: 600_000, timeoutMs: 1000, concurrency: 2,
      fetch: (async (url: string, init: RequestInit) => { calls.push({ url, init }); return answer(url, init); }) as unknown as typeof fetch,
      now: () => t, ...over,
    });
    return { w, calls, advance: (ms: number) => { t += ms; } };
  }
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  it('posts the room with the relay’s secret', async () => {
    const { w, calls } = waker(() => json(200, { ok: true, state: 'waking', woke: true }));
    expect(await w.wake(ROOM)).toBe('woken');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://api.test/v1/relay/wake');
    expect(calls[0]!.init.method).toBe('POST');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ room: ROOM });
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe(`Bearer ${TOKEN}`);
  });

  it('asks about a room once per cooldown, and again after it', async () => {
    const { w, calls, advance } = waker(() => json(200, { ok: true, state: 'running', woke: false }));
    expect(await w.wake(ROOM)).toBe('awake');
    expect(await w.wake(ROOM)).toBe('skipped');
    expect(await w.wake('b'.repeat(26))).toBe('awake');
    advance(30_001);
    expect(await w.wake(ROOM)).toBe('awake');
    expect(calls).toHaveLength(3);
  });

  it('leaves a room the backend doesn’t know alone for much longer, and one that may not run for the cooldown', async () => {
    let status = 404;
    const { w, calls, advance } = waker(() => json(status, { error: { code: 'x' } }));
    expect(await w.wake(ROOM)).toBe('unknown');
    advance(5 * 60_000);
    expect(await w.wake(ROOM)).toBe('skipped');
    advance(5 * 60_000 + 1);
    status = 409;
    expect(await w.wake(ROOM)).toBe('refused');
    advance(29_000);
    expect(await w.wake(ROOM)).toBe('skipped');
    expect(calls).toHaveLength(2);
  });

  it('survives a backend that is down or slow, and tries again soon', async () => {
    let mode: 'down' | 'error' | 'ok' = 'down';
    const logs: string[] = [];
    const { w, calls, advance } = waker(() => {
      if (mode === 'down') throw new Error('connect ECONNREFUSED');
      return mode === 'error' ? json(500, {}) : json(200, { ok: true, woke: true });
    }, { log: (l) => logs.push(l) });
    expect(await w.wake(ROOM)).toBe('error');
    expect(await w.wake(ROOM)).toBe('skipped');
    advance(5001);
    mode = 'error';
    expect(await w.wake(ROOM)).toBe('error');
    advance(5001);
    mode = 'ok';
    expect(await w.wake(ROOM)).toBe('woken');
    expect(calls).toHaveLength(3);
    expect(logs.join('\n')).toMatch(/ECONNREFUSED/);
    // a backend that never answers is given up on
    const slow = new HttpWaker({
      url: 'https://api.test', token: TOKEN, cooldownMs: 30_000, unknownMs: 1, timeoutMs: 30, concurrency: 1,
      fetch: ((_u: string, init: RequestInit) => new Promise((_r, rej) => { init.signal!.addEventListener('abort', () => rej(new Error('aborted'))); })) as unknown as typeof fetch,
    });
    expect(await slow.wake(ROOM)).toBe('error');
  });

  it('keeps only a few calls in flight', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => { release = r; });
    const { w, calls } = waker(async () => { await gate; return json(200, { ok: true, woke: true }); });
    const first = [w.wake('a'.repeat(26)), w.wake('b'.repeat(26))];
    expect(await w.wake('c'.repeat(26))).toBe('skipped');
    release();
    expect(await Promise.all(first)).toEqual(['woken', 'woken']);
    expect(calls).toHaveLength(2);
    // and a room that was dropped for being too busy can be asked about at once
    expect(await w.wake('c'.repeat(26))).toBe('woken');
  });
});

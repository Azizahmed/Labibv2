import { describe, expect, test, vi } from 'vitest';
import { GatewayError, type ProbeOptions, type RelaySession } from '@appubot/client';
import { toBase64Url } from '@appubot/protocol';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cloudAddress, fileRequestUrl, findRoute, keyBytes, type RouteDeps } from './route';

const KEY = toBase64Url(new Uint8Array(32).fill(9));
const ROOM = 'abcdefghijklmnopqrstuvwxyz';
const plain = (async () => new Response('{}')) as unknown as typeof fetch;

function deps(o: { probe?: string | null; relay?: 'ok' | GatewayError } = {}) {
  const probed: { hosts: readonly string[]; port: number; opts: ProbeOptions }[] = [];
  const d: RouteDeps = {
    direct: vi.fn(() => ({ openSocket: vi.fn(() => ({}) as never) }) as unknown as RelaySession),
    cloud: vi.fn(() => ({ openSocket: vi.fn(() => ({}) as never) }) as unknown as RelaySession),
    relay: vi.fn(() => ({ ready: o.relay instanceof GatewayError ? Promise.reject(o.relay) : Promise.resolve(), openSocket: vi.fn(() => ({}) as never) }) as unknown as RelaySession),
    probe: async (hosts, port, opts) => {
      probed.push({ hosts, port, opts });
      return o.probe ? { host: o.probe, baseUrl: `http://${o.probe}:${port}` } : null;
    },
    plainFetch: plain,
  };
  return { d, probed };
}

describe('keyBytes', () => {
  test('32 bytes or nothing', () => {
    expect(keyBytes(KEY)).toHaveLength(32);
    expect(keyBytes(undefined)).toBeNull();
    expect(keyBytes('short')).toBeNull();
    expect(keyBytes(toBase64Url(new Uint8Array(16)))).toBeNull();
  });
});

describe('findRoute', () => {
  test('the same Wi-Fi: the address that answers, through its own encrypted channel (the key pinned)', async () => {
    const { d, probed } = deps({ probe: '192.168.1.5' });
    const r = await findRoute({ hosts: ['192.168.1.5', '100.64.0.9'], port: 7890, connectKey: KEY, connectId: ROOM }, { deps: d, prefer: '192.168.1.5' });
    expect(r.kind).toBe('wifi');
    expect(r.baseUrl).toBe('http://192.168.1.5:7890');
    expect(r.host).toBe('192.168.1.5');
    // every address is probed through the channel, never as plain HTTP across the Wi-Fi
    expect(probed[0]!.opts.fetchFor).toBeTypeOf('function');
    expect(probed[0]!.opts.prefer).toBe('192.168.1.5');
    r.openSocket!('http://192.168.1.5:7890/ws');
    expect(d.direct).toHaveBeenCalledWith('192.168.1.5', 7890, expect.any(Uint8Array));
    expect(d.relay).not.toHaveBeenCalled();
  });

  test('over Tailscale it says so', async () => {
    const { d } = deps({ probe: '100.64.0.9' });
    expect((await findRoute({ hosts: ['100.64.0.9'], port: 7890, connectKey: KEY }, { deps: d })).kind).toBe('tailscale');
  });

  test('no address answers: through the relay, by the room', async () => {
    const { d } = deps({ probe: null });
    const r = await findRoute({ hosts: ['192.168.1.5'], port: 7890, connectKey: KEY, connectId: ROOM }, { deps: d });
    expect(r.kind).toBe('relay');
    expect(r.baseUrl).toBe(`connect://${ROOM}`);
    expect(r.host).toBeUndefined();
    expect(d.relay).toHaveBeenCalledWith(ROOM, expect.any(Uint8Array));
  });

  test('the relay only, when asked (the addresses are stale after a network change)', async () => {
    const { d, probed } = deps({ probe: '192.168.1.5' });
    const r = await findRoute({ hosts: ['192.168.1.5'], port: 7890, connectKey: KEY, connectId: ROOM }, { deps: d, direct: false });
    expect(r.kind).toBe('relay');
    expect(probed).toHaveLength(0);
  });

  test('the relay’s own refusal is what the person is told', async () => {
    const refusal = new GatewayError('no_host', 'Your computer isn’t on Labib Connect right now.');
    const { d } = deps({ probe: null, relay: refusal });
    await expect(findRoute({ hosts: [], port: 7890, connectKey: KEY, connectId: ROOM }, { deps: d })).rejects.toBe(refusal);
  });

  test('nothing answers and there is no room: unreachable', async () => {
    const { d } = deps({ probe: null });
    await expect(findRoute({ hosts: ['192.168.1.5'], port: 7890, connectKey: KEY }, { deps: d })).rejects.toMatchObject({ code: 'unreachable' });
  });

  test('a room without a usable key is never joined (only the pinned key makes the channel safe)', async () => {
    const { d } = deps({ probe: null });
    await expect(findRoute({ hosts: [], port: 7890, connectId: ROOM }, { deps: d })).rejects.toMatchObject({ code: 'unreachable' });
    expect(d.relay).not.toHaveBeenCalled();
  });

  test('without a key: plain requests to the address that answers', async () => {
    const { d, probed } = deps({ probe: '100.64.0.9' });
    const r = await findRoute({ hosts: ['100.64.0.9'], port: 7890 }, { deps: d });
    expect(r.kind).toBe('plain');
    expect(r.fetch).toBe(plain);
    expect(r.openSocket).toBeUndefined();
    expect(probed[0]!.opts.fetchFor).toBeUndefined();
    expect(probed[0]!.opts.fetchImpl).toBe(plain);
  });
});

describe('a Labib cloud computer', () => {
  const CLOUD = { hosts: ['abc123.c.labib.bot'], port: 443, connectKey: KEY };

  test('is told by its public address in the pairing link, and only by Labib’s own hosts', () => {
    expect(cloudAddress(CLOUD)).toBe('https://abc123.c.labib.bot');
    expect(cloudAddress({ hosts: ['192.168.1.5'], port: 7890 })).toBeNull();
    expect(cloudAddress({ hosts: ['example.com'], port: 443 })).toBeNull();
    // a look-alike or a host that is not just a name is no cloud computer
    expect(cloudAddress({ hosts: ['c.labib.bot.evil.com'], port: 443 })).toBeNull();
    expect(cloudAddress({ hosts: ['evil.com/x.c.labib.bot'], port: 443 })).toBeNull();
    expect(cloudAddress({ hosts: ['x@evil.com#.c.labib.bot'], port: 443 })).toBeNull();
    expect(cloudAddress({ hosts: ['abc123.c.labib.bot'], port: 8443 })).toBe('https://abc123.c.labib.bot:8443');
  });

  test('is reached straight over its encrypted channel with the key pinned, never by probing addresses or the relay', async () => {
    const { d, probed } = deps({ probe: '10.0.0.5' });
    const r = await findRoute(CLOUD, { deps: d });
    expect(r.kind).toBe('cloud');
    expect(r.baseUrl).toBe('https://abc123.c.labib.bot');
    expect(r.host).toBe('abc123.c.labib.bot');
    r.openSocket!('https://abc123.c.labib.bot/ws');
    expect(d.cloud).toHaveBeenCalledWith('https://abc123.c.labib.bot', expect.any(Uint8Array));
    expect(probed).toHaveLength(0);
    expect(d.relay).not.toHaveBeenCalled();
    expect(d.direct).not.toHaveBeenCalled();
  });

  test('without its key there is no channel to open: it is not taken for a plain address', async () => {
    const { d } = deps({ probe: null });
    await expect(findRoute({ hosts: ['abc123.c.labib.bot'], port: 443 }, { deps: d })).rejects.toMatchObject({ code: 'unreachable' });
    expect(d.cloud).not.toHaveBeenCalled();
  });
});

describe('reading a file the computer holds', () => {
  test('the URL is the gateway’s own path on the route, with no token in it', () => {
    expect(fileRequestUrl('http://192.168.1.20:7890', { url: '/files/f1' })).toBe('http://192.168.1.20:7890/files/f1');
    expect(fileRequestUrl(`connect://${ROOM}`, '/pages/p?v=1')).toBe(`connect://${ROOM}/pages/p?v=1`);
    expect(fileRequestUrl('http://10.0.0.5:7890/', '/files/a')).not.toContain('token');
  });

  test('anything that is not the gateway’s own path is refused', () => {
    for (const bad of ['https://evil.com/x', '//evil.com/x', '/\\evil.com', '/..//evil.com', 'files/a']) {
      expect(() => fileRequestUrl('http://10.0.0.5:7890', bad)).toThrow(GatewayError);
    }
  });

  test('the phone never puts its token into a URL', () => {
    const ROOT = join(__dirname, '..');
    for (const f of ['platform/link.ts', 'platform/app.ts', 'platform/files.ts']) {
      const text = readFileSync(join(ROOT, f), 'utf8');
      expect(text, f).not.toMatch(/\.fileUrl\(|[?&]token=/);
    }
  });
});

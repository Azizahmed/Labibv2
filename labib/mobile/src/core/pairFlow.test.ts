/**
 * The pairing flow as the phone runs it (platform/app.ts `pairWith`), minus the phone: the route's own fetch carries
 * `pairWithCode`, and what comes back is kept as a `Computer` with no token in it.
 */
import { describe, expect, test } from 'vitest';
import { GatewayError, pairWithCode } from '@appubot/client';
import type { DeviceIdentity } from '@appubot/protocol';
import { EMPTY_COMPUTERS, addComputer, canAdd, computerFrom } from './computers';
import { buildPairUrl, toBase64Url } from '@appubot/protocol';
import { pairingDevice, parsePairingText } from './pairing';
import { findRoute, type RouteDeps } from './route';

const device: DeviceIdentity = { id: 'ph_1', name: 'Test phone', platform: 'android', appVersion: '0.1.0' };

function world(reply: { status: number; body: unknown }) {
  const calls: { url: string; body: unknown; method?: string }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)), method: init.method });
    return new Response(JSON.stringify(reply.body), { status: reply.status });
  }) as unknown as typeof fetch;
  const deps: RouteDeps = {
    cloud: () => { throw new Error('not a cloud computer'); },
    direct: () => { throw new Error('no key, no channel'); },
    relay: () => { throw new Error('no key, no relay'); },
    probe: async (hosts, port) => ({ host: hosts[0]!, baseUrl: `http://${hosts[0]}:${port}` }),
    plainFetch: fetchImpl,
  };
  return { calls, deps };
}

describe('pairing', () => {
  test('the code goes to /api/pair through the route, and the answer becomes a saved computer', async () => {
    const w = world({ status: 200, body: { token: 'tok-secret', deviceId: 'dev-1', role: 'full', hostName: 'Aziz’s Mac', serverVersion: '2026.11' } });
    const parsed = parsePairingText('labib://pair?h=100.64.0.9&p=7890&c=123456&n=Mac');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const route = await findRoute(parsed.info, { deps: w.deps });
    const res = await pairWithCode(route.baseUrl, { code: parsed.info.code, device }, route.fetch, 1000);
    expect(w.calls).toEqual([{ url: 'http://100.64.0.9:7890/api/pair', method: 'POST', body: { code: '123456', device } }]);

    const computer = { ...computerFrom(parsed.info, res, 'pc_1', 5), ...(route.host ? { lastHost: route.host } : {}) };
    expect(computer).toMatchObject({ id: 'pc_1', name: 'Aziz’s Mac', deviceId: 'dev-1', lastHost: '100.64.0.9', hosts: ['100.64.0.9'], port: 7890 });
    expect(JSON.stringify(computer)).not.toContain('tok-secret');
    const file = addComputer(EMPTY_COMPUTERS, computer).file;
    expect(file.activeId).toBe('pc_1');
    expect(canAdd(file, computer)).toBe(true);
  });

  test('a wrong or expired code is a `bad_code` the screen can explain', async () => {
    const w = world({ status: 403, body: { error: 'invalid code' } });
    const route = await findRoute({ hosts: ['100.64.0.9'], port: 7890 }, { deps: w.deps });
    await expect(pairWithCode(route.baseUrl, { code: '000000', device }, route.fetch, 1000)).rejects.toMatchObject({ code: 'bad_code' });
    await expect(pairWithCode(route.baseUrl, { code: '000000', device }, route.fetch, 1000)).rejects.toBeInstanceOf(GatewayError);
  });

  test('a full computer (409) or any other refusal is `pair_failed`, with the computer’s own words', async () => {
    const w = world({ status: 409, body: { error: 'Too many devices' } });
    const route = await findRoute({ hosts: ['100.64.0.9'], port: 7890 }, { deps: w.deps });
    await expect(pairWithCode(route.baseUrl, { code: '123456', device }, route.fetch, 1000)).rejects.toMatchObject({ code: 'pair_failed', message: 'Too many devices' });
  });
});

describe('pairing with a cloud computer from the link its desktop shows', () => {
  const KEY = toBase64Url(new Uint8Array(32).fill(7));
  // what the desktop makes (apps/desktop/src/main/core/services/phonePairing.ts): the public address, the key, the code, the id
  const link = `${buildPairUrl({ hosts: ['abc123.c.labib.bot'], port: 443, code: '654321', hostName: 'Aziz’s Labib computer', connectKey: KEY })}&d=ph_laptop01`;

  test('goes to its public address over the encrypted channel, as the id the link names, and is saved without a token', async () => {
    const parsed = parsePairingText(link);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.info).toMatchObject({ hosts: ['abc123.c.labib.bot'], port: 443, code: '654321', connectKey: KEY, deviceId: 'ph_laptop01' });
    const sent: { method: string; path: string; body: unknown }[] = [];
    const reply = { token: 'tok-secret', deviceId: 'dev-9', role: 'owner', hostName: 'Aziz’s Labib computer', serverVersion: '1' };
    const session = { request: async (r: { method: string; path: string }, body: Uint8Array) => { sent.push({ method: r.method, path: r.path, body: JSON.parse(new TextDecoder().decode(body)) }); return { status: 200, headers: {}, body: new TextEncoder().encode(JSON.stringify(reply)) }; }, openSocket: () => ({}) };
    const urls: string[] = [];
    const deps: RouteDeps = {
      cloud: (url) => { urls.push(url); return session as never; },
      direct: () => { throw new Error('a cloud computer has no Wi-Fi address'); },
      relay: () => { throw new Error('a cloud computer is not reached through the relay'); },
      probe: async () => { throw new Error('nothing to probe'); },
      plainFetch: (async () => { throw new Error('nothing crosses in the clear'); }) as unknown as typeof fetch,
    };
    const route = await findRoute(parsed.info, { deps });
    expect(route.kind).toBe('cloud');
    const as = pairingDevice(device, parsed.info, route.kind === 'cloud');
    expect(as).toEqual({ ...device, id: 'ph_laptop01' });
    const res = await pairWithCode(route.baseUrl, { code: parsed.info.code, device: as }, route.fetch, 1000);
    expect(urls).toEqual(['https://abc123.c.labib.bot']);
    expect(sent).toEqual([{ method: 'POST', path: '/api/pair', body: { code: '654321', device: as } }]);
    const computer = computerFrom(parsed.info, res, 'pc_c', 5);
    expect(computer).toMatchObject({ name: 'Aziz’s Labib computer', hosts: ['abc123.c.labib.bot'], port: 443, connectKey: KEY, deviceId: 'dev-9', role: 'owner' });
    expect(JSON.stringify(computer)).not.toContain('tok-secret');
    // paired again with a fresh link, it takes the same place (the same key), not a second one
    expect(canAdd(addComputer(EMPTY_COMPUTERS, computer).file, computer)).toBe(true);
  });

  test('the id a link names is used for a cloud computer only, and only when it is a safe one', () => {
    const parsed = parsePairingText(link);
    if (!parsed.ok) throw new Error('parse');
    expect(pairingDevice(device, parsed.info, false)).toBe(device);
    const odd = parsePairingText(`${buildPairUrl({ hosts: ['abc123.c.labib.bot'], port: 443, code: '654321', hostName: 'X', connectKey: KEY })}&d=a%20b%2F..`);
    expect(odd.ok && odd.info.deviceId).toBeUndefined();
    const short = parsePairingText(`${buildPairUrl({ hosts: ['abc123.c.labib.bot'], port: 443, code: '654321', hostName: 'X', connectKey: KEY })}&d=abc`);
    expect(short.ok && short.info.deviceId).toBeUndefined();
  });
});

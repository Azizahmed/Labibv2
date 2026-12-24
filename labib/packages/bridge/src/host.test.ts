import { afterEach, describe, expect, it } from 'vitest';
import { confirmationCode, newSealKeys, newVerifier, openPairing, type PendingRequest, type SignInRequest } from './index';
import { createLabibBridge, type BridgeCore, type LabibBridge } from './host';

const until = async (f: () => boolean, ms = 10_000) => { const end = Date.now() + ms; while (!f()) { if (Date.now() > end) throw new Error('waited too long'); await new Promise((r) => setTimeout(r, 5)); } };
const stops: LabibBridge[] = [];
afterEach(() => { for (const b of stops.splice(0)) b.stop(); });

/** the backend's two calls, with its held list */
function setup(o: { computer?: boolean; away?: boolean; signedIn?: boolean } = {}) {
  let items: PendingRequest[] = [];
  let rev = 1;
  let wake: (() => void)[] = [];
  const answers: { id: string; approve: boolean; sealed?: string }[] = [];
  const changed: SignInRequest[][] = [];
  const notices: string[] = [];
  const paths: string[] = [];
  let pairings = 0;
  let access = o.signedIn !== false;
  const set = (x: PendingRequest[]) => { items = x; rev++; for (const w of wake.splice(0)) w(); };
  const fetchFn = (async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    paths.push(path);
    const body = JSON.parse(String(init.body)) as { rev?: string; id: string; approve: boolean; sealed?: string };
    if (path.endsWith('/list')) {
      if (body.rev === String(rev)) await new Promise<void>((resolve, reject) => { wake.push(resolve); init.signal?.addEventListener('abort', () => reject(new Error('aborted'))); });
      return Response.json({ items, rev: String(rev) });
    }
    if (!items.some((r) => r.id === body.id)) return Response.json({ error: { code: 'not_found', message: 'gone' } }, { status: 404 });
    answers.push(body);
    set(items.filter((r) => r.id !== body.id));
    return Response.json({ ok: true });
  }) as unknown as typeof fetch;
  const core: BridgeCore = {
    deps: { hostName: 'PC' }, log: { info: () => undefined, warn: () => undefined },
    bus: { emit: (e: string, p: unknown) => { if (e === 'signin.changed') changed.push((p as { items: SignInRequest[] }).items); }, on: () => () => undefined } as BridgeCore['bus'],
    s: {
      cloudAccount: { bridgeAccess: () => (access ? { baseUrl: 'https://b.example', token: 'tok', computer: o.computer === true, fetch: fetchFn } : null) },
      devices: { startPairing: async () => { pairings++; return { code: '654321', expiresAt: Date.now() + 60_000, hosts: [{ host: '192.168.1.9', port: 7000 }], connectKey: 'K'.repeat(43), connectId: 'room', hostName: 'PC' }; }, cancelPairing: () => undefined },
      ...(o.away ? { home: { away: true } } : {}),
      push: { notice: (n) => { notices.push(n.text); } },
    },
  };
  const bridge = createLabibBridge(core, { idleMs: 5, retryMs: 5 });
  stops.push(bridge);
  bridge.start();
  return { bridge, set, answers, changed, notices, paths, pairings: () => pairings, signOut: () => { access = false; } };
}
function request(over: Partial<PendingRequest> = {}) {
  const keys = newSealKeys();
  const { challenge } = newVerifier();
  const r: PendingRequest = { id: 'req_12345678', kind: 'sign-in', challenge, publicKey: keys.public, device: { name: 'Chrome on Windows', platform: 'web' }, createdAt: Date.now(), expiresAt: Date.now() + 60_000, ...over };
  return { r, keys };
}

describe('sign-in requests on the person’s computer', () => {
  it('are told with the code the browser shows, once by push, and approving seals a pairing for that browser alone', async () => {
    const x = setup();
    const { r, keys } = request();
    x.set([r]);
    await until(() => x.bridge.signin.list().length === 1);
    expect(x.bridge.signin.list()[0]).toMatchObject({ id: r.id, code: confirmationCode(r) });
    expect(JSON.stringify(x.bridge.signin.list())).not.toContain(r.challenge);
    await x.bridge.signin.answer(r.id, true);
    expect(x.answers).toHaveLength(1);
    const p = openPairing(keys, r.challenge, x.answers[0]!.sealed!);
    expect(p).toMatchObject({ code: '654321', port: 7000, hosts: ['127.0.0.1', '192.168.1.9'], connectId: 'room' });
    expect(openPairing(newSealKeys(), r.challenge, x.answers[0]!.sealed!)).toBeNull();
    expect(x.bridge.signin.list()).toEqual([]);
    expect(x.notices).toHaveLength(1);
  });
  it('refusing pairs nothing, and an answer to one that ended says so', async () => {
    const x = setup();
    const { r } = request();
    x.set([r]);
    await until(() => x.bridge.signin.list().length === 1);
    await x.bridge.signin.answer(r.id, false);
    expect(x.answers).toEqual([{ id: r.id, approve: false }]);
    expect(x.pairings()).toBe(0);
    await expect(x.bridge.signin.answer(r.id, true)).rejects.toMatchObject({ code: 'not_found' });
  });
  it('a computer whose Labib works in the cloud signs the browser in without pairing it, and pairs no browser that asks for one', async () => {
    const x = setup({ away: true });
    const a = request().r, b = request({ id: 'req_87654321', kind: 'connect' }).r;
    x.set([a, b]);
    await until(() => x.bridge.signin.list().length === 2);
    await x.bridge.signin.answer(a.id, true);
    expect(x.answers[0]!.sealed).toBeUndefined();
    await expect(x.bridge.signin.answer(b.id, true)).rejects.toMatchObject({ code: 'unavailable' });
  });
  it('a cloud computer asks with its own token’s path, and leaves out browsers asking for a computer', async () => {
    const x = setup({ computer: true });
    x.set([request().r, request({ id: 'req_87654321', kind: 'connect' }).r]);
    await until(() => x.bridge.signin.list().length === 1);
    expect(x.paths[0]).toBe('/v1/computer/app-requests/list');
    await x.bridge.signin.answer(x.bridge.signin.list()[0]!.id, true);
    expect(x.answers[0]!.sealed).toBeUndefined();
  });
  it('asks nobody while signed out', async () => {
    const x = setup({ signedIn: false });
    await new Promise((r) => setTimeout(r, 40));
    expect(x.paths).toEqual([]);
  });
});

describe('who hears what', () => {
  it('a sign-in: the person’s window and phone; a tab’s request: its own browser, while it waits', () => {
    const x = setup({ signedIn: false });
    const hears = (c: { role: string; member?: string; platform?: string }, e = 'signin.changed', p: unknown = {}) => x.bridge.hears({ deviceId: 'd1', ...c }, e, p);
    expect([hears({ role: 'owner' }), hears({ role: 'full' }), hears({ role: 'limited' }), hears({ role: 'full', member: 'm' }), hears({ role: 'full', platform: 'web' })]).toEqual([true, true, false, false, false]);
    expect(hears({ role: 'full' }, 'tabs.request', { deviceId: 'd1', id: 'over' })).toBe(false);
    expect(hears({ role: 'full' }, 'tabs.cancel', { deviceId: 'd2', id: 'x' })).toBe(false);
    expect(hears({ role: 'full' }, 'thread.updated', {})).toBeUndefined();
  });
});

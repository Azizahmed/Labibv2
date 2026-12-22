/**
 * LABIB: a phone connecting itself to the person's cloud computer through this computer: who may ask, what a phone
 * hears of the account, and that a phone removed here is removed at the cloud computer too.
 */
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Methods, type MethodName } from '@appubot/protocol';
import { createCore, type Core } from '../app';
import type { CoreDeps } from '../context';
import { checkRole, type CallCtx } from '../handlers';
import { FakeRuntime } from '../testing/fakeRuntime';
import { TestPhone } from '../testing/channelPhone';
import { silentLogger } from '../util';
import { CloudFakeBackend, type FakeCloudState } from './cloudFake';
import { CloudPhones, PHONE_REMOVE_RETRY_MS } from './cloudPhones';

const roots: string[] = [];
const root = () => { const r = mkdtempSync(join(tmpdir(), 'labib-cloud-phones-')); roots.push(r); return r; };
afterAll(() => { for (const r of roots) rmSync(r, { recursive: true, force: true }); });

describe('phones removed here are removed at the cloud', () => {
  const kept = () => {
    const file = join(root(), 'cloud-phones.json');
    const state = { paired: ['phone-a', 'phone-b'], account: 'you@example.com' as string | null, down: false, removed: [] as string[], forgot: [] as string[] };
    const make = () => new CloudPhones({
      file, paired: () => state.paired, account: () => state.account, warn: () => undefined,
      forget: (here) => { state.forgot.push(here); state.paired = state.paired.filter((x) => x !== here); },
      remove: async (id) => { if (state.down) throw new Error('offline'); state.removed.push(id); },
    });
    return { state, make };
  };

  it('keeps a removal on disk while the cloud can’t be reached, through a restart, until it is taken', async () => {
    const { state, make } = kept();
    const first = make();
    first.keep('phone-a', 'ph_aaaaaaaa');
    first.keep('phone-b', 'ph_bbbbbbbb');
    state.paired = ['phone-b'];
    state.down = true;
    await first.sync();
    first.stop();
    expect(state.removed).toEqual([]);
    state.down = false;
    const next = make();
    await next.sync();
    expect(state.removed).toEqual(['ph_aaaaaaaa']);
    // taken once; the phone still here keeps its place
    await next.sync();
    expect(state.removed).toEqual(['ph_aaaaaaaa']);
    expect(next.idFor('phone-b')).toBe('ph_bbbbbbbb');
  });

  it('one the person removed there goes here too, once, and isn’t asked to be removed there again', async () => {
    const { state, make } = kept();
    const phones = make();
    phones.keep('phone-a', 'ph_aaaaaaaa');
    phones.keep('phone-b', 'ph_bbbbbbbb');
    state.account = 'other@example.com';
    phones.removedThere(['ph_aaaaaaaa']);
    expect(state.forgot).toEqual([]); // another account's cloud says nothing of this one's
    state.account = 'you@example.com';
    phones.removedThere(['ph_aaaaaaaa', 'ph_unknown0']);
    phones.removedThere(['ph_aaaaaaaa']);
    await phones.sync();
    expect(state).toMatchObject({ forgot: ['phone-a'], removed: [], paired: ['phone-b'] });
    expect(phones.idFor('phone-a')).toBeUndefined();
    expect(phones.idFor('phone-b')).toBe('ph_bbbbbbbb');
  });

  it('asks again by itself while the cloud is unreachable', async () => {
    vi.useFakeTimers();
    try {
      const { state, make } = kept();
      const phones = make();
      phones.keep('phone-a', 'ph_aaaaaaaa');
      state.paired = [];
      state.down = true;
      await phones.sync();
      state.down = false;
      await vi.advanceTimersByTimeAsync(PHONE_REMOVE_RETRY_MS);
      expect(state.removed).toEqual(['ph_aaaaaaaa']);
      phones.stop();
    } finally { vi.useRealTimers(); }
  });

  it('a removal stands when the same phone pairs again before the cloud heard, and waits for its own account', async () => {
    const { state, make } = kept();
    const phones = make();
    phones.keep('phone-a', 'ph_aaaaaaaa');
    state.paired = [];
    state.account = null;
    await phones.sync();
    state.paired = ['phone-a'];
    state.account = 'other@example.com';
    expect(phones.idFor('phone-a')).toBeUndefined();
    await phones.sync();
    expect(state.removed).toEqual([]);
    state.account = 'you@example.com';
    expect(phones.idFor('phone-a')).toBeUndefined();
    await phones.sync();
    expect(state.removed).toEqual(['ph_aaaaaaaa']);
    phones.stop();
  });
});

describe('a paired phone and this computer’s account', () => {
  const cores: Core[] = [];
  const open: TestPhone[] = [];
  const fakes: CloudFakeBackend[] = [];
  afterEach(async () => {
    for (const p of open.splice(0)) p.close();
    for (const c of cores.splice(0)) await c.stop();
    for (const f of fakes.splice(0)) f.close();
  });

  async function computer(state: FakeCloudState = 'running', extra: Partial<CoreDeps> = {}) {
    const dir = root();
    const dataDir = join(dir, 'data');
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(join(dataDir, 'cloud-fake.json'), JSON.stringify({ state }));
    writeFileSync(join(dataDir, 'cloud-account.json'), JSON.stringify({ token: 'cs_fake_test', sealed: false, email: 'you@example.com', signedInAt: 0 }));
    const fake = new CloudFakeBackend({
      state, file: join(dataDir, 'cloud-fake.json'), publicUrl: () => 'http://127.0.0.1:1',
      pairing: async () => ({ code: '123456', key: Buffer.alloc(32, 7).toString('base64url'), hosts: ['127.0.0.1'], port: 1, hostName: 'Labib Cloud', publicUrl: 'http://127.0.0.1:1', expiresAt: Date.now() + 60_000 }),
    });
    fakes.push(fake);
    const net = { down: false, removed: [] as string[] };
    const cloudFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      if (net.down) throw new TypeError('fetch failed');
      const url = String(input instanceof Request ? input.url : input);
      if (url.endsWith('/computer/devices/remove')) net.removed.push((JSON.parse(String(init?.body)) as { id: string }).id);
      return fake.fetch(input, init);
    }) as typeof fetch;
    const core = createCore({
      paths: { dataDir, botsRoot: join(dir, 'bots'), filesDir: join(dataDir, 'files'), logsDir: join(dir, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
      runtime: (hooks) => new FakeRuntime(hooks), openExternal: () => undefined, openTerminal: () => undefined,
      nativeNotify: async () => ({ shown: true }), version: '0.0.0-test', hostName: 'Mac', log: silentLogger, validate: true, port: 0, quiet: true,
      computerBackends: () => [], helperTransport: () => null, cloudBackendUrl: 'https://cloud.test/', cloudFetch, ...extra,
    } as CoreDeps);
    cores.push(core);
    await core.start();
    // where Labib works: what sync/home.ts says (its own tests are beside it)
    const home = { where: 'cloud' as 'cloud' | 'computer' | undefined };
    core.services.home = {
      get where() { return home.where; }, away: false, quiet: false, elsewhere: false, latched: null,
      heard() {}, accountChanged() {}, status: () => ({}), onChange() {}, start() {}, stop() {}, look() {}, check() {}, again() {},
    } as unknown as Core['services']['home'];

    let paired = 0;
    const phone = async (role: 'full' | 'limited' = 'full', identity = `phone-${++paired}`) => {
      const info = await core.services.devices.startPairing(120, { role: role as 'full' });
      const p = await TestPhone.direct(`ws://127.0.0.1:${core.gateway.port}/secure`, info.connectKey!);
      open.push(p);
      const res = await p.request('POST', '/api/pair', { code: info.code, device: { id: identity, name: 'iPhone', platform: 'ios' } });
      const { token, deviceId } = res.json as { token: string; deviceId: string };
      await p.openGateway(1, token, deviceId);
      let n = 0;
      const call = async (method: string, params: unknown = {}) => {
        const id = `${identity}-${++n}`;
        p.sendText(1, JSON.stringify({ type: 'req', id, method, params }));
        return p.nextRes(1, id) as Promise<{ ok: boolean; result?: any; error?: { code: string } }>;
      };
      return { call, deviceId, identity };
    };
    return { core, fake, net, home, phone, dataDir };
  }

  it('connects itself while Labib works in the cloud, as the same cloud device each time, never as another phone', async () => {
    const { phone, home, fake } = await computer();
    const one = await phone();
    const two = await phone();
    home.where = 'computer';
    expect((await one.call('cloudAccount.pairPhone')).error?.code).toBe('forbidden');
    home.where = undefined;
    expect((await one.call('cloudAccount.pairPhone')).error?.code).toBe('forbidden');
    home.where = 'cloud';
    // an id it made up, before it was ever given one
    expect((await one.call('cloudAccount.pairPhone', { deviceId: 'ph_madeup000' })).error?.code).toBe('invalid_request');
    const first = await one.call('cloudAccount.pairPhone');
    expect(first.result).toMatchObject({ hostName: 'Labib Cloud', code: '123456' });
    const id = first.result.deviceId as string;
    expect((await one.call('cloudAccount.pairPhone', { deviceId: id })).result.deviceId).toBe(id);
    expect((await one.call('cloudAccount.pairPhone')).result.deviceId).toBe(id);
    expect((await two.call('cloudAccount.pairPhone', { deviceId: id })).error?.code).toBe('invalid_request');
    expect((await two.call('cloudAccount.pairPhone')).result.deviceId).not.toBe(id);
    expect(fake.requests.filter((r) => r.path === '/computer/pair').at(-1)).toMatchObject({ body: { role: 'owner' } });
    // a team's computer: never
    expect((await one.call('cloudAccount.pairPhone', { team: 'team_1' })).error?.code).toBe('forbidden');
  });

  it('refuses every other account method, and a limited device everything', async () => {
    const { phone } = await computer();
    const full = await phone();
    const limited = await phone('limited');
    for (const method of Object.keys(Methods).filter((m) => m.startsWith('cloudAccount.'))) {
      expect((await limited.call(method)).error?.code, method).toBe('forbidden');
      if (method !== 'cloudAccount.status' && method !== 'cloudAccount.pairPhone') expect((await full.call(method)).error?.code, method).toBe('forbidden');
    }
  });

  it('refuses a team member’s device and a bot', () => {
    for (const method of ['cloudAccount.status', 'cloudAccount.pairPhone'] as MethodName[]) {
      expect(() => checkRole(method, {}, { role: 'full', deviceId: 'dev_1', member: 'acc_bob' } as CallCtx)).toThrow(/not allowed/);
      expect(() => checkRole(method, {}, { role: 'agent' } as CallCtx)).toThrow(/not allowed/);
      expect(() => checkRole(method, {}, { role: 'full', deviceId: 'dev_1' } as CallCtx)).not.toThrow();
    }
  });

  it('on the cloud computer, one the person removed never pairs as the same again; one that made room does', async () => {
    const { core } = await computer('running', { cloud: { publicUrl: 'https://ab12cd34ef.c.labib.bot', controlToken: 'ctl', backendUrl: 'https://cloud.test', backendToken: 'bk', maxLiveSessions: 3 } });
    const s = core.services.devices;
    const pair = async (identity: string) => {
      const info = await s.startPairing(120, { role: 'owner' });
      const [status, body] = await s.pair({ code: info.code, device: { id: identity, name: 'iPhone', platform: 'ios' } }, '10.0.0.9');
      return { status, id: (body as { deviceId?: string }).deviceId };
    };
    const a = await pair('ph_aaaaaaaa');
    const b = await pair('ph_bbbbbbbb');
    expect([a.status, b.status]).toEqual([200, 200]);
    s.phoneRemoved('ph_aaaaaaaa');
    s.revoke(a.id!);
    s.revoke(b.id!); // room made for another
    s.phoneRemoved('mac-1'); // a computer pairs again by itself
    expect(s.removedPhones()).toEqual(['ph_aaaaaaaa']);
    expect((await pair('ph_aaaaaaaa')).status).toBe(403);
    expect((await pair('ph_bbbbbbbb')).status).toBe(200);
    expect((await pair('mac-1')).status).toBe(200);
    // an older copy of the computer put back keeps it out
    const snap = s.snapshot();
    core.ctx.store.devices.update((f) => ({ ...f, removedPhones: [] }));
    s.mergeSnapshot(snap);
    expect((await pair('ph_aaaaaaaa')).status).toBe(403);
  });

  it('refuses a phone on a cloud computer', async () => {
    const { phone } = await computer('running', { cloud: { publicUrl: 'https://ab12cd34ef.c.labib.bot', controlToken: 'ctl', backendUrl: 'https://cloud.test', backendToken: 'bk', maxLiveSessions: 3 } });
    const one = await phone();
    expect((await one.call('cloudAccount.status')).error?.code).toBe('forbidden');
    expect((await one.call('cloudAccount.pairPhone')).error?.code).toBe('forbidden');
  });

  it('hears of the account only whether the plan stopped and until when the copy is kept', async () => {
    const { phone, core } = await computer('export-only');
    await core.services.cloudAccount.refresh();
    const one = await phone();
    const r = await one.call('cloudAccount.status');
    expect(r.ok).toBe(true);
    expect(r.result).toMatchObject({ signedIn: true, paired: false, account: { id: '', email: 'hidden@labib.invalid', status: 'ended' } });
    expect(r.result.account.exportUntil ?? r.result.computer?.exportUntil).toBeGreaterThan(Date.now());
    expect(Object.keys(r.result).sort()).toEqual(['account', 'computer', 'paired', 'signedIn']);
    expect(Object.keys(r.result.account).sort()).toEqual(['createdAt', 'email', 'exportUntil', 'id', 'signupsOpen', 'status']);
    expect(Object.keys(r.result.computer).sort()).toEqual(['exportUntil', 'noticeSeq', 'state']);
    expect(JSON.stringify(r.result)).not.toContain('you@example.com');
  });

  it('removed here while the cloud is unreachable, it is removed there once the cloud answers', async () => {
    const { phone, core, net, dataDir } = await computer();
    const one = await phone();
    const id = (await one.call('cloudAccount.pairPhone')).result.deviceId as string;
    // the same phone pairing with this computer again is not a removal
    const again = await phone('full', one.identity);
    expect((await again.call('cloudAccount.pairPhone', { deviceId: id })).result.deviceId).toBe(id);
    expect(net.removed).toEqual([]);
    net.down = true;
    core.services.devices.revoke(again.deviceId);
    const file = () => JSON.parse(readFileSync(join(dataDir, 'cloud-phones.json'), 'utf8')) as { phones: unknown[] };
    await vi.waitFor(() => expect(file().phones).toEqual([expect.objectContaining({ there: id, gone: true })]));
    net.down = false;
    await core.services.cloudAccount.refresh();
    await vi.waitFor(() => expect(file().phones).toEqual([]));
    expect(net.removed).toEqual([id]);
  });

  it('removed at the cloud, it is removed here: cut off at once, and given no pairing again', async () => {
    const { phone, core, net } = await computer();
    const one = await phone();
    const two = await phone();
    const id = (await one.call('cloudAccount.pairPhone')).result.deviceId as string;
    await two.call('cloudAccount.pairPhone');
    core.services.cloudAccount.phonesRemovedThere([id]);
    expect(core.ctx.store.devices.get().devices.map((d) => d.id)).toEqual([two.deviceId]);
    expect(net.removed).toEqual([]);
  });

  it('hears nothing of the account by itself either: its email and plan are the window’s', async () => {
    const { phone, core } = await computer();
    const conns = () => [...(core.gateway as unknown as { conns: Set<{ role: string; isPairedDevice: boolean }> }).conns];
    await phone();
    await phone('limited');
    expect(conns().map((c) => c.role).sort()).toEqual(['full', 'limited']);
    const hears = (event: string) => conns().filter((c) => (core.gateway as unknown as { mayHear(c: unknown, e: string): boolean }).mayHear(c, event)).map((c) => c.role).sort();
    expect(hears('cloudAccount.updated')).toEqual([]);
    expect(hears('cloudAccount.notice')).toEqual([]);
    expect(hears('sync.updated')).toEqual(['full']);
    expect(hears('bot.updated')).toEqual(['full', 'limited']);
    expect((core.gateway as unknown as { mayHear(c: unknown, e: string): boolean }).mayHear({ role: 'owner', isPairedDevice: false }, 'cloudAccount.updated')).toBe(true);
  });

  it('says to sign in on the computer when this computer is signed out', async () => {
    const { phone, core } = await computer();
    const one = await phone();
    await core.services.cloudAccount.signOut();
    expect((await one.call('cloudAccount.pairPhone')).error?.code).toBe('not_signed_in');
  });
});

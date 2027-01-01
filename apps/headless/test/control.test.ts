/**
 * The control API (`/control/*`) as the backend calls it (labib/server's `HttpControl`): the token, every route's answer
 * checked with the protocol's own schemas, the pairing a device really completes, state and prepare, the owner's
 * locale, and the desktop's screen socket.
 */
import { createServer, type Server } from 'node:net';
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import {
  ControlBootstrapResponseSchema, ControlDevicesSnapshotSchema, ControlPairingResponseSchema, ControlPrepareResponseSchema,
  ControlStateResponseSchema, ControlStatusResponseSchema, ControlLocaleResponseSchema,
} from '@appubot/protocol';
import { cleanup, control, makeHeadless, CONTROL_TOKEN } from './support';

afterEach(cleanup);

const BOOT = (url: string) => ({ publicUrl: url, backendUrl: 'https://api.labib.test', hostName: 'Labib of Aziz', timeZone: 'Asia/Riyadh', locale: 'ar-SA' });

async function pairOver(url: string, code: string, identity: string) {
  const res = await fetch(`${url}/api/pair`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code, device: { id: identity, name: 'Aziz’s Mac', platform: 'desktop', appVersion: '1.0.0' } }),
  });
  return { status: res.status, json: (await res.json()) as any };
}

describe('the control token', () => {
  it('admits only the backend: no token, a wrong one, or a token of another length is refused, before anything is read', async () => {
    const h = await makeHeadless();
    for (const token of [null, 'wrong', `${CONTROL_TOKEN}x`, CONTROL_TOKEN.slice(0, -1)]) {
      const r = await control(h, 'POST', '/bootstrap', BOOT(h.url), token);
      expect(r.status).toBe(401);
      expect(r.json.error.code).toBe('unauthorized');
    }
    expect((await control(h, 'GET', '/status', undefined, null)).status).toBe(401);
    expect((await control(h, 'GET', '/status')).status).toBe(200);
  });

  it('is not needed for the gateway’s own routes, and the control paths never reach the gateway’s peer rules', async () => {
    const h = await makeHeadless();
    expect(await (await fetch(`${h.url}/api/health`)).json()).toMatchObject({ ok: true });
    // a path that only starts like /control is the gateway's
    expect((await fetch(`${h.url}/controller`)).status).not.toBe(200);
  });
});

describe('routes', () => {
  it('answers health and a status the protocol reads', async () => {
    const h = await makeHeadless();
    expect((await control(h, 'GET', '/health')).json).toMatchObject({ ok: true, healthy: true, version: expect.any(String) });
    const st = ControlStatusResponseSchema.parse((await control(h, 'GET', '/status')).json);
    expect(st).toMatchObject({ busy: false, nextWakeAt: null, liveSessions: 0, clients: 0, takeover: false, viewers: 0, revision: 1 });
  });

  it('refuses what it does not know: 404 for a route, 405 for a method, 400 for a body that is not JSON or not the schema', async () => {
    const h = await makeHeadless();
    expect((await control(h, 'POST', '/nothing', {})).status).toBe(404);
    expect((await control(h, 'GET', '/bootstrap')).status).toBe(405);
    const raw = await fetch(`${h.url}/control/bootstrap`, { method: 'POST', headers: { authorization: `Bearer ${CONTROL_TOKEN}` }, body: '{nope' });
    expect(raw.status).toBe(400);
    const bad = await control(h, 'POST', '/bootstrap', { publicUrl: 'not a url' });
    expect(bad.status).toBe(400);
    expect(bad.json.error.code).toBe('invalid_request');
    expect(bad.json.error.message).toContain('publicUrl');
  });

  it('refuses a pairing and a desktop link until it knows its public address', async () => {
    const h = await makeHeadless();
    const p = await control(h, 'POST', '/pairing', { role: 'owner', device: { name: 'Mac', platform: 'macos' } });
    expect(p.status).toBe(409);
    expect(p.json.error.code).toBe('not_ready');
    expect((await control(h, 'POST', '/desktop', {})).status).toBe(409);
  });
});

describe('bootstrap', () => {
  it('takes the public address, the host name and the owner’s locale, and answers the keys every client pins', async () => {
    const h = await makeHeadless();
    const r = await control(h, 'POST', '/bootstrap', BOOT('https://3000-sbx1.sandbox.cranl.net'));
    expect(r.status).toBe(200);
    const b = ControlBootstrapResponseSchema.parse(r.json);
    expect(b.publicUrl).toBe('https://3000-sbx1.sandbox.cranl.net');
    expect(b.key).toBe(h.core.ctx.s.connect.key());
    expect(b.pushKey).toBeTruthy();
    expect(b.revision).toBe(1);
    expect(h.core.ctx.s.system.cloudInfo()?.publicUrl).toBe('https://3000-sbx1.sandbox.cranl.net');
    expect(h.core.ctx.deps.hostName).toBe('Labib of Aziz');
    expect(h.locale.get()).toEqual({ timeZone: 'Asia/Riyadh', locale: 'ar-SA' });
    // the gateway says the new name at once
    expect(await (await fetch(`${h.url}/api/health`)).json()).toMatchObject({ hostName: 'Labib of Aziz' });
  });

  it('is remembered across a restart: a stopped computer that starts again still knows where it is', async () => {
    const h = await makeHeadless();
    await control(h, 'POST', '/bootstrap', BOOT('https://3000-sbx1.sandbox.cranl.net'));
    await control(h, 'POST', '/state', { state: 'on-hold' });
    const root = h.root;
    await h.stop();
    const again = await makeHeadless({ root });
    expect(again.cloud.publicUrl).toBe('https://3000-sbx1.sandbox.cranl.net');
    expect(again.locale.get().timeZone).toBe('Asia/Riyadh');
    expect(again.core.ctx.s.system.cloudState()).toBe('on-hold');
    expect(existsSync(join(root, 'data-system', 'cloud-bootstrap.json'))).toBe(true);
    // the computer's own state is not in the user's data folder
    expect(existsSync(join(root, 'data', 'cloud-bootstrap.json'))).toBe(false);
  });

  it('knows its address from the environment before the backend says, and the backend’s word replaces it', async () => {
    const h = await makeHeadless({ env: { LABIB_CLOUD_PUBLIC_URL: 'https://3000-env.sandbox.cranl.net/' } });
    expect(h.cloud.publicUrl).toBe('https://3000-env.sandbox.cranl.net');
    await control(h, 'POST', '/bootstrap', BOOT('https://3000-told.sandbox.cranl.net'));
    expect(h.cloud.publicUrl).toBe('https://3000-told.sandbox.cranl.net');
  });
});

describe('pairing, members and devices', () => {
  it('hands out a code the device completes over /api/pair as an owner, with the key and the address the app pins', async () => {
    const h = await makeHeadless();
    await control(h, 'POST', '/bootstrap', BOOT('https://3000-sbx1.sandbox.cranl.net'));
    const r = await control(h, 'POST', '/pairing', { role: 'owner', device: { name: 'Aziz’s Mac', platform: 'macos' } });
    expect(r.status).toBe(200);
    const p = ControlPairingResponseSchema.parse(r.json);
    expect(p).toMatchObject({ key: h.core.ctx.s.connect.key(), hosts: ['3000-sbx1.sandbox.cranl.net'], port: 443, hostName: 'Labib of Aziz' });
    expect(p.code).toMatch(/^\d{6}$/);
    expect(p.expiresAt).toBeGreaterThan(Date.now());
    const paired = await pairOver(h.url, p.code, 'dev_mac1');
    expect(paired.status).toBe(200);
    expect(paired.json).toMatchObject({ role: 'owner', hostName: 'Labib of Aziz' });
    // the code is single use
    expect((await pairOver(h.url, p.code, 'dev_mac2')).status).toBe(403);
    expect(h.core.ctx.s.devices.list().map((d) => d.name)).toEqual(['Aziz’s Mac']);
  });

  it('pairs a team member’s device for them, then follows their role and drops them when they are removed', async () => {
    const h = await makeHeadless();
    await control(h, 'POST', '/bootstrap', BOOT('https://3000-sbx1.sandbox.cranl.net'));
    const p = ControlPairingResponseSchema.parse((await control(h, 'POST', '/pairing', { role: 'full', device: { name: 'Sara’s phone', platform: 'ios' }, ttlSec: 120, member: { id: 'acc_sara', email: 'sara@example.com' } })).json);
    expect((await pairOver(h.url, p.code, 'dev_sara')).json).toMatchObject({ role: 'full' });
    expect(h.core.ctx.s.devices.memberOf(h.core.ctx.s.devices.list()[0]!.id)).toBe('acc_sara');
    expect((await control(h, 'POST', '/members/role', { memberId: 'acc_sara', role: 'owner' })).json).toEqual({ updated: 1 });
    expect((await control(h, 'POST', '/members/role', { memberId: 'acc_sara', role: 'owner' })).json).toEqual({ updated: 0 });
    expect(h.core.ctx.s.devices.list()[0]!.role).toBe('owner');
    expect((await control(h, 'POST', '/members/revoke', { memberId: 'acc_sara' })).json).toEqual({ revoked: 1 });
    expect((await control(h, 'POST', '/members/revoke', { memberId: 'acc_sara' })).json).toEqual({ revoked: 0 });
    expect(h.core.ctx.s.devices.list()).toEqual([]);
  });

  it('a suspended team member’s devices go at once and none pairs for them, by their id, until they are let back in', async () => {
    const h = await makeHeadless();
    await control(h, 'POST', '/bootstrap', BOOT('https://3000-sbx1.sandbox.cranl.net'));
    const sara = { id: 'acc_sara', email: 'sara@example.com' };
    const whose = () => h.core.ctx.s.devices.list().map((d) => h.core.ctx.s.devices.memberOf(d.id));
    const pairFor = (member: { id: string; email: string }, name: string) => control(h, 'POST', '/pairing', { role: 'full', device: { name, platform: 'ios' }, member });
    const p = ControlPairingResponseSchema.parse((await pairFor(sara, 'Sara’s phone')).json);
    const paired = await pairOver(h.url, p.code, 'dev_sara');
    const omar = ControlPairingResponseSchema.parse((await pairFor({ id: 'acc_omar', email: 'omar@example.com' }, 'Omar’s phone')).json);
    expect((await pairOver(h.url, omar.code, 'dev_omar')).status).toBe(200);
    const token = (paired.json as { token: string }).token;
    expect(h.core.ctx.auth.verify(token, 'lan').kind).toBe('device');
    // suspended: her device is revoked, Omar's stays
    expect((await control(h, 'POST', '/members/suspend', { memberId: 'acc_sara', suspended: true })).json).toEqual({ revoked: 1, suspended: true });
    expect((await control(h, 'POST', '/members/suspend', { memberId: 'acc_sara', suspended: true })).json).toEqual({ revoked: 0, suspended: true });
    expect(whose()).toEqual(['acc_omar']);
    expect(h.core.ctx.auth.verify(token, 'lan').kind).toBe('revoked');
    // no pairing for her, though the backend's control asks; a removal doesn't lift it either
    const no = await pairFor(sara, 'Sara’s phone');
    expect([no.status, (no.json as { error: { code: string } }).error.code]).toEqual([403, 'forbidden']);
    await control(h, 'POST', '/members/revoke', { memberId: 'acc_sara' });
    expect((await pairFor(sara, 'Sara’s phone')).status).toBe(403);
    // a device of hers that came back some other way (an older file) opens nothing while she is suspended
    const { hash } = h.core.ctx.auth.newDeviceToken();
    h.core.ctx.store.devices.update((f) => ({ ...f, devices: [...f.devices, { ...f.devices[0]!, id: 'dev_back', tokenHash: hash, memberId: 'acc_sara' }] }));
    expect(h.core.ctx.s.devices.snapshot().suspendedMembers).toEqual(['acc_sara']);
    h.core.ctx.s.devices.syncSuspendedMembers(['acc_sara']);
    expect(whose()).toEqual(['acc_omar']);
    // let back in: she pairs again; the heartbeat's whole list does the same both ways
    expect((await control(h, 'POST', '/members/suspend', { memberId: 'acc_sara', suspended: false })).json).toEqual({ revoked: 0, suspended: false });
    const again = ControlPairingResponseSchema.parse((await pairFor(sara, 'Sara’s phone')).json);
    expect((await pairOver(h.url, again.code, 'dev_sara')).status).toBe(200);
    h.core.ctx.s.devices.syncSuspendedMembers(['acc_omar']);
    expect(whose()).toEqual(['acc_sara']);
    h.core.ctx.s.devices.syncSuspendedMembers([]);
    expect(h.core.ctx.s.devices.memberSuspended('acc_omar')).toBe(false);
  });

  it('revokes one device by the id it paired as or by its own, and says when there is none', async () => {
    const h = await makeHeadless();
    await control(h, 'POST', '/bootstrap', BOOT('https://3000-sbx1.sandbox.cranl.net'));
    for (const id of ['dev_a', 'dev_b']) {
      const p = ControlPairingResponseSchema.parse((await control(h, 'POST', '/pairing', { role: 'full', device: { name: id, platform: 'ios' } })).json);
      expect((await pairOver(h.url, p.code, id)).status).toBe(200);
    }
    expect((await control(h, 'POST', '/devices/revoke', { id: 'dev_a' })).json).toEqual({ ok: true, revoked: true });
    expect((await control(h, 'POST', '/devices/revoke', { id: 'dev_a' })).json).toEqual({ ok: true, revoked: false });
    const own = h.core.ctx.s.devices.list()[0]!.id;
    expect((await control(h, 'POST', '/devices/revoke', { id: own })).json).toEqual({ ok: true, revoked: true });
    expect(h.core.ctx.s.devices.list()).toEqual([]);
  });

  it('saves the paired devices before a repair and merges them back after a restore', async () => {
    const h = await makeHeadless();
    await control(h, 'POST', '/bootstrap', BOOT('https://3000-sbx1.sandbox.cranl.net'));
    const p = ControlPairingResponseSchema.parse((await control(h, 'POST', '/pairing', { role: 'owner', device: { name: 'Mac', platform: 'macos' } })).json);
    await pairOver(h.url, p.code, 'dev_mac');
    const saved = await control(h, 'POST', '/devices/save', {});
    const snap = ControlDevicesSnapshotSchema.parse(saved.json);
    expect(snap.devices).toHaveLength(1);
    // the restore brought back an older copy with no devices: the saved list comes back
    h.core.ctx.store.devices.set({ devices: [], revoked: [] });
    const r = await control(h, 'POST', '/devices/restore', { snapshot: snap });
    expect(r.json).toEqual({ added: 1, removed: 0 });
    expect(h.core.ctx.s.devices.list()).toHaveLength(1);
  });
});

describe('state, prepare and locale', () => {
  it('sets the state the computer works in, keeps it, and says the credit’s fingerprint', async () => {
    const h = await makeHeadless();
    const r = await control(h, 'POST', '/state', { state: 'on-hold', resetsAt: Date.now() + 86_400_000 });
    expect(r.status).toBe(200);
    expect(ControlStateResponseSchema.parse(r.json)).toMatchObject({ state: 'on-hold', creditKey: '' });
    expect(h.core.ctx.s.system.cloudWorking()).toBe(false);
    expect(JSON.parse(readFileSync(join(h.root, 'data-system', 'cloud-state.json'), 'utf8')).state).toBe('on-hold');
    await control(h, 'POST', '/state', { state: 'ok' });
    expect(h.core.ctx.s.system.cloudWorking()).toBe(true);
    expect((await control(h, 'POST', '/state', { state: 'asleep' })).status).toBe(400);
  });

  it('applies the logins setting of a team’s computer: always each person’s own (shared logins are retired)', async () => {
    const h = await makeHeadless();
    await control(h, 'POST', '/state', { state: 'ok', logins: 'shared' });
    expect(h.core.ctx.s.system.cloudLogins()).toBe('own');
    expect(h.core.ctx.s.system.loginsWereShared()).toBe(true);
    await control(h, 'POST', '/state', { state: 'ok' });
    expect(h.core.ctx.s.system.cloudLogins()).toBe('own');
  });

  it('prepares to stop: nothing running is nothing to wait for, the routines pause, and a state of ok undoes it', async () => {
    const h = await makeHeadless();
    const r = await control(h, 'POST', '/prepare', { reason: 'stop', graceMs: 1000 });
    expect(r.status).toBe(200);
    expect(ControlPrepareResponseSchema.parse(r.json)).toEqual({ drained: true, busyThreads: 0 });
    // no new turn starts on a computer that is going down
    expect((h.core.ctx.s.chat as unknown as { closing: boolean }).closing).toBe(true);
    await control(h, 'POST', '/state', { state: 'ok' });
    expect((h.core.ctx.s.chat as unknown as { closing: boolean }).closing).toBe(false);
    expect((await control(h, 'POST', '/prepare', { reason: 'nope', graceMs: 1 })).status).toBe(400);
  });

  it('takes the owner’s time zone and locale, answers them as the clock and the programs will have them, and refuses nonsense', async () => {
    const h = await makeHeadless();
    const r = await control(h, 'POST', '/locale', { timeZone: 'Asia/Riyadh', locale: 'ar-SA' });
    expect(ControlLocaleResponseSchema.parse(r.json)).toEqual({ timeZone: 'Asia/Riyadh', locale: 'ar-SA', posixLocale: 'en_US.UTF-8' });
    const only = await control(h, 'POST', '/locale', { locale: 'en-GB' });
    expect(only.json).toEqual({ timeZone: 'Asia/Riyadh', locale: 'en-GB', posixLocale: 'en_GB.UTF-8' });
    const bad = await control(h, 'POST', '/locale', { timeZone: 'Mars/Olympus' });
    expect(bad.status).toBe(400);
    expect(h.locale.get().timeZone).toBe('Asia/Riyadh');
  });
});

describe('the desktop’s screen socket', () => {
  let vnc: Server | undefined;
  afterEach(() => { vnc?.close(); vnc = undefined; });

  async function fakeVnc(): Promise<number> {
    vnc = createServer((s) => { s.write('RFB 003.008\n'); s.on('data', (d) => s.write(d)); });
    await new Promise<void>((r) => vnc!.listen(0, '127.0.0.1', r));
    return (vnc.address() as { port: number }).port;
  }
  const open = (url: string): Promise<{ status: number; ws?: WebSocket; first?: string }> => new Promise((resolve) => {
    const ws = new WebSocket(url, ['binary']);
    ws.once('message', (d) => resolve({ status: 101, ws, first: d.toString() }));
    ws.on('unexpected-response', (_req, res) => { resolve({ status: res.statusCode ?? 0 }); ws.terminate(); });
    ws.on('error', () => undefined);
  });

  it('gives a signed link that carries the screen’s RFB stream both ways and no other', async () => {
    const port = await fakeVnc();
    const h = await makeHeadless({ env: { LABIB_VNC_PORT: String(port) } });
    await control(h, 'POST', '/bootstrap', BOOT(h.url));
    const r = await control(h, 'POST', '/desktop', { ttlSec: 30 });
    expect(r.status).toBe(200);
    expect(r.json.websocketUrl).toMatch(/^ws:\/\/127\.0\.0\.1:\d+\/websockify\?token=/);
    expect(r.json.expiresAt).toBeGreaterThan(Date.now());
    const o = await open(r.json.websocketUrl as string);
    expect(o.status).toBe(101);
    expect(o.first).toBe('RFB 003.008\n');
    // what the viewer sends reaches the screen, and the screen's answer comes back
    const echoed = new Promise<string>((res) => o.ws!.once('message', (d) => res(d.toString())));
    o.ws!.send(Buffer.from('hello'));
    expect(await echoed).toBe('hello');
    o.ws!.close();
  });

  it('reaches the screen through its socket file when it has one', async () => {
    const path = process.platform === 'win32' ? `\\\\.\\pipe\\labib-vnc-${process.pid}` : join(tmpdir(), `labib-vnc-${process.pid}.sock`);
    vnc = createServer((s) => { s.write('RFB 003.008\n'); s.on('error', () => undefined); });
    await new Promise<void>((r) => vnc!.listen(path, r));
    const h = await makeHeadless({ env: { LABIB_VNC_PORT: '1', LABIB_VNC_SOCKET: path } });
    const o = await open(`ws://127.0.0.1:${h.port}/websockify?token=${encodeURIComponent(h.control.desktopToken(30).token)}`);
    expect(o.first).toBe('RFB 003.008\n');
    o.ws!.close();
  });

  it('refuses a link with no token, a wrong one, a forged one and an expired one', async () => {
    const port = await fakeVnc();
    const h = await makeHeadless({ env: { LABIB_VNC_PORT: String(port) } });
    const base = `ws://127.0.0.1:${h.port}/websockify`;
    expect((await open(base)).status).toBe(401);
    expect((await open(`${base}?token=nope`)).status).toBe(401);
    const good = h.control.desktopToken(30).token;
    const [exp] = good.split('.');
    expect((await open(`${base}?token=${exp}.${'A'.repeat(43)}`)).status).toBe(401);
    expect((await open(`${base}?token=${encodeURIComponent(h.control.desktopToken(-5).token)}`)).status).toBe(401);
    // and the one made for this process works
    const o = await open(`${base}?token=${encodeURIComponent(good)}`);
    expect(o.status).toBe(101);
    o.ws!.close();
  });

  it('closes the socket when the screen is not there', async () => {
    const h = await makeHeadless({ env: { LABIB_VNC_PORT: '1' } });
    const closed = new Promise<number>((res) => {
      const ws = new WebSocket(`ws://127.0.0.1:${h.port}/websockify?token=${encodeURIComponent(h.control.desktopToken(30).token)}`);
      ws.on('close', (code) => res(code));
      ws.on('error', () => undefined);
    });
    expect(await closed).toBeGreaterThan(0);
  });
});

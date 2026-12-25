import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  CloudAccessLogSchema, CloudBackupListSchema, CloudComputerSchema, CloudDesktopLinkSchema, CloudHeartbeatResponseSchema, CloudNoticesSchema, CloudPairResponseSchema, CloudPairedDevicesSchema,
  CloudRepairResponseSchema, ConnectTicketResponseSchema, PAIRED_DEVICES_MAX, createIdentity, parsePairUrl, roomIdForPublicKey, toBase64Url, verifyConnectTicket, connectTicketPublicKey,
} from '@appubot/protocol';
import type { Sandbox } from '../src/adapters/compute/types';
import { backendTokenFor } from '../src/context';
import { PLANS } from '../src/plans';
import { NO_ROOM_NOTE, NO_ROOM_RETRY_MS } from '../src/services/computers';
import { MINUTE } from '../src/util';
import { harness, SECRET, subscribe, type Harness } from './helpers';

const computerRow = async (h: Harness) => (await h.ctx.repo.computers.find())[0]!;
const view = async (h: Harness, token: string) => CloudComputerSchema.parse((await h.call('GET', '/v1/computer', { token })).json);
const MAC = { name: 'Aziz’s Mac', platform: 'macos' };

describe('setting up a computer', () => {
  it('shows nothing before a plan, and the refusals the apps branch on', async () => {
    const h = await harness();
    const token = await h.signIn('you@example.com');
    expect(await view(h, token)).toEqual({ state: 'none', noticeSeq: 0 });
    for (const [m, p] of [['POST', '/v1/computer/start'], ['POST', '/v1/computer/desktop'], ['POST', '/v1/computer/export-start'], ['GET', '/v1/computer/backups']] as const) {
      const r = await h.call(m, p, { token, body: m === 'POST' ? {} : undefined });
      expect(r.status, p).toBe(409);
      expect(r.json.error.code, p).toBe('no_subscription');
    }
    expect(CloudNoticesSchema.parse((await h.call('GET', '/v1/computer/notices?after=0', { token })).json)).toEqual({ seq: 0, items: [] });
    expect(CloudAccessLogSchema.parse((await h.call('GET', '/v1/computer/access-log', { token })).json)).toEqual({ items: [] });
  });

  it('says "setting up" until it runs, and refuses to start or pair meanwhile', async () => {
    const h = await harness();
    const token = await h.signIn('you@example.com');
    const co = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } });
    await h.pay(co.json.sessionId);
    expect((await view(h, token)).state).toBe('provisioning');
    expect((await h.call('POST', '/v1/computer/start', { token, body: {} })).json.error.code).toBe('not_ready');
    expect((await h.call('POST', '/v1/computer/pair', { token, body: { device: MAC } })).json.error.code).toBe('not_ready');
    await h.work();
    expect((await view(h, token)).state).toBe('running');
  });

  it('retries a creation that fails (the provider down, the computer still booting) and gives up as "failed" after eight tries', async () => {
    const h = await harness();
    const token = await h.signIn('you@example.com');
    const co = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } });
    await h.pay(co.json.sessionId);
    h.compute.failNext = 'CranL is down';
    await h.work();
    expect((await view(h, token)).state).toBe('provisioning');
    // the machine is made on the next try, but its gateway isn't up yet: bootstrap fails, then works
    h.advance(MINUTE);
    h.control.failNext = 'connection refused';
    await h.work();
    expect((await view(h, token)).state).toBe('provisioning');
    expect(h.compute.boxes.size).toBe(1);
    h.advance(MINUTE);
    await h.work();
    expect((await view(h, token)).state).toBe('running');
    expect(h.compute.boxes.size).toBe(1);
    // a creation that never works
    const h2 = await harness();
    const t2 = await h2.signIn('two@example.com');
    const c2 = await h2.call('POST', '/v1/billing/checkout', { token: t2, body: { plan: 'starter', interval: 'monthly' } });
    await h2.pay(c2.json.sessionId);
    for (let i = 0; i < 8; i++) { h2.compute.failNext = 'down'; h2.advance(10 * MINUTE); await h2.work(); }
    const v = await view(h2, t2);
    expect(v).toMatchObject({ state: 'failed', message: expect.stringContaining('Setting up didn’t finish') });
    expect((await h2.call('POST', '/v1/computer/start', { token: t2, body: {} })).json.error.code).toBe('not_ready');
  });
});

describe('sleeping and waking', () => {
  it('answers a heartbeat with the plan’s agents at the same time, by the computer’s owner: 2 on Starter, 5 once they move to Pro', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    const bk = backendTokenFor(h.ctx, (await computerRow(h)).id);
    const beat = async () => (await h.call('POST', '/v1/computer/heartbeat', { token: bk, body: { busy: false, clients: 0, takeover: false, noticeSeq: 0 } })).json;
    expect((await beat()).agentsAtOnce).toBe(2);
    expect((await h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'pro', interval: 'monthly' } })).status).toBe(200);
    await h.work();
    expect((await beat()).agentsAtOnce).toBe(5);
    // every plan carries its number, a team plan its personal twin's
    expect(Object.fromEntries(Object.values(PLANS).map((p) => [p.id, p.agentsAtOnce]))).toEqual({ starter: 2, pro: 5, max: 11, ultra: 25, team: 5, business: 11, scale: 25 });
  });
  it('pauses an idle computer, wakes it on demand, and keeps a busy one up', async () => {
    const h = await harness({ IDLE_MINUTES: '15' });
    const { token } = await subscribe(h);
    const run = async () => { await h.worker.schedule(); await h.work(); };
    h.advance(10 * MINUTE);
    await run();
    expect((await view(h, token)).state).toBe('running');
    // a heartbeat that says busy keeps it awake
    const bk = backendTokenFor(h.ctx, (await computerRow(h)).id);
    h.advance(10 * MINUTE);
    expect((await h.call('POST', '/v1/computer/heartbeat', { token: bk, body: { busy: true, clients: 0, takeover: false, noticeSeq: 0 } })).status).toBe(200);
    h.advance(10 * MINUTE);
    await run();
    expect((await view(h, token)).state).toBe('running');
    // idle for 15 minutes: paused
    h.advance(16 * MINUTE);
    await run();
    expect((await view(h, token)).state).toBe('asleep');
    expect([...h.compute.boxes.values()][0]!.status).toBe('paused');
    // start wakes it: answered "waking" at once, running after the worker
    const r = await h.call('POST', '/v1/computer/start', { token, body: {} });
    expect(CloudComputerSchema.parse(r.json).state).toBe('waking');
    await h.work();
    expect((await view(h, token)).state).toBe('running');
    expect([...h.compute.boxes.values()][0]!.status).toBe('running');
    expect((await h.ctx.repo.accessLog.find({ action: 'instance.sleep' })).length).toBe(1);
    expect((await h.ctx.repo.accessLog.find({ action: 'instance.start' })).length).toBe(1);
  });

  it('a computer woken by a knock on its address (not by us) is running from its first heartbeat, with a whole idle window', async () => {
    const h = await harness({ IDLE_MINUTES: '15' });
    const { token } = await subscribe(h);
    const run = async () => { await h.worker.schedule(); await h.work(); };
    h.advance(20 * MINUTE);
    await run();
    expect((await view(h, token)).state).toBe('asleep');
    // hours later the desktop opens its address and the host wakes it: its first heartbeat comes before the app connects
    h.advance(3 * 60 * MINUTE);
    const bk = backendTokenFor(h.ctx, (await computerRow(h)).id);
    await h.call('POST', '/v1/computer/heartbeat', { token: bk, body: { busy: false, clients: 0, takeover: false, noticeSeq: 0 } });
    expect((await view(h, token)).state).toBe('running');
    // the next sweep leaves it up (its lastActiveAt was hours old): the app gets to connect
    h.advance(MINUTE);
    await run();
    expect((await view(h, token)).state).toBe('running');
    // nobody came: it sleeps again after the idle time
    h.advance(16 * MINUTE);
    await run();
    expect((await view(h, token)).state).toBe('asleep');
  });

  it('wakes a sleeping computer when its routine is due (the heartbeat said when)', async () => {
    const h = await harness({ IDLE_MINUTES: '15' });
    const { token } = await subscribe(h);
    const bk = backendTokenFor(h.ctx, (await computerRow(h)).id);
    const due = h.now() + 2 * 60 * MINUTE;
    await h.call('POST', '/v1/computer/heartbeat', { token: bk, body: { busy: false, clients: 0, takeover: false, noticeSeq: 0, nextWakeAt: due } });
    h.advance(20 * MINUTE);
    await h.worker.schedule(); await h.work();
    const asleep = await view(h, token);
    expect(asleep).toMatchObject({ state: 'asleep', computer: { nextWakeAt: due } });
    h.advance(100 * MINUTE);
    await h.worker.schedule(); await h.work();
    expect((await view(h, token)).state).not.toBe('asleep');
    expect((await h.ctx.repo.accessLog.find({ action: 'instance.start' }))[0]!.reason).toBe('routine');
  });

  it('follows CranL telling it a sandbox went to sleep or woke (the signed webhook)', async () => {
    const h = await harness({ CRANL_WEBHOOK_SECRET: 'whsec' });
    const { token } = await subscribe(h);
    const c = await computerRow(h);
    const send = (type: string, secret = 'whsec') => {
      const t = Math.floor(h.now() / 1000);
      const body = JSON.stringify({ id: 'evt_1', type, created_at: t, data: { sandbox_id: c.providerId } });
      const sig = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
      return h.app.request('/v1/webhooks/cranl', { method: 'POST', headers: { 'cranl-signature': `t=${t},v1=${sig}` }, body });
    };
    expect((await send('sandbox.sleeping')).status).toBe(200);
    expect((await view(h, token)).state).toBe('asleep');
    expect((await send('sandbox.running')).status).toBe(200);
    expect((await view(h, token)).state).toBe('running');
    expect((await send('sandbox.sleeping', 'wrong')).status).toBe(401);
    expect((await view(h, token)).state).toBe('running');
    expect((await send('credit.low')).status).toBe(200);
    expect(h.logs.some((l) => l.includes('ALERT') && l.includes('credit.low'))).toBe(true);
  });

  it('warns in the log when CranL’s credit is running low', async () => {
    const h = await harness();
    h.compute.credits = { balanceUsd: 3, hoursLeft: 20 };
    await h.worker.schedule(); await h.work();
    expect(h.logs.some((l) => l.includes('ALERT') && l.includes('credit is low'))).toBe(true);
  });
});

describe('pairing and devices', () => {
  it('wakes a sleeping computer, asks it for a pairing and answers what the client needs to open the channel', async () => {
    const h = await harness({ IDLE_MINUTES: '5' });
    const { token } = await subscribe(h);
    h.advance(10 * MINUTE);
    await h.worker.schedule(); await h.work();
    expect((await view(h, token)).state).toBe('asleep');
    const r = await h.call('POST', '/v1/computer/pair', { token, body: { device: MAC, role: 'owner', identity: 'dev_mac_1' } });
    expect(r.status).toBe(200);
    const p = CloudPairResponseSchema.parse(r.json);
    expect(p).toMatchObject({ role: 'owner', code: expect.stringMatching(/^\d{6}$/), key: expect.any(String) });
    expect(parsePairUrl(p.url)).toMatchObject({ code: p.code, connectKey: p.key });
    expect((await view(h, token)).state).toBe('running');
    expect(h.control.calls.at(-1)).toMatchObject({ call: 'pairing', arg: { role: 'owner', device: MAC } });
    const devices = CloudPairedDevicesSchema.parse((await h.call('GET', '/v1/computer/devices', { token })).json);
    expect(devices).toMatchObject({ max: PAIRED_DEVICES_MAX, devices: [{ id: 'dev_mac_1', name: MAC.name, platform: 'macos' }] });
    // pairing again as the same device takes its old place
    await h.call('POST', '/v1/computer/pair', { token, body: { device: MAC, identity: 'dev_mac_1' } });
    expect(CloudPairedDevicesSchema.parse((await h.call('GET', '/v1/computer/devices', { token })).json).devices).toHaveLength(1);
  });

  it('keeps three devices: a fourth makes room by replacing the one unused longest', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    for (const id of ['dev_a', 'dev_b', 'dev_c']) {
      h.advance(1000);
      const r = await h.call('POST', '/v1/computer/pair', { token, body: { device: { name: id, platform: 'ios' }, identity: id } });
      expect(CloudPairResponseSchema.parse(r.json).replaced).toBeUndefined();
    }
    h.advance(1000);
    const r = await h.call('POST', '/v1/computer/pair', { token, body: { device: { name: 'fourth', platform: 'android' }, identity: 'dev_d' } });
    expect(CloudPairResponseSchema.parse(r.json).replaced).toEqual([expect.objectContaining({ id: 'dev_a' })]);
    expect(CloudPairedDevicesSchema.parse((await h.call('GET', '/v1/computer/devices', { token })).json).devices.map((d) => d.id).sort()).toEqual(['dev_b', 'dev_c', 'dev_d']);
    await h.work();
    expect(h.control.calls.some((x) => x.call === 'revokeDevice' && x.arg === 'dev_a')).toBe(true);
    // one removed by hand
    const after = await h.call('POST', '/v1/computer/devices/remove', { token, body: { id: 'dev_b' } });
    expect(CloudPairedDevicesSchema.parse(after.json).devices.map((d) => d.id).sort()).toEqual(['dev_c', 'dev_d']);
    // the computer is told which of the two the person removed: that one never connects itself again
    await h.work();
    expect(h.control.calls.some((x) => x.call === 'revokeDevice' && x.arg === 'dev_b')).toBe(true);
    expect(h.control.removedByPerson).toEqual(['dev_b']);
  });

  it('never makes room by removing the device that is asking, and removes a pairing nobody completed before a real device', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    const bk = backendTokenFor(h.ctx, (await computerRow(h)).id);
    const pairAs = (id: string, extra: Record<string, unknown> = {}) => h.call('POST', '/v1/computer/pair', { token, body: { device: { name: id, platform: 'ios' }, identity: id, ...extra } });
    const ids = async () => CloudPairedDevicesSchema.parse((await h.call('GET', '/v1/computer/devices', { token })).json).devices.map((d) => d.id).sort();
    // the desktop paired first (so its row is the oldest), then two phones; the desktop is in daily use, the phones are not yet
    for (const id of ['dev_desktop', 'dev_phone1', 'dev_phone2']) { h.advance(1000); await pairAs(id); }
    // only the desktop is reported by the computer, and it was seen just now
    await h.call('POST', '/v1/computer/heartbeat', { token: bk, body: { busy: false, clients: 1, takeover: false, noticeSeq: 0, devices: [{ id: 'dev_desktop', lastSeenAt: h.ctx.clock() }, { id: 'dev_phone1', lastSeenAt: h.ctx.clock() - 10 }] } });
    // the desktop asks for a code for another phone: the one pending row goes (never seen), not the desktop
    h.advance(1000);
    const r = await pairAs('dev_phone3', { keep: 'dev_desktop' });
    expect(CloudPairResponseSchema.parse(r.json).replaced).toEqual([expect.objectContaining({ id: 'dev_phone2' })]);
    expect(await ids()).toEqual(['dev_desktop', 'dev_phone1', 'dev_phone3']);
    // all pending, the desktop the oldest: asking, it is still kept
    const h2 = await harness();
    const { token: t2 } = await subscribe(h2);
    for (const id of ['dev_desktop', 'dev_a', 'dev_b']) { h2.advance(1000); await h2.call('POST', '/v1/computer/pair', { token: t2, body: { device: { name: id, platform: 'ios' }, identity: id } }); }
    h2.advance(1000);
    const r2 = await h2.call('POST', '/v1/computer/pair', { token: t2, body: { device: { name: 'p', platform: 'ios' }, identity: 'dev_c', keep: 'dev_desktop' } });
    expect(CloudPairResponseSchema.parse(r2.json).replaced).toEqual([expect.objectContaining({ id: 'dev_a' })]);
    expect(CloudPairedDevicesSchema.parse((await h2.call('GET', '/v1/computer/devices', { token: t2 })).json).devices.map((d) => d.id).sort()).toEqual(['dev_b', 'dev_c', 'dev_desktop']);
  });

  it('keeps its pairing rows by what the computer reports: last-seen times follow, a pairing nobody completed goes after a while, and an older computer changes nothing', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    const bk = backendTokenFor(h.ctx, (await computerRow(h)).id);
    const hb = (extra: Record<string, unknown>) => h.call('POST', '/v1/computer/heartbeat', { token: bk, body: { busy: false, clients: 0, takeover: false, noticeSeq: 0, ...extra } });
    const list = async () => CloudPairedDevicesSchema.parse((await h.call('GET', '/v1/computer/devices', { token })).json).devices;
    for (const id of ['dev_real', 'dev_phantom']) { h.advance(1000); await h.call('POST', '/v1/computer/pair', { token, body: { device: { name: id, platform: 'ios' }, identity: id } }); }
    // a heartbeat without `devices` (an older computer) touches nothing, however old the rows are
    h.advance(60 * MINUTE);
    await hb({});
    expect((await list()).map((d) => d.id).sort()).toEqual(['dev_phantom', 'dev_real']);
    // the real device is reported with a later time: its row takes it; the phantom is not reported and is older than the grace
    const seen = h.ctx.clock() - 5000;
    await hb({ devices: [{ id: 'dev_real', lastSeenAt: seen }] });
    const after = await list();
    expect(after.map((d) => d.id)).toEqual(['dev_real']);
    expect(after[0]!.lastSeenAt).toBe(seen);
    // a lower time later never moves it back
    await hb({ devices: [{ id: 'dev_real', lastSeenAt: seen - 1000 }] });
    expect((await list())[0]!.lastSeenAt).toBe(seen);
    // no revoke was queued for the phantom: the computer never had it
    await h.work();
    expect(h.control.calls.some((x) => x.call === 'revokeDevice')).toBe(false);
    // a pairing made a moment ago is not dropped yet, though the computer does not report it
    h.advance(1000);
    await h.call('POST', '/v1/computer/pair', { token, body: { device: { name: 'new', platform: 'ios' }, identity: 'dev_new' } });
    await hb({ devices: [{ id: 'dev_real', lastSeenAt: seen }] });
    expect((await list()).map((d) => d.id).sort()).toEqual(['dev_new', 'dev_real']);
  });

  it('hands out a 60 second desktop link and logs it in the access log', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    const r = await h.call('POST', '/v1/computer/desktop', { token, body: {} });
    const link = CloudDesktopLinkSchema.parse(r.json);
    expect(link.websocketUrl).toContain('/websockify');
    expect(link.expiresAt - h.now()).toBeLessThanOrEqual(60_000);
    expect(link.expiresAt - h.now()).toBeGreaterThan(55_000);
    expect(r.json).not.toHaveProperty('url');
    const log = CloudAccessLogSchema.parse((await h.call('GET', '/v1/computer/access-log', { token })).json);
    expect(log.items[0]).toMatchObject({ action: 'instance.signed_url', actor: 'user', reason: 'open desktop' });
    expect(log.items.map((i) => i.action)).toContain('instance.create');
  });
});

describe('the computer’s own calls', () => {
  it('takes heartbeats with notices (names and kinds only), answers the state, and serves them to the apps', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    const bk = backendTokenFor(h.ctx, (await computerRow(h)).id);
    expect((await h.call('POST', '/v1/computer/heartbeat', { body: { busy: false, clients: 0, takeover: false, noticeSeq: 0 } })).status).toBe(401);
    expect((await h.call('POST', '/v1/computer/heartbeat', { token: `${bk}0`, body: { busy: false, clients: 0, takeover: false, noticeSeq: 0 } })).status).toBe(401);
    const now = h.now();
    const hb = await h.call('POST', '/v1/computer/heartbeat', {
      token: bk, body: {
        busy: false, clients: 1, takeover: false, noticeSeq: 2, revision: 3,
        notices: [{ seq: 1, at: now - 2000, bot: 'Ada', kind: 'done' }, { seq: 2, at: now - 1000, bot: 'Bo', kind: 'needs-you', threadId: 'thr_1' }],
      },
    });
    expect(CloudHeartbeatResponseSchema.parse(hb.json)).toEqual({ state: 'ok', idleSleepSeconds: 900, noticeSeq: 2, agentsAtOnce: 2 });
    // the same heartbeat again stores nothing twice
    await h.call('POST', '/v1/computer/heartbeat', { token: bk, body: { busy: false, clients: 1, takeover: false, noticeSeq: 2, notices: [{ seq: 2, at: now, bot: 'Bo', kind: 'needs-you' }] } });
    const n = CloudNoticesSchema.parse((await h.call('GET', '/v1/computer/notices?after=0', { token })).json);
    expect(n.seq).toBe(2);
    expect(n.items.map((i) => [i.seq, i.bot, i.kind])).toEqual([[1, 'Ada', 'done'], [2, 'Bo', 'needs-you']]);
    expect(CloudNoticesSchema.parse((await h.call('GET', '/v1/computer/notices?after=1', { token })).json).items.map((i) => i.seq)).toEqual([2]);
    expect(await view(h, token)).toMatchObject({ noticeSeq: 2, computer: { lastHeartbeatAt: expect.any(Number), version: 3 } });
  });

  it('signs relay passes the relay can check with the public key alone, for a signed-in app and for a computer', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    const id = createIdentity();
    const publicKey = toBase64Url(id.edPublic);
    const r = await h.call('POST', '/v1/connect/ticket', { token, body: { publicKey } });
    const t = ConnectTicketResponseSchema.parse(r.json);
    const pub = connectTicketPublicKey(h.ctx.connectTicketSecret!);
    expect(verifyConnectTicket(t.ticket, pub, roomIdForPublicKey(id.edPublic), h.now())).toBe(true);
    expect(verifyConnectTicket(t.ticket, pub, roomIdForPublicKey(createIdentity().edPublic), h.now())).toBe(false);
    expect(verifyConnectTicket(t.ticket, pub, roomIdForPublicKey(id.edPublic), t.expiresAt + 1)).toBe(false);
    expect((await h.call('POST', '/v1/connect/ticket', { body: { publicKey } })).status).toBe(401);
    expect((await h.call('POST', '/v1/connect/ticket', { token, body: { publicKey: 'x'.repeat(50) } })).status).toBe(400);
    // the cloud computer asks with its backend token
    const bk = backendTokenFor(h.ctx, (await computerRow(h)).id);
    const c = await h.call('POST', '/v1/connect/ticket', { token: bk, body: { publicKey } });
    expect(ConnectTicketResponseSchema.parse(c.json).ticket.startsWith('v1.')).toBe(true);
  });

  it('keeps the owner’s time zone (the apps send it with every request) and tells the running computer', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    await h.call('GET', '/v1/account', { token, headers: { 'x-appubot-time-zone': 'Asia/Riyadh' } });
    await new Promise((r) => setTimeout(r, 20));
    expect((await h.ctx.repo.accounts.find())[0]!.timeZone).toBe('Asia/Riyadh');
    expect(h.control.calls.at(-1)).toMatchObject({ call: 'locale', arg: { timeZone: 'Asia/Riyadh' } });
  });

  it('keeps the language of the owner’s app: a running computer is told at once, one that slept hears it in its next heartbeat', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    const c = await computerRow(h);
    const say = async (lang: string) => { await h.call('GET', '/v1/account', { token, headers: { 'x-labib-language': lang } }); await new Promise((r) => setTimeout(r, 20)); };
    const told = () => h.control.calls.filter((x) => x.call === 'locale').map((x) => x.arg);
    const beat = async () => (await h.call('POST', '/v1/computer/heartbeat', { token: backendTokenFor(h.ctx, c.id), body: { busy: false, clients: 0, takeover: false, noticeSeq: 0 } })).json;
    expect(await beat()).not.toHaveProperty('locale');
    await say('ar');
    expect(told()).toEqual([{ locale: 'ar' }]);
    await say('ar');
    await say('klingon');
    expect(told()).toHaveLength(1);
    await h.ctx.repo.computers.update(c.id, { state: 'asleep' });
    await say('en');
    expect(told()).toHaveLength(1);
    expect(await beat()).toMatchObject({ locale: 'en' });
  });
});

describe('stopping and the plan’s edges', () => {
  it('drains a running computer before stopping it (prepare, state, stop) and tells it which state to show', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    const sub = (await h.ctx.repo.subscriptions.find())[0]!;
    await h.ctx.repo.subscriptions.update(sub.id, { cancelAtPeriodEnd: true, periodEnd: h.now() - 1000 });
    h.control.calls.length = 0;
    await h.worker.schedule(); await h.work();
    expect(h.control.calls.map((c) => c.call)).toEqual(['prepare', 'state']);
    expect(h.control.calls[0]!.arg).toMatchObject({ reason: 'stop' });
    expect(h.control.calls[1]!.arg).toMatchObject({ state: 'export-only' });
    expect((await view(h, token)).state).toBe('export-only');
  });

  it('takes a nightly copy of every computer and keeps seven', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    for (let day = 0; day < 9; day++) { h.advance(24 * 60 * MINUTE); await h.worker.schedule(); await h.work(); }
    const backups = CloudBackupListSchema.parse((await h.call('GET', '/v1/computer/backups', { token })).json);
    expect(backups.backups).toHaveLength(7);
    expect(backups.backups.every((b) => b.kind === 'nightly')).toBe(true);
    expect(backups.backups[0]!.createdAt).toBeGreaterThan(backups.backups[6]!.createdAt);
  });

  it('does not back a new computer up minutes after it was made: its first nightly copy comes on a night', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    const count = async () => CloudBackupListSchema.parse((await h.call('GET', '/v1/computer/backups', { token })).json).backups.length;
    for (let i = 0; i < 5; i++) { h.advance(MINUTE); await h.worker.schedule(); await h.work(); }
    expect(await count()).toBe(0);
    expect(h.compute.calls).not.toContain('createBackup');
    // a computer made today is still not due at the end of the day; the one made yesterday is, at the next sweep
    h.advance(24 * 60 * MINUTE); await h.worker.schedule(); await h.work();
    expect(await count()).toBe(1);
    // a second try the same night (a retried job) does not make another
    const c = (await h.ctx.repo.computers.find({}))[0]!;
    h.advance(10 * MINUTE);
    await h.services.computers.runBackup(c.id);
    expect(await count()).toBe(1);
    // the next night's is taken
    h.advance(24 * 60 * MINUTE);
    await h.services.computers.runBackup(c.id);
    expect(await count()).toBe(2);
  });
});

describe('the size the app shows', () => {
  it('is what the machine really has after an upgrade: a disk that couldn’t grow stays its real size', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    // a host that resizes CPU and memory live but keeps the disk it made (labib-hostd: a volume's quota is set when made)
    const orig = h.compute.resize.bind(h.compute);
    h.compute.resize = async (id, shape): Promise<Sandbox> => { await orig(id, shape); return { id, status: 'running', publicUrl: 'https://x.test', size: { cpu: shape.cpu, memory: shape.memory, disk: 12 } }; };
    expect((await h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'pro', interval: 'monthly' } })).status).toBe(200);
    await h.work();
    expect((await view(h, token)).computer!.shape).toEqual({ cpu: 4, memory: 8, disk: 12 });
  });

  it('says memory in whole GB, rounded down, so the apps up to 2026.1215.1 and the phone read the overview (a host reports 2458 MB as 2.4)', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    const c = await computerRow(h);
    await h.ctx.repo.computers.update(c.id, { shape: { ...c.shape, memory: 2.4 } });
    for (const memory of [(await view(h, token)).computer!.shape!.memory, (await h.call('GET', '/v1/overview', { token })).json.computer.computer.shape.memory]) {
      expect(Number.isInteger(memory)).toBe(true);
      expect(memory).toBe(2); // down: never more memory than the computer has
    }
    expect((await computerRow(h)).shape.memory).toBe(2.4); // the row keeps the exact size
    // a computer that has its plan's size shows exactly that
    await h.ctx.repo.computers.update(c.id, { shape: PLANS.starter.shape });
    expect((await view(h, token)).computer!.shape).toEqual(PLANS.starter.shape);
  });
});
describe('a server without room for a copy', () => {
  it('skips the night: tried again every 3 hours that day, never in a loop, and no copy is said to be there', async () => {
    const h = await harness();
    await subscribe(h);
    h.advance(24 * 60 * MINUTE - (h.now() % (24 * 60 * MINUTE)) + 7 * 60 * MINUTE); // 07:00 the next day
    const c = (await h.ctx.repo.computers.find({}))[0]!;
    const tries = () => h.compute.calls.filter((x) => x === 'createBackup').length;
    const minutes = async (n: number) => { for (let i = 0; i < n; i += 30) { h.advance(30 * MINUTE); await h.worker.schedule(); await h.work(); } };
    h.compute.noRoom = true;
    await h.worker.schedule(); await h.work();
    expect(tries()).toBe(1);
    const job = (await h.ctx.repo.jobs.find({ kind: 'computer.backup' }))[0]!;
    expect(job).toMatchObject({ status: 'queued', attempts: 0 });
    expect(Math.abs(job.runAt - h.now() - NO_ROOM_RETRY_MS)).toBeLessThan(MINUTE);
    await minutes(150);
    expect(tries()).toBe(1);
    await minutes(12 * 60);
    expect(tries()).toBe(5); // 07:00, 10:00, 13:00, 16:00, 19:00
    // the day's last try, at 22:00, leaves the rest to the next day's job: one of them waits, never two
    await minutes(4 * 60);
    expect(tries()).toBe(7);
    const waiting = await h.ctx.repo.jobs.find({ kind: 'computer.backup', status: 'queued' });
    expect(waiting).toHaveLength(1);
    expect(waiting[0]!.id).not.toBe(job.id);
    expect(await h.ctx.compute.listBackups(c.providerId!)).toEqual([]);
    // and with room again the next copy is made by itself
    h.compute.noRoom = false;
    await minutes(3 * 60);
    expect(await h.ctx.compute.listBackups(c.providerId!)).toHaveLength(1);
  });

  it('a fix goes on without a fresh copy, never puts an older one over the files, and says so in the owner’s language', async () => {
    for (const [locale, notes] of [['ar', [NO_ROOM_NOTE.ar]], ['en-US', [NO_ROOM_NOTE.en]], [null, [NO_ROOM_NOTE.ar, NO_ROOM_NOTE.en]]] as const) {
      const h = await harness();
      const { token } = await subscribe(h);
      const c = (await h.ctx.repo.computers.find({}))[0]!;
      await h.ctx.repo.accounts.update(c.ownerId, { locale });
      await h.ctx.compute.createBackup(c.providerId!, 'nightly');
      h.compute.noRoom = true;
      await h.call('POST', '/v1/computer/repair', { token, body: { kind: 'recover' } });
      await h.work();
      const r = (await view(h, token)).repair!;
      expect(r).toMatchObject({ state: 'done', notes });
      expect(r.backup).toBeUndefined();
      expect(h.compute.calls).toContain('rebuild');
      expect(h.compute.calls).not.toContain('restoreBackup');
    }
    // customer text: no tanween, no dashes
    expect(NO_ROOM_NOTE.ar).not.toMatch(/[\u064B-\u064D–—]/);
    expect(NO_ROOM_NOTE.en).not.toMatch(/[–—]/);
  });
});

describe('fix your computer', () => {
  it('keeps paired phones: their list is read before the copy is put back and merged in after', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    await h.ctx.compute.createBackup([...h.compute.boxes.keys()][0]!, 'nightly');
    h.control.calls.length = 0;
    await h.call('POST', '/v1/computer/repair', { token, body: { kind: 'recover' } });
    await h.work();
    expect((await view(h, token)).repair).toMatchObject({ state: 'done' });
    const order = h.control.calls.map((c) => c.call);
    expect(order.indexOf('saveDevices')).toBeGreaterThanOrEqual(0);
    expect(order.indexOf('saveDevices')).toBeLessThan(order.indexOf('bootstrap'));
    expect(order.indexOf('restoreDevices')).toBeGreaterThan(order.indexOf('bootstrap'));
    expect(h.control.calls.find((c) => c.call === 'restoreDevices')!.arg).toEqual(h.control.devices);
    // the save came before the rebuild and the restore of the copy
    expect(h.compute.calls.lastIndexOf('restoreBackup')).toBeGreaterThan(-1);
  });

  it('still repairs a computer that can’t list its devices, and says a phone may need pairing again', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    await h.ctx.compute.createBackup([...h.compute.boxes.keys()][0]!, 'nightly');
    h.control.calls.length = 0;
    h.control.saveDevices = async () => { throw new Error('not answering'); };
    await h.call('POST', '/v1/computer/repair', { token, body: { kind: 'recover' } });
    await h.work();
    const r = (await view(h, token)).repair!;
    expect(r).toMatchObject({ state: 'done' });
    expect(r.notes.join(' ')).toContain('may need pairing again');
    expect(h.control.calls.map((c) => c.call)).not.toContain('restoreDevices');
  });

  it('updates when behind, says so when up to date, and walks through the steps', async () => {
    const h = await harness({ COMPUTER_IMAGE_REVISION: '4' });
    const { token } = await subscribe(h);
    // the fake computer reports revision 3 at bootstrap: behind the newest 4
    expect(await view(h, token)).toMatchObject({ fix: { latestVersion: 4, upToDate: false }, computer: { version: 3 } });
    const r = await h.call('POST', '/v1/computer/repair', { token, body: { kind: 'update', requestId: 'req-00000001' } });
    const started = CloudRepairResponseSchema.parse(r.json);
    expect(started.repair).toMatchObject({ id: 'rep_req-00000001', kind: 'update', state: 'queued', fromVersion: 3, toVersion: 4 });
    // the same press again is the same repair; another kind meanwhile is refused
    expect(CloudRepairResponseSchema.parse((await h.call('POST', '/v1/computer/repair', { token, body: { kind: 'update', requestId: 'req-00000001' } })).json).repair!.id).toBe('rep_req-00000001');
    expect((await h.call('POST', '/v1/computer/repair', { token, body: { kind: 'reset', confirm: 'reset' } })).json.error.code).toBe('repair_running');
    await h.work();
    const done = await view(h, token);
    expect(done.repair).toMatchObject({ state: 'done', finishedAt: expect.any(Number), backup: expect.objectContaining({ kind: 'manual' }) });
    expect(done).toMatchObject({ state: 'running' });
    expect(h.compute.calls).toEqual(expect.arrayContaining(['createBackup', 'rebuild']));
    expect(done.computer!.version).toBe(4);
    const again = CloudRepairResponseSchema.parse((await h.call('POST', '/v1/computer/repair', { token, body: { kind: 'update' } })).json);
    expect(again.repair).toBeNull();
    expect(again.message).toContain('already on the newest version');
  });

  it('resets from a chosen copy only when confirmed, restoring its files, and reports a failure without losing anything', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    await h.ctx.compute.createBackup([...h.compute.boxes.keys()][0]!, 'nightly');
    const list = CloudBackupListSchema.parse((await h.call('GET', '/v1/computer/backups', { token })).json);
    expect((await h.call('POST', '/v1/computer/repair', { token, body: { kind: 'reset' } })).json.error.code).toBe('invalid_request');
    const r = await h.call('POST', '/v1/computer/repair', { token, body: { kind: 'reset', confirm: 'reset', backupId: list.backups[0]!.id } });
    expect(CloudRepairResponseSchema.parse(r.json).repair).toMatchObject({ kind: 'reset', backup: { id: list.backups[0]!.id } });
    await h.work();
    expect((await view(h, token)).repair).toMatchObject({ state: 'done' });
    expect(h.compute.calls).toContain('restoreBackup');
    // a rebuild that fails
    await h.call('POST', '/v1/computer/repair', { token, body: { kind: 'recover' } });
    h.compute.failNext = null;
    const origRebuild = h.compute.rebuild.bind(h.compute);
    h.compute.rebuild = async () => { throw new Error('rebuild failed'); };
    await h.work();
    h.compute.rebuild = origRebuild;
    const f = await view(h, token);
    expect(f.repair).toMatchObject({ state: 'failed', message: expect.stringContaining('Nothing was deleted') });
  });
});

describe('who can ask', () => {
  it('keeps one account’s computer from another’s', async () => {
    const h = await harness();
    const a = await subscribe(h, 'a@example.com');
    const b = await h.signIn('b@example.com');
    expect(await view(h, b)).toEqual({ state: 'none', noticeSeq: 0 });
    expect((await h.call('POST', '/v1/computer/desktop', { token: b, body: {} })).json.error.code).toBe('no_subscription');
    expect((await h.call('GET', '/v1/computer/access-log', { token: b })).json).toEqual({ items: [] });
    expect((await view(h, a.token)).state).toBe('running');
  });

  it('refuses a bad body with invalid_request and unknown routes with not_found, in the client’s error shape', async () => {
    const h = await harness();
    const token = await h.signIn('you@example.com');
    const bad = await h.call('POST', '/v1/computer/pair', { token, body: { device: { name: '', platform: 'beos' } } });
    expect(bad.status).toBe(400);
    expect(bad.json.error.code).toBe('invalid_request');
    const nf = await h.call('GET', '/v1/nope', { token });
    expect(nf.status).toBe(404);
    expect(nf.json).toEqual({ error: { code: 'not_found', message: 'No such route.' } });
    expect(SECRET.length).toBeGreaterThan(31);
  });
});

describe('wake fast lane', () => {
  it('runs computer.wake immediately on nudge without waiting for the 5 s tick or a slow backup job', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    const c = await computerRow(h);
    // Pause the computer so it can be woken
    await h.ctx.compute.pause(c.providerId!);
    await h.ctx.repo.computers.update(c.id, { state: 'asleep' });
    // Queue a slow backup job that blocks runDue() until we release it
    let releaseBackup!: () => void;
    const backupGate = new Promise<void>((r) => { releaseBackup = r; });
    let backupStarted!: () => void;
    const backupBegan = new Promise<void>((r) => { backupStarted = r; });
    const origBackup = h.compute.createBackup.bind(h.compute);
    h.compute.createBackup = async (id, kind) => {
      backupStarted();
      await backupGate;
      return origBackup(id, kind);
    };
    // Start the worker with a long tick (60 s) so only nudge() can trigger the wake during this test
    h.worker.start(60_000);
    try {
      await h.ctx.repo.jobs.insert({
        id: 'job_slow_backup', key: 'backup:slow', kind: 'computer.backup', payload: { computerId: c.id },
        runAt: h.now(), attempts: 0, status: 'queued', lastError: null, createdAt: h.now(), lockedUntil: null,
      });
      h.worker.nudge('computer.backup');
      await backupBegan;
      // Now request a wake while the backup holds runDue() busy: the wake fast lane runs immediately
      const t0 = Date.now();
      await h.call('POST', '/v1/computer/start', { token, body: {} });
      for (let i = 0; i < 40; i++) {
        if ((await computerRow(h)).state === 'running') break;
        await new Promise((r) => setTimeout(r, 25));
      }
      expect((await computerRow(h)).state).toBe('running');
      expect(Date.now() - t0).toBeLessThan(2000);
    } finally {
      releaseBackup();
      h.worker.stop();
      await h.close();
    }
  });
});

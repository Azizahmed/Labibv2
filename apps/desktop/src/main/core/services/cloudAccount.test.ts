/**
 * The Mac's AppuBot Cloud account against the fake backend (`cloudFake.ts`, the same one `APPUBOT_CLOUD_FAKE` runs):
 * the sign-in's PKCE and state, the session sealed on disk, the view (account, computer, catalog) and its events,
 * pairing this Mac as the owner of a real cloud-mode core over the end-to-end channel, notices raised while the window
 * is hidden, the backend's refusals by state, a refused session signing out, and the gateway's gating (owner only;
 * nothing on a cloud computer; `cloud.export` only there).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
// LABIB: #14 and #20 (Jadawel 1171): pairing a phone and pairing again once when refused
import { PAIRED_DEVICES_MAX, parsePairUrl } from '@appubot/protocol';
import { join } from 'node:path';
import { setWindowLanguage } from '@labib/ui/chatWordsCore'; // LABIB
import { createCore, type Core } from '../app';
import type { CoreDeps } from '../context';
import { buildHandlers, checkRole } from '../handlers';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';
import { keyedSecretBox } from '../secretBox';

/** the platform this computer names when it pairs (`cloudAccount.ts`): tests run on every OS */
const PLATFORM = process.platform === 'darwin' ? 'macos' : process.platform === 'win32' ? 'windows' : 'linux';
import { CloudFakeBackend } from './cloudFake';

let mac: Core;
let cloud: Core;
let root: string;
let fake: CloudFakeBackend;
const opened: string[] = [];
const notified: { title: string; body: string }[] = [];
const events: { event: string; payload: unknown }[] = [];
let hidden = true;

const base = (dir: string, extra: Partial<CoreDeps>): CoreDeps => ({
  paths: { dataDir: join(dir, 'data'), botsRoot: join(dir, 'bots'), filesDir: join(dir, 'data', 'files'), logsDir: join(dir, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
  runtime: (hooks) => new FakeRuntime(hooks),
  openExternal: (url) => { opened.push(url); }, openTerminal: () => undefined,
  nativeNotify: async (title: string, body: string) => { notified.push({ title, body }); return { shown: true }; },
  version: '0.0.0-test', hostName: 'Sarthak’s Mac', log: silentLogger, validate: true, port: 0, quiet: true,
  computerBackends: () => [], helperTransport: () => null,
  ...extra,
});

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'appubot-cloud-account-'));
  // the cloud computer: a cloud-mode core whose public address is its own port (the fake backend hands out its pairings)
  cloud = createCore(base(join(root, 'cloud'), { hostName: 'Labib Cloud', cloud: { publicUrl: '', controlToken: 'ctl', backendUrl: 'https://cloud.test', backendToken: 'bk', maxLiveSessions: 3 } }));
  await cloud.start();
  cloud.ctx.deps.cloud!.publicUrl = `http://127.0.0.1:${cloud.gateway.port}`;
  fake = new CloudFakeBackend({
    state: 'no-plan',
    pairing: async () => {
      const info = await cloud.services.devices.startPairing(120, { role: 'owner' });
      return { code: info.code, key: cloud.services.connect.key(), hosts: ['127.0.0.1'], port: cloud.gateway.port, hostName: 'Labib Cloud', publicUrl: `http://127.0.0.1:${cloud.gateway.port}`, expiresAt: info.expiresAt };
    },
    publicUrl: () => `http://127.0.0.1:${cloud.gateway.port}`,
    onChange: () => { void mac?.services.cloudAccount.refresh().catch(() => undefined); },
  });
  mac = createCore(base(join(root, 'mac'), {
    cloudBackendUrl: 'https://cloud.test/', cloudFetch: fake.fetch,
    secretBox: { encrypt: (s) => `sealed:${s}`, decrypt: (s) => s.replace(/^sealed:/, '') },
    windowHidden: () => hidden, downloadsDir: () => join(root, 'downloads'),
  }));
  mac.ctx.bus.on((e) => { if (e.event.startsWith('cloudAccount.')) events.push({ event: e.event, payload: e.payload }); });
  await mac.start();
});

afterAll(async () => {
  await mac.stop();
  await cloud.stop();
  fake.close();
  rmSync(root, { recursive: true, force: true });
});

describe('the cloud account', () => {
  it('signs in with PKCE, keeps the session sealed, and reads the account, the computer and the catalog', async () => {
    const acc = mac.services.cloudAccount;
    // signed out, the plans still show (the catalog is public)
    expect(await acc.status()).toMatchObject({ signedIn: false, paired: false, catalog: { plans: [{ id: 'starter' }, { id: 'pro' }, { id: 'max' }, { id: 'ultra' }] } });
    await expect(acc.checkout({ plan: 'starter', interval: 'monthly' })).rejects.toMatchObject({ code: 'signed_out' });
    const { url, state } = await acc.startSignIn();
    expect(opened).toEqual([url]);
    const q = new URL(url).searchParams;
    expect(url.startsWith('https://cloud.test/sign-in?')).toBe(true);
    expect(q.get('challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(q.get('redirect')).toBe('labib://cloud/signed-in');
    expect(q.get('state')).toBe(state);
    expect((await acc.status()).signingIn).toBe(true);
    await expect(acc.finishSignIn({ code: 'c', state: 'not-it' })).rejects.toMatchObject({ code: 'sign_in_failed' });
    const view = await acc.finishSignIn({ code: 'the-code', state });
    expect(view).toMatchObject({ signedIn: true, paired: false, account: { email: 'you@example.com', signupsOpen: true }, computer: { state: 'none' }, catalog: { plans: [{ id: 'starter', monthly: { display: 'SAR 89' } }, { id: 'pro', monthly: { display: 'SAR 199' } }, { id: 'max' }, { id: 'ultra', monthly: { display: 'SAR 409' } }] } }); // LABIB: Labib's SAR prices
    expect(view.signingIn).toBeUndefined();
    const swap = fake.requests.find((r) => r.path === '/auth/token')!;
    expect(swap.body).toMatchObject({ code: 'the-code', codeVerifier: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/), device: { name: 'Sarthak’s Mac', platform: PLATFORM } });
    const file = JSON.parse(readFileSync(join(root, 'mac', 'data', 'cloud-account.json'), 'utf8'));
    expect(file).toMatchObject({ token: expect.stringMatching(/^sealed:cs_fake_/), sealed: true, email: 'you@example.com' });
    expect(events.some((e) => e.event === 'cloudAccount.updated' && (e.payload as { signedIn: boolean }).signedIn)).toBe(true);
  });

  it('opens the checkout and the portal in the browser, and shows the computer once it is there', async () => {
    const acc = mac.services.cloudAccount;
    const before = opened.length;
    const co = await acc.checkout({ plan: 'pro', interval: 'monthly' });
    expect(co.checkoutUrl).toContain('/checkout/pro:monthly');
    // LABIB: once, and the window opens none (payPages.test.ts)
    expect(opened.slice(before)).toEqual([co.checkoutUrl]);
    await expect(acc.portal()).rejects.toMatchObject({ code: 'no_subscription' });
    fake.set('running');
    const v = await acc.status(true);
    expect(v.computer).toMatchObject({ state: 'running', awake: { used: 37.5 }, plan: { id: 'pro', name: 'Pro', interval: 'monthly', shape: { cpu: 4, memory: 8, disk: 20 } }, computer: { hostName: 'Labib Cloud', shape: { memory: 8 }, recentWakes: expect.any(Array) } });
    expect(v.account).toMatchObject({ status: 'active', subscription: { status: 'active', cancelAtPeriodEnd: false } });
    const portal = await acc.portal();
    expect(opened.slice(before)).toEqual([co.checkoutUrl, portal.url]);
    expect((await acc.desktopLink()).websocketUrl).toContain('/websockify');
    // no page for a browser
    expect(await acc.desktopLink()).not.toHaveProperty('url');
    expect((await acc.accessLog()).items.length).toBeGreaterThan(0);
  });

  it('pairs this Mac as the owner of the cloud computer over the channel and keeps the connection for the window', async () => {
    const acc = mac.services.cloudAccount;
    expect(acc.connection()).toBeNull();
    const r = await acc.pair();
    expect(r.paired).toBe(true);
    expect(fake.requests.at(-1)).toMatchObject({ path: '/computer/pair', body: { device: { platform: PLATFORM }, role: 'owner' } });
    const dev = cloud.services.devices.list().find((d) => d.id === r.deviceId);
    expect(dev).toMatchObject({ role: 'owner', name: 'Sarthak’s Mac', platform: 'desktop' });
    const conn = acc.connection();
    expect(conn).toMatchObject({ publicUrl: `http://127.0.0.1:${cloud.gateway.port}`, key: cloud.services.connect.key(), deviceId: r.deviceId, hostName: 'Labib Cloud', role: 'owner' });
    expect(conn!.token).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    const file = JSON.parse(readFileSync(join(root, 'mac', 'data', 'cloud-account.json'), 'utf8'));
    expect(file.cloud).toMatchObject({ token: `sealed:${conn!.token}`, sealed: true, role: 'owner' });
    expect((await acc.status()).paired).toBe(true);
    // the token never rides an event
    expect(JSON.stringify(events)).not.toContain(conn!.token);
    // LABIB: moved to another server since: the window goes to the new address, with the same key; one that says nothing of this address changes nothing
    const view = (acc as unknown as { view: { computer: { computer: Record<string, unknown> } } }).view;
    const was = { ...view.computer.computer };
    view.computer.computer = { ...was, publicUrl: 'https://c1.new.test', movedFrom: ['https://c1.other.test'] };
    expect(acc.connection()!.publicUrl).toBe(conn!.publicUrl);
    view.computer.computer = { ...was, publicUrl: 'https://c1.new.test', movedFrom: ['https://c1.other.test', conn!.publicUrl] };
    expect(acc.connection()).toEqual({ ...conn, publicUrl: 'https://c1.new.test' });
    view.computer.computer = was;
  });

  it('LABIB: makes a link for a phone to pair with the cloud computer itself, over the channel, as its owner', async () => {
    const acc = mac.services.cloudAccount;
    const devices = cloud.services.devices;
    const before = devices.list().length;
    const r = await acc.pairPhone();
    const own = JSON.parse(readFileSync(join(root, 'mac', 'data', 'cloud-device.json'), 'utf8')).id as string;
    // asked of the backend as a phone's own device (a new id), as the owner of the person's computer; `keep` is this
    // Mac's own id, so a full computer never makes room for the phone by removing this Mac's own link
    expect(fake.requests.at(-1)).toMatchObject({ path: '/computer/pair', body: { device: { name: 'Phone', platform: 'ios' }, role: 'owner', identity: r.deviceId, keep: own } });
    expect(r.deviceId).toMatch(/^ph_[a-z0-9]+$/);
    const info = parsePairUrl(r.url)!;
    expect(info).toMatchObject({ hosts: ['127.0.0.1'], port: cloud.gateway.port, code: r.code, hostName: 'Labib Cloud', connectKey: cloud.services.connect.key() });
    expect(new URL(r.url.replace('labib://', 'https://x/')).searchParams.get('d')).toBe(r.deviceId);
    // no token, and nothing of this Mac's own pairing, in what goes to the phone
    expect(r.url).not.toContain(acc.connection()!.token);
    // the phone's side of it: the code the link carries pairs a device as the id the link names
    const [status, body] = await devices.pair({ code: r.code, device: { id: r.deviceId, name: 'Pixel', platform: 'android' } }, '127.0.0.1');
    expect(status).toBe(200);
    expect(devices.list()).toHaveLength(before + 1);
    expect(devices.list().find((d) => d.id === (body as { deviceId: string }).deviceId)).toMatchObject({ name: 'Pixel', role: 'owner' });
    // a code is used once
    expect((await devices.pair({ code: r.code, device: { id: 'later-device-1', name: 'Another', platform: 'android' } }, '127.0.0.1'))[0]).toBe(403);
    // a new code for the same phone asks for the same id (one device, not one more); an id that isn't safe, or is this Mac's own, is refused
    const again = await acc.pairPhone(undefined, r.deviceId);
    expect(again.deviceId).toBe(r.deviceId);
    expect(fake.requests.at(-1)).toMatchObject({ body: { identity: r.deviceId } });
    await expect(acc.pairPhone(undefined, 'a b/../c')).rejects.toMatchObject({ code: 'invalid_request' });
    await expect(acc.pairPhone(undefined, own)).rejects.toMatchObject({ code: 'invalid_request' });
    // put the computer back as it was for the tests after this one
    devices.revoke(devices.list().find((d) => d.name === 'Pixel')!.id);
    devices.cancelPairing();
  });

  it('LABIB: forgetting the link (a computer that revoked this Mac) leaves it unpaired and pairs again under the same id', async () => {
    const acc = mac.services.cloudAccount;
    const idBefore = acc.connection()!.deviceId;
    const own = JSON.parse(readFileSync(join(root, 'mac', 'data', 'cloud-device.json'), 'utf8')).id as string;
    // the computer drops this Mac (as a revoke from the backend does), then the window forgets the link
    cloud.services.devices.revoke(idBefore);
    expect(acc.forgetLink()).toEqual({ ok: true });
    expect(acc.connection()).toBeNull();
    expect((await acc.status()).paired).toBe(false);
    // pairing again goes out under the same identity, and the computer has this Mac as a device again
    const again = await acc.pair();
    expect(fake.requests.at(-1)).toMatchObject({ path: '/computer/pair', body: { identity: own } });
    expect(acc.connection()).toMatchObject({ deviceId: again.deviceId });
    expect(cloud.services.devices.list().some((d) => d.id === again.deviceId)).toBe(true);
  });

  it('raises a notification per cloud notice while the window is hidden, and only the event while it shows', async () => {
    const acc = mac.services.cloudAccount;
    notified.length = 0;
    fake.addNotice('done');
    fake.addNotice('needs-you');
    await acc.poll();
    expect(notified.map((n) => n.title)).toEqual(['Ada finished', 'Ada needs you']);
    expect(events.filter((e) => e.event === 'cloudAccount.notice').map((e) => (e.payload as { kind: string }).kind)).toEqual(['done', 'needs-you']);
    await acc.poll();
    expect(notified).toHaveLength(2);
    hidden = false;
    fake.addNotice('failed', 'Bo');
    await acc.poll();
    expect(notified).toHaveLength(2);
    expect(events.filter((e) => e.event === 'cloudAccount.notice')).toHaveLength(3);
    hidden = true;
    const file = JSON.parse(readFileSync(join(root, 'mac', 'data', 'cloud-account.json'), 'utf8'));
    expect(file.noticeSeq).toBe(3);
  });

  // LABIB: the backend's own notice about the computer, no bot's
  it('says in plain words that the cloud computer ran out of memory and restarted', async () => {
    const acc = mac.services.cloudAccount;
    notified.length = 0;
    fake.addNotice('out_of_memory', 'Labib');
    await acc.poll();
    await acc.poll();
    expect(notified).toEqual([expect.objectContaining({ title: 'Your cloud computer ran out of memory and restarted', body: 'What was running there was cut off. The files are still there.' })]);
  });

  it('passes the backend’s refusals on by state, and starts a sleeping computer', async () => {
    const acc = mac.services.cloudAccount;
    fake.set('on-hold');
    await expect(acc.start()).rejects.toMatchObject({ code: 'on_hold' });
    expect((await acc.status(true)).computer).toMatchObject({ state: 'on-hold', resetsAt: expect.any(Number) });
    await expect(acc.desktopLink()).rejects.toMatchObject({ code: 'on_hold' });
    // a plan change: the preview and the change, then a scheduled downgrade called off
    fake.set('running');
    expect(await acc.previewPlanChange({ plan: 'max', interval: 'monthly' })).toMatchObject({ kind: 'upgrade', when: 'immediate', shape: { memory: 16 } });
    expect((await acc.changePlan({ plan: 'max', interval: 'monthly' })).subscription.plan).toBe('max');
    expect((await acc.changePlan({ plan: 'starter', interval: 'monthly' })).subscription.scheduledChange).toMatchObject({ plan: 'starter' });
    expect((await acc.status(true)).account?.subscription?.scheduledChange).toMatchObject({ plan: 'starter' });
    await acc.cancelPlanChange();
    expect((await acc.status(true)).account?.subscription?.scheduledChange).toBeUndefined();
    expect((await acc.accountPage()).url).toBe('https://cloud.test/account/plan');
    // LABIB: where a person deletes their account, on the same backend
    expect((await acc.accountPage(undefined, 'delete')).url).toMatch(/^https:\/\/cloud\.test\/account\/delete(\?lang=(ar|en))?$/);
    // LABIB: once the window said its language, every page of ours opens in it
    setWindowLanguage('ar');
    expect((await acc.accountPage()).url).toBe('https://cloud.test/account/plan?lang=ar');
    expect((await acc.accountPage('team_acme')).url).toBe('https://cloud.test/account/teams/team_acme?lang=ar');
    expect((await acc.accountPage(undefined, 'delete')).url).toBe('https://cloud.test/account/delete?lang=ar');
    expect(new URL((await acc.portal()).url).searchParams.get('lang')).toBe('ar');
    const page = new URL((await acc.startSignIn()).url);
    expect([page.pathname, page.searchParams.get('lang'), page.searchParams.get('challenge')?.length]).toEqual(['/sign-in', 'ar', 43]);
    setWindowLanguage('en');
    expect(new URL((await acc.startSignIn()).url).searchParams.get('lang')).toBe('en');
    fake.set('asleep');
    expect((await acc.start()).state).toBe('waking');
    // an ended plan's computer is kept, and closed until it is asked for
    fake.set('export-only');
    await expect(acc.start()).rejects.toMatchObject({ code: 'export_only' });
    const ended = await acc.status(true);
    expect(ended.account).toMatchObject({ status: 'ended', exportUntil: expect.any(Number) });
    expect(ended.computer?.copy).toEqual({ state: 'closed' });
  });

  it('downloads everything on a computer whose plan ended, even when this one has to pair again', async () => {
    const acc = mac.services.cloudAccount;
    fake.set('export-only');
    await acc.status(true);
    // its pairing there is gone: made again once the computer is open
    acc.forgetLink();
    expect(acc.connection()).toBeNull();
    events.length = 0;
    expect(acc.takeout()).toEqual({ step: 'opening' });
    expect(acc.takeout()).toEqual({ step: 'opening' }); // asked twice: the same download
    await expect.poll(async () => (await acc.status()).takeout?.step, { timeout: 30_000, interval: 100 }).toMatch(/done|failed/);
    const done = (await acc.status()).takeout!;
    expect(done).toMatchObject({ step: 'done' });
    const zip = readFileSync(done.path!);
    expect(done.path!.startsWith(join(root, 'downloads'))).toBe(true);
    expect(zip.length).toBe(done.size);
    expect(zip.subarray(0, 2).toString()).toBe('PK');
    const steps = events.filter((e) => e.event === 'cloudAccount.updated').map((e) => (e.payload as { takeout?: { step: string } }).takeout?.step).filter(Boolean);
    expect([...new Set(steps)]).toEqual(['opening', 'packing', 'downloading', 'done']);
    // how it went is for this run only: never in the copy of the view kept on disk
    expect(readFileSync(join(root, 'mac', 'data', 'cloud-view.json'), 'utf8')).not.toContain('takeout');
    acc.takeoutClear();
    expect((await acc.status()).takeout).toBeUndefined();
  }, 40_000);

  it('deletes a kept computer now, and not one whose plan is going', async () => {
    const acc = mac.services.cloudAccount;
    fake.set('running');
    await acc.status(true);
    await expect(acc.deleteComputer()).rejects.toThrow(/still going/);
    fake.set('export-only');
    await acc.status(true);
    await acc.deleteComputer();
    expect(acc.connection()).toBeNull();
    expect((await acc.status(true)).computer?.state).not.toBe('export-only');
  });

  it('signs out when the backend refuses the session, and on request', async () => {
    const acc = mac.services.cloudAccount;
    fake.set('signed-out');
    const v = await acc.status(true);
    expect(v).toMatchObject({ signedIn: false, paired: false, error: expect.stringMatching(/session ended/) });
    expect(existsSync(join(root, 'mac', 'data', 'cloud-account.json'))).toBe(false);
    expect(acc.connection()).toBeNull();
    const { state } = await acc.startSignIn();
    await acc.finishSignIn({ code: 'c2', state });
    expect((await acc.status()).signedIn).toBe(true);
    expect(await acc.signOut()).toEqual({ ok: true });
    expect(fake.requests.at(-1)).toMatchObject({ method: 'POST', path: '/auth/signout' });
    expect((await acc.status()).signedIn).toBe(false);
  });

  it('pairs in its old place after signing out and in again, and a full cloud computer’s refusal has a code of its own', async () => {
    // a cloud computer keeps a few devices only; a Mac whose every sign-in was a new device there locked itself out
    const acc = mac.services.cloudAccount;
    const devices = cloud.services.devices;
    fake.set('running');
    const was = devices.list();
    expect(was.filter((d) => d.platform === 'desktop')).toHaveLength(1);
    const { state } = await acc.startSignIn();
    await acc.finishSignIn({ code: 'c3', state });
    expect(acc.connection()).toBeNull();
    const r = await acc.pair();
    const now = devices.list();
    expect(now).toHaveLength(was.length);
    expect(now.filter((d) => d.platform === 'desktop').map((d) => d.id)).toEqual([r.deviceId]);
    expect(JSON.parse(readFileSync(join(root, 'mac', 'data', 'cloud-device.json'), 'utf8')).id).toMatch(/^dev_/);
    // the backend hears the same id at every pairing, so it knows this Mac from a new device when the computer is full
    // LABIB: #14 and #20 (Jadawel 1171): pairing a phone and pairing again once when refused
    const asked = fake.requests.filter((q) => q.path === '/computer/pair').map((q) => (q.body as { identity?: string }).identity).filter((id) => !id?.startsWith('ph_')); // (a phone's own pairings are another device)
    expect(asked.at(-1)).toMatch(/^dev_/);
    expect(asked.at(-1)).toBe(JSON.parse(readFileSync(join(root, 'mac', 'data', 'cloud-device.json'), 'utf8')).id);
    expect(new Set(asked).size).toBe(1);
    // the computer full of other devices, this Mac not among them: told apart from any other failure
    for (const d of devices.list()) devices.revoke(d.id);
    for (let i = 0; i < PAIRED_DEVICES_MAX; i++) {
      const info = await devices.startPairing(120, { role: 'full' });
      expect((await devices.pair({ code: info.code, device: { id: `other-${i}`, name: `Phone ${i}`, platform: 'ios' } }, '127.0.0.1'))[0]).toBe(200);
    }
    await acc.signOut();
    fake.set('running');
    const again = await acc.startSignIn();
    await acc.finishSignIn({ code: 'c4', state: again.state });
    await expect(acc.pair()).rejects.toMatchObject({ code: 'device_limit', message: expect.stringMatching(/already has 3 devices/) });
    devices.revoke(devices.list()[0]!.id);
    expect((await acc.pair()).paired).toBe(true);
    await acc.signOut();
  });

  it('is the Mac’s alone: a phone may not call it, and a cloud computer has none (its export is there instead)', async () => {
    // LABIB: but for a phone connecting itself to the cloud computer (cloudPhones.test.ts)
    expect(() => checkRole('cloudAccount.signOut', {}, { role: 'full', deviceId: 'd' })).toThrow(/not allowed/);
    expect(() => checkRole('cloudAccount.connection', {}, { role: 'full', deviceId: 'd' })).toThrow(/not allowed/);
    expect(() => checkRole('cloudAccount.status', {}, { role: 'owner', deviceId: 'desktop' })).not.toThrow();
    await expect(cloud.services.cloudAccount.status()).rejects.toMatchObject({ code: 'unsupported' });
    const onMac = buildHandlers(mac.ctx);
    await expect(onMac['cloud.export']({}, { role: 'owner', deviceId: 'desktop' })).rejects.toMatchObject({ code: 'unsupported' });
    const onCloud = buildHandlers(cloud.ctx);
    const r = await onCloud['cloud.export']({}, { role: 'owner', deviceId: 'dev_1' });
    expect(r).toMatchObject({ fileId: expect.stringMatching(/^file/), name: expect.stringMatching(/^appubot-export-.*\.zip$/), size: expect.any(Number) });
  });
});

describe('cloud account: tokens kept as they were before there was a key', () => {
  it('are sealed on the first read (the session, this Mac’s own computer and a team’s), with no plain copy left', () => {
    const SESSION = 'sk-test-0000-fake-session';
    const OWN = 'sk-test-0000-fake-own-device';
    const TEAM = 'sk-test-0000-fake-team-device';
    const r = mkdtempSync(join(tmpdir(), 'appubot-cloud-plain-'));
    const dataDir = join(r, 'data');
    mkdirSync(dataDir, { recursive: true });
    const computer = (token: string) => ({ publicUrl: 'https://c.test', key: 'k', token, sealed: false, deviceId: 'dev_1', hostName: 'Cloud', role: 'owner', pairedAt: 1 });
    writeFileSync(join(dataDir, 'cloud-account.json'), JSON.stringify({
      token: SESSION, sealed: false, email: 'test@example.com', signedInAt: 1, deviceId: 'pair_1',
      cloud: computer(OWN), teams: { team_1: { cloud: computer(TEAM), noticeSeq: 2 }, team_2: { noticeSeq: 1 } },
    }), { mode: 0o600 });
    const c = createCore(base(r, { secretBox: keyedSecretBox(new Uint8Array(32).fill(9)), cloudBackendUrl: 'https://cloud.test/', cloudFetch: () => new Promise<Response>(() => undefined) }));
    const text = readFileSync(join(dataDir, 'cloud-account.json'), 'utf8');
    for (const v of [SESSION, OWN, TEAM]) expect(text).not.toContain(v);
    expect(text).not.toContain('test-0000');
    const svc = c.services.cloudAccount as unknown as { token(): string | null; cloudOf(team?: string): { token: string; sealed: boolean }; open(v: string, sealed: boolean): string | null };
    expect(svc.token()).toBe(SESSION);
    expect(svc.cloudOf()).toMatchObject({ sealed: true });
    expect(svc.open(svc.cloudOf().token, true)).toBe(OWN);
    expect(svc.open(svc.cloudOf('team_1').token, true)).toBe(TEAM);
    const saved = JSON.parse(text);
    expect(saved).toMatchObject({ email: 'test@example.com', deviceId: 'pair_1', teams: { team_1: { noticeSeq: 2 }, team_2: { noticeSeq: 1 } } });
    rmSync(r, { recursive: true, force: true });
  });
});

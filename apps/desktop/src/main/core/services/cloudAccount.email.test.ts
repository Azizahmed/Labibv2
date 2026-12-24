/**
 * LABIB: confirming the account's email from this computer (`cloudAccount.emailCode`, `cloudAccount.confirmEmail`) against
 * the fake backend: the view follows at once, the refusals come back as states, nothing of it for a server that can't.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCore, type Core } from '../app';
import { buildHandlers, checkRole } from '../handlers';
import { FakeRuntime } from '../testing/fakeRuntime';
import { keyedSecretBox } from '../secretBox';
import { silentLogger } from '../util';
import { CloudFakeBackend, FAKE_EMAIL_CODE } from './cloudFake';

let core: Core;
let root: string;
let fake: CloudFakeBackend;
let now = Date.now();
const logged: string[] = [];
const views: { account?: { emailVerified?: boolean } }[] = [];
const owner = { role: 'owner' as const, deviceId: 'desktop' };
const note = (...a: unknown[]): void => { logged.push(a.map(String).join(' ')); };

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-cloud-email-'));
  fake = new CloudFakeBackend({ state: 'no-plan', now: () => now });
  fake.tune({ email: 'sara@example.com', emailVerified: false, emailPassword: true });
  core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks), openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: async () => ({ shown: true }),
    version: '0.0.0-test', hostName: 'PC', log: { ...silentLogger, info: note, warn: note, error: note }, validate: true, port: 0, quiet: true, computerBackends: () => [], helperTransport: () => null,
    secretBox: keyedSecretBox(new Uint8Array(32).fill(3)), cloudBackendUrl: 'https://cloud.test/', cloudFetch: fake.fetch,
  });
  core.ctx.bus.on((e) => { if ((e.event as string) === 'cloudAccount.updated') views.push(e.payload as never); });
  await core.start();
  const { state } = await core.services.cloudAccount.startSignIn();
  await core.services.cloudAccount.finishSignIn({ code: 'c', state });
});
afterAll(async () => { await core.stop(); fake.close(); rmSync(root, { recursive: true, force: true }); });

describe('confirming the account’s email from the app', () => {
  it('sends a code, says how long until another, and tells a wrong password, a wrong code and an old one apart', async () => {
    const h = buildHandlers(core.ctx);
    const acc = core.services.cloudAccount;
    expect((await acc.status()).account).toMatchObject({ emailVerified: false, confirmEmail: { password: true } });
    // no code was sent yet
    expect(await h['cloudAccount.confirmEmail']({ code: FAKE_EMAIL_CODE, password: 'mine' }, owner)).toEqual({ state: 'expired' });
    expect(await h['cloudAccount.emailCode']({}, owner)).toEqual({ state: 'sent', wait: 30 });
    expect((await acc.refresh()).account?.confirmEmail?.codeUntil).toBeGreaterThan(now);
    now += 10_000;
    expect(await h['cloudAccount.emailCode']({}, owner)).toEqual({ state: 'wait', wait: 20 });
    expect(await h['cloudAccount.confirmEmail']({ code: FAKE_EMAIL_CODE }, owner)).toEqual({ state: 'password' });
    expect(await h['cloudAccount.confirmEmail']({ code: FAKE_EMAIL_CODE, password: 'wrong' }, owner)).toEqual({ state: 'password' });
    expect(await h['cloudAccount.confirmEmail']({ code: '999999', password: 'mine' }, owner)).toEqual({ state: 'code' });
    now += 11 * 60_000;
    expect(await h['cloudAccount.confirmEmail']({ code: FAKE_EMAIL_CODE, password: 'mine' }, owner)).toEqual({ state: 'expired' });
    // a refusal never signs this computer out
    expect(acc.current().signedIn).toBe(true);
  });

  it('confirms it, and every window hears so at once', async () => {
    const acc = core.services.cloudAccount;
    await acc.emailCode();
    await acc.refresh();
    views.length = 0;
    expect(await acc.confirmEmail({ code: FAKE_EMAIL_CODE, password: 'mine' })).toEqual({ state: 'verified' });
    expect(views[0]?.account).toMatchObject({ emailVerified: true });
    expect(acc.current().account).not.toHaveProperty('confirmEmail');
    expect(await acc.emailCode()).toEqual({ state: 'verified' });
  });

  it('a server that can’t send a code: the account says nothing of it', async () => {
    fake.tune({ emailVerified: false, emailCodes: false });
    const a = (await core.services.cloudAccount.refresh()).account;
    expect(a?.emailVerified).toBe(false);
    expect(a).not.toHaveProperty('confirmEmail');
    await expect(core.services.cloudAccount.emailCode()).rejects.toMatchObject({ code: 'not_found' });
  });

  it('is the owner’s alone, and neither the address nor the code nor the password is logged', () => {
    for (const m of ['cloudAccount.emailCode', 'cloudAccount.confirmEmail'] as const) {
      for (const role of ['full', 'limited', 'agent'] as const) expect(() => checkRole(m, {}, { role, deviceId: 'd' })).toThrow(/not allowed/);
      expect(() => checkRole(m, {}, owner)).not.toThrow();
    }
    expect(logged.join('\n')).toContain('cloud: signed in');
    expect(logged.join('\n')).not.toMatch(/sara@example\.com|123456|mine/);
  });
});

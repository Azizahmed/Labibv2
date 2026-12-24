/** The three ways in, from the panel's press to a session, against the real account server (labib/server). */
import { beforeEach, describe, expect, it } from 'vitest';
import { AnswererApi, confirmationCode } from '@labib/bridge';
import { EXTENSION } from '@labib/brand';
import { harness, type Harness } from '../../server/test/helpers';
import { App } from '../src/background/app';
import { ID, openPanel, tick, useChrome, type FakeChrome } from './fakeChrome';

const API = 'https://api.test';
const DESKTOP = { name: 'Nora’s PC', platform: 'windows' };
const fetchOf = (h: Harness, cut?: () => boolean) => ((url: string, init?: RequestInit) => (cut?.() ? Promise.reject(new TypeError('Failed to fetch')) : h.app.request(String(url).replace(API, ''), init))) as typeof fetch;
let h: Harness;
let c: FakeChrome;
let cut = false;
beforeEach(async () => { h = await harness(); c = useChrome(); cut = false; });

async function start() {
  const app = new App({ api: API, fetch: fetchOf(h, () => cut), sleep: () => tick(5) });
  await app.start();
  return { app, panel: openPanel(app) };
}
const apps = async (email: string) => answerer(await h.signIn(email, DESKTOP));
const answerer = (t: string) => new AnswererApi({ baseUrl: API, fetch: fetchOf(h), token: () => t, computer: false });
const stored = () => (chrome.storage.local as any).all as Record<string, any>;

it('the redirect the browser makes is the one the server knows', () => { expect(chrome.identity.getRedirectURL('signed-in')).toBe(EXTENSION.redirect); expect(ID).toBe(EXTENSION.id); });

describe('Send to my Labib apps', () => {
  it('shows the code the apps show, and signs in by itself when one approves', async () => {
    const mine = await apps('nora@example.com');
    const { panel } = await start();
    await panel.call('signIn.apps', { identifier: ' nora@example.com ' });
    const view = await panel.until((s) => s.signIn.step === 'waiting' && s.signIn);
    expect(view.expiresAt - Date.now()).toBeGreaterThan(170_000);
    const [asked] = (await mine.list(undefined, 0)).items;
    expect(asked!.device).toMatchObject({ platform: 'web', name: expect.stringContaining('Windows') });
    // both sides work it out from what the request carries; the server never sends it
    expect(confirmationCode(asked!)).toBe(view.code);
    expect(JSON.stringify(panel.seen)).not.toContain('verifier');
    await mine.answer({ id: asked!.id, approve: true });
    const s = await panel.until((x) => x.account && x);
    expect(s.account.email).toBe('nora@example.com');
    expect(s.signIn.step).toBe('start');
    expect((await h.call('GET', '/v1/auth/session', { token: stored().token })).json).toMatchObject({ account: { email: 'nora@example.com' }, device: { platform: 'web' } });
    // the token is the background's: no message to the panel has it
    expect(JSON.stringify(panel.seen)).not.toContain(stored().token);
  });

  it('says the same for an address nobody has, and ends by the clock', async () => {
    const { panel } = await start();
    await panel.call('signIn.apps', { identifier: 'nobody@example.com' });
    const view = await panel.until((s) => s.signIn.step === 'waiting' && s.signIn);
    expect(view).toMatchObject({ code: expect.any(String), identifier: 'nobody@example.com' });
    expect(view.error).toBeUndefined();
    h.advance(181_000);
    const mine = await apps('other@example.com');
    await mine.list(undefined, 0);
    await panel.until((s) => s.signIn.step === 'waiting' && s.signIn.ended, 25_000);
    expect(panel.state.account).toBeNull();
  });

  it('cancel takes it off the apps; a new one has a new code, and a late yes to the old one does nothing', async () => {
    const mine = await apps('again@example.com');
    const { panel } = await start();
    await panel.call('signIn.apps', { identifier: 'again@example.com' });
    const first = await panel.until((s) => s.signIn.step === 'waiting' && s.signIn.code);
    const [old] = (await mine.list(undefined, 0)).items;
    await panel.call('signIn.cancel');
    await tick(20);
    expect((await mine.list(undefined, 0)).items).toEqual([]);
    await expect(mine.answer({ id: old!.id, approve: true })).rejects.toMatchObject({ status: 404 });
    h.advance(31_000);
    await panel.call('signIn.apps', { identifier: 'again@example.com' });
    expect(await panel.until((s) => s.signIn.step === 'waiting' && s.signIn.code)).not.toBe(first);
    expect(panel.state.account).toBeNull();
  });

  it('waits through a lost connection', async () => {
    const mine = await apps('net@example.com');
    const { panel } = await start();
    await panel.call('signIn.apps', { identifier: 'net@example.com' });
    await panel.until((s) => s.signIn.step === 'waiting');
    const [asked] = (await mine.list(undefined, 0)).items;
    cut = true;
    await tick(30);
    await mine.answer({ id: asked!.id, approve: true });
    await tick(30);
    cut = false;
    await panel.until((s) => s.account);
  });

  it('says how long to wait when asked too often', async () => {
    const { panel } = await start();
    await panel.call('signIn.apps', { identifier: 'fast@example.com' });
    await panel.until((s) => s.signIn.step === 'waiting');
    await panel.call('signIn.cancel');
    await panel.call('signIn.apps', { identifier: 'fast@example.com' });
    expect((await panel.until((s) => s.signIn.error)).code).toBe('rate_limited');
  });
});

describe('Sign in with run.labib.bot', () => {
  /** the hosted page as a person uses it: its address opened, the code from their mail typed */
  const page = (email: string, change: (back: URL) => void = () => undefined) => async (url: string) => {
    expect((await h.call('GET', url.replace(API, ''))).status).toBe(200);
    const q = new URL(url).searchParams;
    await h.call('POST', '/v1/auth/otp/request', { body: { identifier: email } });
    const done = await h.call('POST', '/sign-in/otp/complete', { body: { identifier: email, code: h.mail.lastCode(email), challenge: q.get('challenge'), state: q.get('state'), redirect: q.get('redirect') } });
    const back = new URL(done.json.redirectUrl);
    change(back);
    return back.toString();
  };
  it('comes back with a grant and redeems it with PKCE', async () => {
    c.webAuth = page('web@example.com');
    const { panel } = await start();
    await panel.call('signIn.web');
    expect((await panel.until((s) => s.account)).email).toBe('web@example.com');
    expect((await h.call('GET', '/v1/auth/session', { token: stored().token })).json.device).toMatchObject({ platform: 'web' });
  });
  it('takes no answer with another state, or another address', async () => {
    for (const change of [(u: URL) => { u.searchParams.set('state', 'x'.repeat(24)); }, (u: URL) => { u.hostname = 'evil.example'; }]) {
      h.advance(60_000);
      c.webAuth = page('forged@example.com', change);
      const { panel } = await start();
      await panel.call('signIn.web');
      expect((await panel.until((s) => s.signIn.error)).code).toBe('web_failed');
      expect(panel.state.account).toBeNull();
    }
  });
  it('a window the person closes is no failure', async () => {
    const { panel } = await start();
    await panel.call('signIn.web');
    await panel.until((s) => s.signIn.step === 'start' && !s.signIn.busy);
    expect(panel.state.signIn.error).toBeUndefined();
  });
});

describe('Use an email code instead', () => {
  it('signs in with the six digits, Arabic ones too', async () => {
    const { panel } = await start();
    await panel.call('settings.set', { patch: { lang: 'ar' } });
    await panel.call('signIn.code', { identifier: 'code@example.com' });
    expect(h.mail.otps.at(-1)).toMatchObject({ to: 'code@example.com', locale: 'ar' });
    const v = await panel.until((s) => s.signIn.step === 'code' && s.signIn);
    expect(v.resendAt - Date.now()).toBeGreaterThan(25_000);
    await panel.call('signIn.verify', { code: h.mail.lastCode('code@example.com')!.replace(/\d/g, (d: string) => String.fromCharCode(0x660 + Number(d))) });
    expect((await panel.until((s) => s.account)).email).toBe('code@example.com');
  });
  it('a wrong one is said to be wrong, and tries run out', async () => {
    const { panel } = await start();
    await panel.call('signIn.code', { identifier: 'wrong@example.com' });
    const right = h.mail.lastCode('wrong@example.com')!;
    const wrong = right === '000000' ? '000001' : '000000';
    await panel.call('signIn.verify', { code: '12' });
    expect((await panel.until((s) => s.signIn.error)).code).toBe('code_shape');
    await panel.call('signIn.verify', { code: wrong });
    expect((await panel.until((s) => !s.signIn.busy && s.signIn.error?.code !== 'code_shape' && s.signIn.error)).code).toBe('code_wrong');
    for (let i = 0; i < 6; i++) await panel.call('signIn.verify', { code: wrong });
    await panel.call('signIn.verify', { code: right });
    expect(panel.state.account).toBeNull();
    expect(panel.state.signIn.error).toBeTruthy();
  });
  it('another is sent only once the wait is over', async () => {
    const { panel } = await start();
    await panel.call('signIn.code', { identifier: 're@example.com' });
    const first = h.mail.lastCode('re@example.com');
    await panel.call('signIn.resend');
    expect(h.mail.lastCode('re@example.com')).toBe(first);
  });
});

describe('the session', () => {
  it('is there after the worker stops and starts, and gone after signing out, here and at the server', async () => {
    const { panel } = await start();
    await panel.call('signIn.code', { identifier: 'out@example.com' });
    await panel.call('signIn.verify', { code: h.mail.lastCode('out@example.com') });
    await panel.until((s) => s.account);
    const t = stored().token;
    const again = await start();
    expect(again.panel.state.account.email).toBe('out@example.com');
    await again.panel.call('signOut');
    await tick(20);
    expect(again.panel.state.account).toBeNull();
    expect(stored().token).toBeUndefined();
    expect((await h.call('GET', '/v1/auth/session', { token: t })).status).toBe(401);
  });
});

describe('who may talk to the background', () => {
  it('only the extension’s own panel: a content script’s port is closed and hears nothing', async () => {
    const { app } = await start();
    for (const sender of [{ id: ID, url: 'https://evil.example/', tab: { id: 1 } }, { id: ID, url: `https://evil.example/?chrome-extension://${ID}/panel.html` }, { id: 'a'.repeat(32), url: `chrome-extension://${ID}/panel.html` }, { id: ID, url: `chrome-extension://${ID}/mic.html` }]) {
      const p = openPanel(app, sender);
      expect(p.closed).toBe(true);
      expect(p.seen).toEqual([]);
    }
  });
});

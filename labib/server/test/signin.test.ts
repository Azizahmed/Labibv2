import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CloudAuthTokenResponseSchema } from '@appubot/protocol';
import { FakeGoogle, checkIdToken } from '../src/adapters/google';
import { DevResetMailer } from '../src/adapters/messaging';
import { createApp } from '../src/http/app';
import { hashPassword, passwordProblem, verifyPassword } from '../src/services/passwords';
import { harness, type Harness } from './helpers';

const DEVICE = { name: 'Test Mac', platform: 'macos' };
const PW = 'correct horse battery';
const up = (h: Harness, email: string, password = PW) => h.call('POST', '/v1/auth/password/sign-up', { body: { email, password, device: DEVICE } });
const signIn = (h: Harness, email: string, password = PW) => h.call('POST', '/v1/auth/password/sign-in', { body: { email, password, device: DEVICE } });
const verifier = 'v'.repeat(43);
const challenge = createHash('sha256').update(verifier).digest('base64url');
const cookieOf = (r: Response) => (r.headers.get('set-cookie') ?? '').split(';')[0]!;

describe('passwords', () => {
  it('are hashed with scrypt and a salt of their own, and checked in constant time', async () => {
    const a = await hashPassword(PW);
    const b = await hashPassword(PW);
    expect(a).toMatch(/^scrypt\$32768\$8\$1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{86}$/);
    expect(a).not.toBe(b);
    expect(a).not.toContain(PW);
    expect(await verifyPassword(PW, a)).toBe(true);
    expect(await verifyPassword('correct horse battery!', a)).toBe(false);
    expect(await verifyPassword(PW, 'md5$abc')).toBe(false);
  });

  it('must be at least 10 characters and not a common one or the email', () => {
    expect(passwordProblem('short', 'a@b.co')).toBe('short');
    expect(passwordProblem('password123', 'a@b.co')).toBe('common');
    expect(passwordProblem('aaaaaaaaaaaa', 'a@b.co')).toBe('common');
    expect(passwordProblem('someone@example.com', 'someone@example.com')).toBe('common');
    expect(passwordProblem('someone12', 'someone@example.com')).toBe('short');
    expect(passwordProblem('someone123', 'someone@example.com')).toBe('common');
    expect(passwordProblem(PW, 'someone@example.com')).toBeNull();
  });
});

describe('email and password', () => {
  it('signs up and signs in, with a session the apps use', async () => {
    const h = await harness();
    const u = await up(h, 'New@Example.com');
    expect(u.status).toBe(200);
    expect(CloudAuthTokenResponseSchema.parse(u.json).session.account).toMatchObject({ email: 'new@example.com', emailVerified: false });
    const i = await signIn(h, 'new@example.com');
    expect(i.status).toBe(200);
    expect((await h.call('GET', '/v1/account', { token: i.json.token })).json.email).toBe('new@example.com');
  });

  it('refuses a weak password, says why, and makes nothing', async () => {
    const h = await harness();
    const r = await up(h, 'a@example.com', 'password123');
    expect(r.status).toBe(400);
    expect(r.json.error).toMatchObject({ code: 'invalid_request', reason: 'weak' });
    expect(await h.ctx.repo.accounts.one({ email: 'a@example.com' })).toBeUndefined();
  });

  it('gives a wrong email and a wrong password the same answer (no way to find out who has an account)', async () => {
    const h = await harness();
    await up(h, 'known@example.com');
    const wrongPw = await signIn(h, 'known@example.com', 'not the password at all');
    const noSuch = await signIn(h, 'nobody@example.com', 'not the password at all');
    expect(wrongPw.status).toBe(401);
    expect(noSuch.status).toBe(wrongPw.status);
    expect(noSuch.json).toEqual(wrongPw.json);
    expect(wrongPw.json.error).toEqual({ code: 'unauthorized', message: 'That email and password don’t match.', reason: 'credentials' });
    // an account made by its email's code (no password) answers the same too
    await h.signIn('codeonly@example.com');
    expect((await signIn(h, 'codeonly@example.com', 'not the password at all')).json).toEqual(wrongPw.json);
    // signing up again with a taken email is a sign-in: the wrong password gets the same answer
    expect((await up(h, 'known@example.com', 'another long password')).json).toEqual(wrongPw.json);
  });

  it('closed sign-ups refuse new accounts but let people in', async () => {
    const h = await harness();
    await up(h, 'old@example.com');
    const closed = await harness({ SIGNUPS_OPEN: '0' }, h.ctx.repo);
    expect((await up(closed, 'new@example.com')).json.error.code).toBe('signups_closed');
    expect((await signIn(closed, 'old@example.com')).status).toBe(200);
  });

  it('limits tries per account wherever they come from, and per address', async () => {
    const h = await harness();
    await up(h, 'target@example.com');
    const app = createApp(h.services, { trustProxy: 1 });
    const tryFrom = (ip: string, email: string, password = 'not the password at all') => app.request('/v1/auth/password/sign-in', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip }, body: JSON.stringify({ email, password, device: DEVICE }),
    });
    const perAccount: number[] = [];
    for (let i = 0; i < 12; i++) perAccount.push((await tryFrom(`198.51.100.${i}`, 'target@example.com')).status);
    expect(perAccount.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(perAccount.slice(10)).toEqual([429, 429]);
    // even the right password waits now
    expect((await tryFrom('198.51.100.99', 'target@example.com', PW)).status).toBe(429);
    // one address trying many accounts
    const perIp: number[] = [];
    for (let i = 0; i < 32; i++) perIp.push((await tryFrom('203.0.113.5', `user${i}@example.com`)).status);
    expect(perIp.slice(0, 30).every((s) => s === 401)).toBe(true);
    expect(perIp.slice(30)).toEqual([429, 429]);
  });

  it('the web page signs up and back into the app with a grant, or into the account page', async () => {
    const h = await harness();
    const r = await h.call('POST', '/sign-up/password', { body: { email: 'web@example.com', password: PW, challenge, state: 'state-state-1', redirect: 'labib://cloud/signed-in' } });
    const back = new URL(r.json.redirectUrl);
    expect(`${back.protocol}//${back.host}${back.pathname}`).toBe('labib://cloud/signed-in');
    const t = await h.call('POST', '/v1/auth/token', { body: { code: back.searchParams.get('code'), codeVerifier: verifier, device: DEVICE } });
    expect(t.status).toBe(200);
    const web = await h.call('POST', '/sign-in/password', { body: { email: 'web@example.com', password: PW, next: '/\\evil.com' } });
    expect(web.json.redirectUrl).toBe('/account');
    expect(web.res.headers.get('set-cookie')).toMatch(/__Host-labib_web=cs_/);
    // a return address that isn't Labib's app: refused before anything else
    expect((await h.call('POST', '/sign-in/password', { body: { email: 'web@example.com', password: PW, challenge, state: 'state-state-2', redirect: 'exp://evil/' } })).status).toBe(400);
  });
});

describe('the pages', () => {
  it('sign in and sign up in English and Arabic, with Google only when it is configured', async () => {
    const h = await harness();
    const en = await h.call('GET', '/sign-in?lang=en');
    expect(en.json).toContain('Sign in to Labib');
    expect(en.json).toContain('autocomplete="current-password"');
    expect(en.json).not.toContain('Continue with Google');
    const ar = await h.call('GET', '/sign-up?lang=ar');
    expect(ar.json).toContain('dir="rtl"');
    expect(ar.json).toContain('أنشئ حسابك في لبيب');
    expect(ar.json).toContain('autocomplete="new-password"');
    const g = await harness({}, undefined, { google: new FakeGoogle() });
    const withG = await g.call('GET', `/sign-in?challenge=${challenge}&state=state-s1&redirect=${encodeURIComponent('labib://cloud/signed-in')}&lang=ar`);
    expect(withG.json).toContain('المتابعة باستخدام Google');
    expect(withG.json).toContain('/auth/google/start?challenge=');
  });

  it('the one-time code is for development only: in production its routes are gone and the page has no code form', async () => {
    const h = await harness({ OTP_SENDER: 'none' });
    expect((await h.call('POST', '/v1/auth/otp/request', { body: { identifier: 'a@example.com' } })).status).toBe(404);
    expect((await h.call('POST', '/sign-in/otp/request', { body: { identifier: 'a@example.com' } })).status).toBe(404);
    expect((await h.call('GET', '/sign-in?lang=en')).json).not.toContain('one-time code');
    const dev = await harness();
    expect((await dev.call('GET', '/sign-in?lang=en')).json).toContain('one-time code (development only)');
  });
});

describe('Sign in with Google', () => {
  async function google(h: Harness, g: FakeGoogle, query: string) {
    const start = await h.app.request(`/auth/google/start?${query}`);
    expect(start.status).toBe(302);
    const sent = g.started.at(-1)!;
    expect(sent.redirectUri).toBe('https://api.test/auth/google/callback');
    expect(start.headers.get('location')).toContain(encodeURIComponent(sent.state));
    const cookie = cookieOf(start);
    return (code = 'good-code', state = sent.state) => h.app.request(`/auth/google/callback?code=${code}&state=${encodeURIComponent(state)}`, { headers: { cookie } });
  }

  it('makes an account from a verified Google email and hands the app its grant (PKCE with Google too)', async () => {
    const g = new FakeGoogle();
    const h = await harness({}, undefined, { google: g });
    g.next = { sub: 'g-new', email: 'New@Gmail.test', emailVerified: true, name: 'New' };
    const back = await google(h, g, `challenge=${challenge}&state=app-state&redirect=${encodeURIComponent('labib://cloud/signed-in')}`);
    const r = await back();
    expect(r.status).toBe(200);
    const link = /href="(labib:\/\/cloud\/signed-in\?[^"]+)"/.exec(await r.text())![1]!.replace(/&amp;/g, '&');
    const u = new URL(link);
    expect(u.searchParams.get('state')).toBe('app-state');
    const t = await h.call('POST', '/v1/auth/token', { body: { code: u.searchParams.get('code'), codeVerifier: verifier, device: DEVICE } });
    expect(t.json.session.account).toMatchObject({ email: 'new@gmail.test', emailVerified: true });
    expect(await h.ctx.repo.identities.get('google:g-new')).toMatchObject({ provider: 'google' });
  });

  it('signs an existing email account in with the same verified email, and the web flow goes to its page', async () => {
    const g = new FakeGoogle();
    const h = await harness({}, undefined, { google: g });
    await h.signIn('person@example.com'); // made by its email's code: verified
    const before = await h.ctx.repo.accounts.one({ email: 'person@example.com' });
    g.next = { sub: 'g-p', email: 'person@example.com', emailVerified: true, name: null };
    const r = await (await google(h, g, 'next=%2Faccount'))();
    // a page of ours that goes on by itself: a redirect would still be Google's navigation, without the Strict cookie
    expect(r.status).toBe(200);
    expect(r.headers.get('set-cookie')).toMatch(/__Host-labib_web=cs_[^;]+;.*SameSite=Strict/);
    const page = await r.text();
    expect(page).toContain('href="/account"');
    expect(page).toContain('location.href="/account"');
    expect((await h.ctx.repo.identities.get('google:g-p'))!.accountId).toBe(before!.id);
    expect(await h.ctx.repo.accounts.count({ email: 'person@example.com' })).toBe(1);
  });

  it('takes a password-made account over from whoever chose that password: the password and its sessions end', async () => {
    const g = new FakeGoogle();
    const h = await harness({}, undefined, { google: g });
    // someone signed up with this email before its owner (nothing proved the email)
    const squat = await up(h, 'victim@example.com');
    g.next = { sub: 'g-v', email: 'victim@example.com', emailVerified: true, name: 'Victim' };
    await (await google(h, g, 'next=%2Faccount'))();
    expect((await h.call('GET', '/v1/account', { token: squat.json.token })).status).toBe(401);
    expect((await signIn(h, 'victim@example.com')).status).toBe(401);
    expect((await h.ctx.repo.accounts.one({ email: 'victim@example.com' }))!.emailVerified).toBe(true);
  });

  it('refuses an unverified Google email, a wrong state, a bad code, or no cookie', async () => {
    const g = new FakeGoogle();
    const h = await harness({}, undefined, { google: g });
    g.next = { sub: 'g-u', email: 'u@example.com', emailVerified: false, name: null };
    const unverified = await (await google(h, g, 'lang=en'))();
    expect(unverified.status).toBe(400);
    expect(await unverified.text()).toContain('isn’t verified');
    g.next = { sub: 'g-ok', email: 'ok@example.com', emailVerified: true, name: null };
    expect((await (await google(h, g, 'lang=en'))('good-code', 'forged-state')).status).toBe(400);
    expect((await (await google(h, g, 'lang=en'))('bad-code')).status).toBe(400);
    expect((await h.app.request('/auth/google/callback?code=good-code&state=x')).status).toBe(400);
    expect(await h.ctx.repo.accounts.one({ email: 'ok@example.com' })).toBeUndefined();
    // a start for a return address that isn't Labib's app
    expect((await h.app.request(`/auth/google/start?challenge=${challenge}&state=state-state-3&redirect=${encodeURIComponent('exp://evil/')}`)).status).toBe(400);
  });

  it('is off without GOOGLE_CLIENT_ID and _SECRET', async () => {
    const h = await harness();
    expect((await h.app.request('/auth/google/start?next=%2Faccount')).status).toBe(404);
  });

  it('checks the ID token: issuer, audience, expiry and nonce', () => {
    const tok = (c: Record<string, unknown>) => `x.${Buffer.from(JSON.stringify(c)).toString('base64url')}.sig`;
    const good = { iss: 'https://accounts.google.com', aud: 'cid', exp: 2e9, nonce: 'n', sub: 's', email: 'A@B.co', email_verified: true };
    expect(checkIdToken(tok(good), { clientId: 'cid', nonce: 'n', now: 1e12 })).toEqual({ sub: 's', email: 'a@b.co', emailVerified: true, name: null });
    for (const bad of [{ iss: 'https://evil' }, { aud: 'other' }, { exp: 1 }, { nonce: 'm' }]) {
      expect(() => checkIdToken(tok({ ...good, ...bad }), { clientId: 'cid', nonce: 'n', now: 1e12 })).toThrow();
    }
  });
});

describe('a forgotten password', () => {
  it('without a reset email, the page says to write to support', async () => {
    const h = await harness();
    const en = await h.call('GET', '/forgot-password?lang=en');
    expect(en.json).toContain('mailto:support@labib.bot');
    expect((await h.call('GET', '/forgot-password?lang=ar')).json).toContain('لإعادة تعيين كلمة المرور');
  });

  it('with one, a link goes only to an account, works once, and ends every session', async () => {
    const mail = new DevResetMailer();
    const h = await harness({}, undefined, { resetMailer: mail });
    const s1 = await up(h, 'me@example.com');
    expect((await h.call('POST', '/forgot-password', { body: { email: 'nobody@example.com' } })).json).toEqual({ ok: true });
    expect(mail.sent).toHaveLength(0);
    expect((await h.call('POST', '/forgot-password', { body: { email: 'me@example.com' } })).json).toEqual({ ok: true });
    const t = new URL(mail.sent[0]!.link).searchParams.get('t')!;
    expect((await h.call('POST', '/reset-password', { body: { t, password: 'short' } })).json.error.reason).toBe('weak');
    expect((await h.call('POST', '/reset-password', { body: { t, password: 'a brand new long password' } })).status).toBe(200);
    expect((await h.call('GET', '/v1/account', { token: s1.json.token })).status).toBe(401);
    expect((await signIn(h, 'me@example.com', 'a brand new long password')).status).toBe(200);
    // used once
    const again = await h.call('POST', '/reset-password', { body: { t, password: 'yet another long password' } });
    expect(again.status).toBe(401);
    expect(again.json.error.reason).toBe('reset');
  });
});

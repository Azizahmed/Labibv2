import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CloudAccountSchema, CloudAuthTokenResponseSchema, CloudSessionSchema } from '@appubot/protocol';
import { parseIdentifier } from '../src/services/auth';
import { harness } from './helpers';

const verifierOf = () => 'v'.repeat(43);
const challengeOf = (v: string) => createHash('sha256').update(v).digest('base64url');
const DEVICE = { name: 'Aziz’s Mac', platform: 'macos' };

describe('identifiers', () => {
  it('reads emails and Saudi and international numbers', () => {
    expect(parseIdentifier(' You@Example.COM ')).toEqual({ kind: 'email', value: 'you@example.com' });
    expect(parseIdentifier('0501234567')).toEqual({ kind: 'phone', value: '+966501234567' });
    expect(parseIdentifier('+966 50 123 4567')).toEqual({ kind: 'phone', value: '+966501234567' });
    expect(parseIdentifier('00971501234567')).toEqual({ kind: 'phone', value: '+971501234567' });
    expect(parseIdentifier('966501234567')).toEqual({ kind: 'phone', value: '+966501234567' });
    expect(parseIdentifier('nope')).toBeNull();
    expect(parseIdentifier('a@b')).toBeNull();
  });
});

describe('one-time code sign-in', () => {
  it('signs a new email in, makes the account, and answers the shapes the client checks', async () => {
    const h = await harness();
    const r = await h.call('POST', '/v1/auth/otp/request', { body: { identifier: 'New@Example.com' } });
    expect(r.json).toEqual({ sent: true, ttlSeconds: 600 });
    expect(h.mail.otps.at(-1)).toMatchObject({ channel: 'email', to: 'new@example.com', ttlMinutes: 10 });
    const code = h.mail.lastCode('new@example.com')!;
    expect(code).toMatch(/^\d{6}$/);
    const v = await h.call('POST', '/v1/auth/otp/verify', { body: { identifier: 'new@example.com', code, device: DEVICE } });
    expect(v.status).toBe(200);
    const parsed = CloudAuthTokenResponseSchema.parse(v.json);
    expect(parsed.token).toMatch(/^cs_/);
    expect(parsed.session.account).toMatchObject({ email: 'new@example.com', signupsOpen: true, emailVerified: true });
    // the session works
    const s = await h.call('GET', '/v1/auth/session', { token: parsed.token });
    expect(CloudSessionSchema.parse(s.json).device).toEqual(DEVICE);
    expect(CloudAccountSchema.parse((await h.call('GET', '/v1/account', { token: parsed.token })).json).email).toBe('new@example.com');
    // the code is used up
    const again = await h.call('POST', '/v1/auth/otp/verify', { body: { identifier: 'new@example.com', code, device: DEVICE } });
    expect(again.status).toBe(400);
    expect(again.json.error.code).toBe('invalid_request');
  });

  it('refuses a wrong code, and burns the challenge after five wrong ones', async () => {
    const h = await harness();
    await h.call('POST', '/v1/auth/otp/request', { body: { identifier: 'a@example.com' } });
    const real = h.mail.lastCode('a@example.com')!;
    const wrong = real === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) expect((await h.call('POST', '/v1/auth/otp/verify', { body: { identifier: 'a@example.com', code: wrong, device: DEVICE } })).status).toBe(400);
    // even the right one no longer works
    expect((await h.call('POST', '/v1/auth/otp/verify', { body: { identifier: 'a@example.com', code: real, device: DEVICE } })).status).toBe(400);
  });

  it('lets a code lapse after ten minutes', async () => {
    const h = await harness();
    await h.call('POST', '/v1/auth/otp/request', { body: { identifier: 'a@example.com' } });
    const code = h.mail.lastCode('a@example.com')!;
    h.advance(11 * 60_000);
    expect((await h.call('POST', '/v1/auth/otp/verify', { body: { identifier: 'a@example.com', code, device: DEVICE } })).status).toBe(400);
  });

  it('limits how many codes one address can ask for, with a Retry-After', async () => {
    const h = await harness();
    const ask = () => h.call('POST', '/v1/auth/otp/request', { body: { identifier: 'a@example.com' } });
    expect((await ask()).status).toBe(200);
    const soon = await ask();
    expect(soon.status).toBe(429);
    expect(soon.json.error).toMatchObject({ code: 'rate_limited', retryAfter: expect.any(Number) });
    expect(soon.res.headers.get('retry-after')).toBeTruthy();
    for (let i = 0; i < 4; i++) { h.advance(31_000); expect((await ask()).status).toBe(200); }
    h.advance(31_000);
    expect((await ask()).status).toBe(429); // five in fifteen minutes
    h.advance(15 * 60_000);
    expect((await ask()).status).toBe(200);
  });

  it('signs in by SMS only an account that has that number, and says nothing about who has one', async () => {
    const h = await harness();
    const token = await h.signIn('a@example.com');
    const acc = (await h.call('GET', '/v1/account', { token })).json;
    await h.ctx.repo.accounts.update(acc.id, { phone: '+966501234567' });
    expect((await h.call('POST', '/v1/auth/otp/request', { body: { identifier: '0501234567' } })).status).toBe(200);
    expect(h.mail.otps.at(-1)).toMatchObject({ channel: 'sms', to: '+966501234567' });
    const code = h.mail.lastCode('+966501234567')!;
    const v = await h.call('POST', '/v1/auth/otp/verify', { body: { identifier: '+966501234567', code, device: DEVICE } });
    expect(v.json.session.account.id).toBe(acc.id);
    // a number nobody has: the same answer, no message
    const before = h.mail.otps.length;
    expect((await h.call('POST', '/v1/auth/otp/request', { body: { identifier: '0507654321' } })).status).toBe(200);
    expect(h.mail.otps.length).toBe(before);
  });

  it('closes sign-up when signups are closed, but lets existing people in', async () => {
    const h = await harness();
    await h.signIn('old@example.com');
    const closed = await harness({ SIGNUPS_OPEN: '0' }, h.ctx.repo);
    // asking for a code answers the same whether the email has an account or not: nobody can probe for customers
    const fresh = await closed.call('POST', '/v1/auth/otp/request', { body: { identifier: 'brand-new@example.com' } });
    closed.advance(31_000); // past the resend wait of the code `signIn` asked for
    const old = await closed.call('POST', '/v1/auth/otp/request', { body: { identifier: 'old@example.com' } });
    expect(fresh.status).toBe(200);
    expect(fresh.json).toEqual(old.json);
    // only the person who proves the new email with its code learns sign-ups are closed
    const v = await closed.call('POST', '/v1/auth/otp/verify', { body: { identifier: 'brand-new@example.com', code: closed.mail.lastCode('brand-new@example.com'), device: DEVICE } });
    expect(v.json.error.code).toBe('signups_closed');
    const o = await closed.call('POST', '/v1/auth/otp/verify', { body: { identifier: 'old@example.com', code: closed.mail.lastCode('old@example.com'), device: DEVICE } });
    expect(o.status).toBe(200);
    expect((await closed.call('GET', '/v1/billing/catalog')).status).toBe(200);
  });

  it('counts parallel guesses: twenty at once still get only five tries', async () => {
    const h = await harness();
    await h.call('POST', '/v1/auth/otp/request', { body: { identifier: 'a@example.com' } });
    const real = h.mail.lastCode('a@example.com')!;
    const wrong = real === '000000' ? '111111' : '000000';
    const answers = await Promise.all(Array.from({ length: 20 }, () => h.call('POST', '/v1/auth/otp/verify', { body: { identifier: 'a@example.com', code: wrong, device: DEVICE } })));
    const messages = answers.map((a) => a.json.error.message as string);
    expect(messages.filter((m) => m.includes('isn’t right'))).toHaveLength(5);
    expect(messages.filter((m) => m.includes('expired'))).toHaveLength(15);
    // and the right code no longer works
    expect((await h.call('POST', '/v1/auth/otp/verify', { body: { identifier: 'a@example.com', code: real, device: DEVICE } })).status).toBe(400);
  });

  it('signs in once with the right code, even when it is sent twice at the same moment', async () => {
    const h = await harness();
    await h.call('POST', '/v1/auth/otp/request', { body: { identifier: 'a@example.com' } });
    const code = h.mail.lastCode('a@example.com')!;
    const both = await Promise.all([0, 1].map(() => h.call('POST', '/v1/auth/otp/verify', { body: { identifier: 'a@example.com', code, device: DEVICE } })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 400]);
  });
});

describe('the browser round trip (PKCE)', () => {
  async function page(h: Awaited<ReturnType<typeof harness>>, redirect: string, state = 'state-state-1') {
    const challenge = challengeOf(verifierOf());
    return { challenge, state, redirect, url: `/sign-in?challenge=${challenge}&state=${state}&redirect=${encodeURIComponent(redirect)}` };
  }

  it('serves the sign-in page (Arabic when asked), and refuses a return address that is not an app link', async () => {
    const h = await harness();
    const p = await page(h, 'labib://cloud/signed-in');
    const ok = await h.call('GET', p.url, { headers: { 'accept-language': 'ar-SA,ar;q=0.9' } });
    expect(ok.status).toBe(200);
    expect(ok.res.headers.get('content-type')).toMatch(/text\/html/);
    expect(ok.res.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(ok.json).toContain('dir="rtl"');
    expect(ok.json).toContain('تسجيل الدخول إلى لبيب');
    const en = await h.call('GET', p.url);
    expect(en.json).toContain('Sign in to Labib');
    const evil = await page(h, 'https://evil.example/steal');
    expect((await h.call('GET', evil.url)).status).toBe(400);
    // AppuBot's app and any Expo client are not Labib's: refused by default
    for (const r of ['appubot://cloud/signed-in', 'exp://evil.example:8081/--/cloud/signed-in', 'labib://cloud/signed-in.evil', 'labib://cloud/signed-inx?y=1']) {
      expect((await h.call('GET', (await page(h, r)).url)).status, r).toBe(400);
    }
    expect((await h.call('GET', `/sign-in?challenge=short&state=x&redirect=labib://cloud/signed-in`)).status).toBe(400);
  });

  it('turns a code into a grant, and the grant into one session, once, for the app that started it', async () => {
    const h = await harness();
    const p = await page(h, 'labib://cloud/signed-in');
    await h.call('POST', '/sign-in/otp/request', { body: { identifier: 'you@example.com' } });
    const done = await h.call('POST', '/sign-in/otp/complete', {
      body: { identifier: 'you@example.com', code: h.mail.lastCode('you@example.com'), challenge: p.challenge, state: p.state, redirect: p.redirect },
    });
    expect(done.status).toBe(200);
    const back = new URL(done.json.redirectUrl);
    expect(`${back.protocol}//${back.host}${back.pathname}`).toBe('labib://cloud/signed-in');
    expect(back.searchParams.get('state')).toBe(p.state);
    const code = back.searchParams.get('code')!;
    expect(code.length).toBeGreaterThanOrEqual(16);
    // a wrong verifier burns the code
    const wrong = await h.call('POST', '/v1/auth/token', { body: { code, codeVerifier: 'x'.repeat(43), device: DEVICE } });
    expect(wrong.status).toBe(401);
    expect((await h.call('POST', '/v1/auth/token', { body: { code, codeVerifier: verifierOf(), device: DEVICE } })).status).toBe(401);
    // a fresh round trip with the right verifier
    await h.call('POST', '/sign-in/otp/request', { body: { identifier: 'you@example.com' } });
    h.advance(31_000);
    await h.call('POST', '/sign-in/otp/request', { body: { identifier: 'you@example.com' } });
    const d2 = await h.call('POST', '/sign-in/otp/complete', { body: { identifier: 'you@example.com', code: h.mail.lastCode('you@example.com'), challenge: p.challenge, state: p.state, redirect: p.redirect } });
    const code2 = new URL(d2.json.redirectUrl).searchParams.get('code')!;
    const ok = await h.call('POST', '/v1/auth/token', { body: { code: code2, codeVerifier: verifierOf(), device: DEVICE } });
    expect(ok.status).toBe(200);
    expect(CloudAuthTokenResponseSchema.parse(ok.json).session.account.email).toBe('you@example.com');
    expect((await h.call('POST', '/v1/auth/token', { body: { code: code2, codeVerifier: verifierOf(), device: DEVICE } })).status).toBe(401);
  });

  it('lets a grant lapse after five minutes', async () => {
    const h = await harness();
    const p = await page(h, 'labib://cloud/signed-in');
    await h.call('POST', '/sign-in/otp/request', { body: { identifier: 'you@example.com' } });
    const done = await h.call('POST', '/sign-in/otp/complete', { body: { identifier: 'you@example.com', code: h.mail.lastCode('you@example.com'), challenge: p.challenge, state: p.state, redirect: p.redirect } });
    const code = new URL(done.json.redirectUrl).searchParams.get('code')!;
    h.advance(6 * 60_000);
    expect((await h.call('POST', '/v1/auth/token', { body: { code, codeVerifier: verifierOf(), device: DEVICE } })).status).toBe(401);
  });

  it('will not issue a grant for an address outside the allow-list, even if the page is posted to directly', async () => {
    const h = await harness();
    const p = await page(h, 'https://evil.example/steal');
    await h.call('POST', '/sign-in/otp/request', { body: { identifier: 'you@example.com' } });
    const r = await h.call('POST', '/sign-in/otp/complete', { body: { identifier: 'you@example.com', code: h.mail.lastCode('you@example.com'), challenge: p.challenge, state: p.state, redirect: p.redirect } });
    expect(r.status).toBe(400);
  });
});

describe('sessions', () => {
  it('refuses no token and a bad one with 401 in the client’s error shape, signs out, and revokes', async () => {
    const h = await harness();
    const none = await h.call('GET', '/v1/account');
    expect(none.status).toBe(401);
    expect(none.json).toEqual({ error: { code: 'unauthorized', message: expect.any(String) } });
    expect((await h.call('GET', '/v1/account', { token: 'cs_nope' })).status).toBe(401);
    const token = await h.signIn('you@example.com');
    expect((await h.call('GET', '/v1/account', { token })).status).toBe(200);
    expect((await h.call('POST', '/v1/auth/signout', { token, body: {} })).json).toEqual({ ok: true });
    expect((await h.call('GET', '/v1/account', { token })).status).toBe(401);
  });

  it('ends a session after 90 days', async () => {
    const h = await harness();
    const token = await h.signIn('you@example.com');
    h.advance(91 * 86_400_000);
    expect((await h.call('GET', '/v1/account', { token })).status).toBe(401);
  });

  it('refuses a suspended account', async () => {
    const h = await harness();
    const token = await h.signIn('you@example.com');
    const acc = (await h.call('GET', '/v1/account', { token })).json;
    await h.ctx.repo.accounts.update(acc.id, { suspended: true });
    expect((await h.call('GET', '/v1/account', { token })).json.error.code).toBe('suspended');
  });
});

describe('rate limiting', () => {
  it('answers 429 with Retry-After past the per-address limit', async () => {
    const h = await harness({ RATE_LIMIT_IP_PER_MIN: '5' });
    for (let i = 0; i < 5; i++) expect((await h.call('GET', '/v1/billing/catalog')).status).toBe(200);
    const r = await h.call('GET', '/v1/billing/catalog');
    expect(r.status).toBe(429);
    expect(r.json.error.code).toBe('rate_limited');
    expect(Number(r.res.headers.get('retry-after'))).toBeGreaterThan(0);
  });
});

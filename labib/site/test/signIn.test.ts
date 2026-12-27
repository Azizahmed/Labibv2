/** Signing in on the website: an email and its code, each answer told apart, and no password anywhere on a customer's page. */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { askSignInCode, SIGN_IN_WORDS, signInWithCode } from '../lib/signIn';

const calls: { url: string; body: unknown }[] = [];
const answer = (status: number, body: unknown) => { vi.stubGlobal('fetch', async (url: string, init: RequestInit) => { calls.push({ url, body: JSON.parse(String(init.body)) }); return new Response(JSON.stringify(body), { status }); }); };
const refuse = (status: number, code: string, more: object = {}) => answer(status, { error: { code, message: 'x', ...more } });
afterEach(() => { vi.unstubAllGlobals(); calls.length = 0; });

describe('signing in on the website', () => {
  it('asks for a code, and says what went wrong and how long to wait', async () => {
    answer(200, { sent: true, ttlSeconds: 600 });
    expect(await askSignInCode('sara@example.com', 'ar')).toEqual({ sent: true });
    expect(calls[0]).toMatchObject({ body: { identifier: 'sara@example.com', locale: 'ar' } });
    expect(calls[0]!.url).toMatch(/\/v1\/auth\/otp\/request$/);
    refuse(429, 'rate_limited', { retryAfter: 12 });
    expect(await askSignInCode('a@b.co', 'ar')).toEqual({ sent: false, said: 'recent', wait: 12 });
    refuse(429, 'rate_limited', { retryAfter: 600 });
    expect(await askSignInCode('a@b.co', 'ar')).toEqual({ sent: false, said: 'rate', wait: 600 });
    refuse(502, 'provider_error');
    expect(await askSignInCode('a@b.co', 'ar')).toEqual({ sent: false, said: 'send', wait: 30 });
    refuse(400, 'invalid_request');
    expect(await askSignInCode('a@b', 'ar')).toEqual({ sent: false, said: 'email' });
    vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch'); });
    expect(await askSignInCode('a@b.co', 'ar')).toEqual({ sent: false, said: 'unreachable' });
    vi.stubGlobal('navigator', { onLine: false });
    expect(await askSignInCode('a@b.co', 'ar')).toEqual({ sent: false, said: 'offline' });
  });

  it('takes the code for a session, and tells a wrong code, an old one, a closed door and a suspended account apart', async () => {
    answer(200, { token: 'tok' });
    expect(await signInWithCode('sara@example.com', '123456')).toEqual({ token: 'tok' });
    expect(calls[0]).toMatchObject({ body: { identifier: 'sara@example.com', code: '123456', device: { platform: 'web' } } });
    for (const reason of ['code', 'expired']) { refuse(400, 'invalid_request', { reason }); expect(await signInWithCode('a@b.co', '123456')).toEqual({ token: null, said: reason }); }
    refuse(403, 'signups_closed');
    expect(await signInWithCode('a@b.co', '123456')).toEqual({ token: null, said: 'closed' });
    refuse(403, 'suspended');
    expect(await signInWithCode('a@b.co', '123456')).toEqual({ token: null, said: 'stopped' });
  });

  it('has every line in both languages, Arabic without tanween marks', () => {
    const { ar, en } = SIGN_IN_WORDS;
    expect(Object.keys(ar)).toEqual(Object.keys(en));
    expect(Object.keys(ar.said)).toEqual(Object.keys(en.said));
    for (const line of [...Object.values(ar), ...Object.values(ar.said)]) if (typeof line === 'string') { expect(line).toMatch(/[؀-ۿ]/); expect(line).not.toMatch(/[ً-ٍ]/); }
  });

  it('has no password field on the account page', () => {
    for (const f of ['components/pages/AccountPortal.tsx', 'components/AccountParts.tsx', 'components/SignIn.tsx', 'components/VerifyEmail.tsx']) {
      const src = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
      expect(src, f).not.toMatch(/type="password"|auth\/password|account\/password|reset-password/);
    }
  });
});

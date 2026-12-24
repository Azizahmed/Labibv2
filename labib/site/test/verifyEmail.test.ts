/** The subscriber's page confirms the account's email: what shows for each server, and each answer to a code. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { codeDigits } from '../lib/signIn';
import { askCode, confirmCode, EMAIL_WORDS, emailStatus } from '../lib/verifyEmail';

const calls: { url: string; init: RequestInit }[] = [];
const answer = (status: number, body: unknown) => {
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response(JSON.stringify(body), { status }); });
};
const refuse = (status: number, reason?: string, retryAfter?: number) => answer(status, { error: { code: status === 429 ? 'rate_limited' : 'invalid_request', message: 'x', ...(reason ? { reason } : {}), ...(retryAfter ? { retryAfter } : {}) } });
afterEach(() => { vi.unstubAllGlobals(); calls.length = 0; });

describe('the email on the account page', () => {
  it('says Verified or Not verified, and nothing for a server that doesn’t say or can’t send a code', () => {
    expect(emailStatus({ email: 'a@b.co', emailVerified: true })).toBe('verified');
    expect(emailStatus({ email: 'a@b.co', emailVerified: false, confirmEmail: { password: true } })).toBe('unverified');
    expect(emailStatus({ email: 'a@b.co', emailVerified: false })).toBeNull();
    expect(emailStatus({ email: 'a@b.co' })).toBeNull();
  });

  it('asks for a code as the signed-in person, and says when another may be asked for', async () => {
    answer(200, { sent: true, emailVerified: false, ttlSeconds: 600, waitSeconds: 30, password: true });
    expect(await askCode('tok', 'ar')).toEqual({ said: 'sent', wait: 30 });
    expect(calls[0]!.url).toMatch(/\/v1\/account\/verify-email\/request$/);
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe('Bearer tok');
    answer(200, { sent: false, emailVerified: true });
    expect(await askCode('tok', 'ar')).toEqual({ said: 'verified' });
    refuse(429, undefined, 12);
    expect(await askCode('tok', 'ar')).toEqual({ said: 'wait', wait: 12 });
    refuse(400, 'undeliverable');
    expect(await askCode('tok', 'ar')).toEqual({ said: 'undeliverable' });
    refuse(502);
    expect(await askCode('tok', 'ar')).toEqual({ said: 'failed' });
  });

  it('confirms with the code alone, and tells a wrong code from an old one', async () => {
    const plain = { email: 'a@b.co', confirmEmail: { password: false } };
    answer(200, { id: 'acc_1' });
    expect(await confirmCode('tok', plain, '123456')).toBe('verified');
    expect(calls[0]!.url).toMatch(/\/v1\/account\/verify-email$/);
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ code: '123456' });
    for (const r of ['code', 'expired'] as const) { refuse(400, r); expect(await confirmCode('tok', plain, '123456')).toBe(r); }
    refuse(429, undefined, 60);
    expect(await confirmCode('tok', plain, '123456')).toBe('tooMany');
    refuse(401);
    await expect(confirmCode('tok', plain, '123456')).rejects.toMatchObject({ status: 401 });
  });

  it('signs in by the code where the account has a password, so whoever set it is out, and never asks for it', async () => {
    const claimed = { email: 'a@b.co', confirmEmail: { password: true } };
    answer(200, { token: 'fresh' });
    expect(await confirmCode('tok', claimed, '123456')).toEqual({ token: 'fresh' });
    expect(calls[0]!.url).toMatch(/\/v1\/auth\/otp\/verify$/);
    expect(JSON.parse(String(calls[0]!.init.body))).toMatchObject({ identifier: 'a@b.co', code: '123456' });
    for (const r of ['code', 'expired'] as const) { refuse(400, r); expect(await confirmCode('tok', claimed, '123456')).toBe(r); }
  });

  it('takes a code in Arabic digits, and says everything in both languages', () => {
    expect(codeDigits('١٢٣ ٤٥٦')).toBe('123456');
    expect(codeDigits('12-34-567')).toBe('123456');
    expect(Object.keys(EMAIL_WORDS.ar.said)).toEqual(Object.keys(EMAIL_WORDS.en.said));
    for (const line of [...Object.values(EMAIL_WORDS.ar.said), EMAIL_WORDS.ar.why, EMAIL_WORDS.ar.others, EMAIL_WORDS.ar.title]) { expect(line).toMatch(/[؀-ۿ]/); expect(line).not.toMatch(/[ً-ٍ]/); }
    expect(EMAIL_WORDS.en.in(12)).toBe('Another code in 12 s');
    expect(EMAIL_WORDS.en.in(600)).toBe('Another code in 10 min');
  });
});

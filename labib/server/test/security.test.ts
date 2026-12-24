import { EXTENSION } from '@labib/brand';
import { describe, expect, it, vi } from 'vitest';
import { loadConfig, redirectMatches } from '../src/config';
import { backendTokenFor, readBackendToken } from '../src/context';
import { DevMessenger, maskAddress } from '../src/adapters/messaging';
import { createApp } from '../src/http/app';
import { clientAddress } from '../src/http/clientip';
import { safeNext } from '../src/http/next';
import { harness } from './helpers';

const PROD = {
  NODE_ENV: 'production', DATABASE_URL: 'postgres://x', SERVER_SECRET: 's'.repeat(40), CONNECT_TICKET_SECRET_HEX: 'a'.repeat(64), PAYMENT_PROVIDER: 'edfapay', EDFAPAY_API_KEY: 'k',
  EDFAPAY_WEBHOOK_SECRET: 'w', COMPUTE_PROVIDER: 'cranl', CRANL_API_KEY: 'c', OTP_SENDER: 'none', EMAIL_API_KEY: 'e',
};

describe('sign-in return addresses', () => {
  it('production allows only labib://cloud/signed-in and Labib in Chrome, and refuses to start with exp:// or appubot://', () => {
    expect(loadConfig(PROD).allowedRedirects).toEqual(['labib://cloud/signed-in', EXTENSION.redirect]);
    expect(() => loadConfig({ ...PROD, ALLOWED_REDIRECTS: 'labib://cloud/signed-in,exp://192.168.1.5:8081/--/cloud/signed-in' })).toThrow(/exp:\/\/.*development only/);
    expect(() => loadConfig({ ...PROD, ALLOWED_REDIRECTS: 'appubot://cloud/signed-in' })).toThrow(/AppuBot/);
  });

  it('outside production, exp:// only with an exact host, and only that host', () => {
    expect(() => loadConfig({ MEMORY_DB: '1', ALLOWED_REDIRECTS: 'exp://' })).toThrow(/exact host/);
    const c = loadConfig({ MEMORY_DB: '1', ALLOWED_REDIRECTS: 'labib://cloud/signed-in,exp://192.168.1.5:8081/--/cloud/signed-in' });
    const ok = (r: string) => redirectMatches(c.allowedRedirects, r);
    expect(ok('exp://192.168.1.5:8081/--/cloud/signed-in')).toBe(true);
    expect(ok('exp://192.168.1.5:8081/--/cloud/signed-in?x=1')).toBe(true);
    expect(ok('exp://192.168.1.5.evil.example:8081/--/cloud/signed-in')).toBe(false);
    expect(ok('exp://192.168.1.5:8082/--/cloud/signed-in')).toBe(false);
    expect(ok('exp://evil.example/--/cloud/signed-in')).toBe(false);
    expect(ok('exp://192.168.1.5:8081/--/other')).toBe(false);
  });

  it('matches the app link exactly, a query after it at most', () => {
    const a = ['labib://cloud/signed-in'];
    expect(redirectMatches(a, 'labib://cloud/signed-in')).toBe(true);
    expect(redirectMatches(a, 'labib://cloud/signed-in?from=web')).toBe(true);
    expect(redirectMatches(a, 'labib://cloud/signed-in.evil')).toBe(false);
    expect(redirectMatches(a, 'labib://cloud/signed-in/../x')).toBe(false);
    expect(redirectMatches(a, 'labib://cloud/signed-in?\nx')).toBe(false);
    expect(redirectMatches(a, 'appubot://cloud/signed-in')).toBe(false);
  });
});

describe('the server secret', () => {
  it('production refuses to start without one', () => {
    const { SERVER_SECRET: _, ...noSecret } = PROD;
    expect(() => loadConfig(noSecret)).toThrow(/SERVER_SECRET is required/);
  });

  it('outside production, a random one for the process (never a fixed string), with one warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const a = loadConfig({ MEMORY_DB: '1' });
      const b = loadConfig({ MEMORY_DB: '1' });
      expect(a.serverSecret).toBe(b.serverSecret);
      expect(a.serverSecret.length).toBeGreaterThanOrEqual(32);
      expect(a.serverSecret).not.toMatch(/dev-only/);
      expect(warn.mock.calls.length).toBeLessThanOrEqual(1);
      expect(loadConfig({ MEMORY_DB: '1', SERVER_SECRET: 'x'.repeat(32) }).serverSecret).toBe('x'.repeat(32));
    } finally { warn.mockRestore(); }
  });

  it('a backend token checks out only with its own mac', async () => {
    const h = await harness();
    const t = backendTokenFor(h.ctx, 'cmp_1');
    expect(readBackendToken(h.ctx, t)).toEqual({ id: 'cmp_1', gen: 0 });
    expect(readBackendToken(h.ctx, t.replace(/.$/, (c) => (c === '0' ? '1' : '0')))).toBeNull();
    expect(readBackendToken(h.ctx, t.replace('cmp_1', 'cmp_2'))).toBeNull();
    // the one a move gives says which move, and can't be made from another's
    const moved = backendTokenFor(h.ctx, 'cmp_1', 2);
    expect(readBackendToken(h.ctx, moved)).toEqual({ id: 'cmp_1', gen: 2 });
    expect(readBackendToken(h.ctx, moved.replace('~2', '~3'))).toBeNull();
    expect(readBackendToken(h.ctx, moved.replace('~2', ''))).toBeNull();
    expect(readBackendToken(h.ctx, t.replace('cmp_1', 'cmp_1~1'))).toBeNull();
  });
});

describe('the client address', () => {
  it('reads X-Forwarded-For from the right, as many entries as there are trusted proxies', () => {
    // the client wrote "6.6.6.6"; the one proxy appended the real address
    expect(clientAddress('6.6.6.6, 203.0.113.7', '10.0.0.2', 1)).toBe('203.0.113.7');
    expect(clientAddress('6.6.6.6, 203.0.113.7, 10.0.0.9', '10.0.0.2', 2)).toBe('203.0.113.7');
    expect(clientAddress('203.0.113.7', '10.0.0.2', 3)).toBe('203.0.113.7');
    // no proxy trusted: the header is the client's to forge, so the socket counts
    expect(clientAddress('6.6.6.6', '::ffff:198.51.100.4', 0)).toBe('198.51.100.4');
    expect(clientAddress(undefined, '10.0.0.2', 1)).toBe('10.0.0.2');
  });

  it('TRUST_PROXY is a number of proxies (1 in production)', () => {
    expect(loadConfig(PROD).trustProxy).toBe(1);
    expect(loadConfig({ MEMORY_DB: '1' }).trustProxy).toBe(0);
    expect(loadConfig({ MEMORY_DB: '1', TRUST_PROXY: '2' }).trustProxy).toBe(2);
    expect(loadConfig({ MEMORY_DB: '1', TRUST_PROXY: 'true' }).trustProxy).toBe(1);
    expect(loadConfig({ ...PROD, TRUST_PROXY: 'false' }).trustProxy).toBe(0);
  });

  it('a forged X-Forwarded-For doesn’t get round the sign-in limit', async () => {
    const h = await harness();
    // behind one proxy, as on CranL
    const app = createApp(h.services, { trustProxy: 1 });
    const statuses: number[] = [];
    for (let i = 0; i < 35; i++) {
      // a fresh made-up address on the left each time; the proxy's entry on the right stays the same
      const r = await app.request('/v1/auth/otp/verify', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `6.6.6.${i}, 203.0.113.7` },
        body: JSON.stringify({ identifier: 'a@example.com', code: '000000', device: { name: 'x', platform: 'web' } }),
      });
      statuses.push(r.status);
    }
    expect(statuses.slice(0, 30).every((s) => s === 400)).toBe(true);
    expect(statuses.slice(30)).toEqual([429, 429, 429, 429, 429]);
  });
});

describe('the web sign-in’s next page', () => {
  it('stays a path on this server', () => {
    expect(safeNext('/account/teams/t_1')).toBe('/account/teams/t_1');
    expect(safeNext('/account?x=1#y')).toBe('/account?x=1#y');
    for (const bad of ['//evil.com', '/\\evil.com', '/\\/evil.com', '\\\\evil.com', 'https://evil.com', 'javascript:alert(1)', '/%2fevil.com', '/%5Cevil.com', '/acc\tount', '/a\nb', '/a\\b', '', 'account']) {
      expect(safeNext(bad), JSON.stringify(bad)).toBe('/account');
    }
    expect(safeNext(undefined)).toBe('/account');
  });

  it('the sign-in page and its completion both refuse /\\evil.com', async () => {
    const h = await harness();
    const page = await h.call('GET', `/sign-in?next=${encodeURIComponent('/\\evil.com')}&lang=en`);
    expect(page.status).toBe(200);
    expect(page.json).not.toContain('evil.com');
    expect(page.json).toContain('"next":"/account"');
    await h.call('POST', '/sign-in/otp/request', { body: { identifier: 'you@example.com' } });
    const done = await h.call('POST', '/sign-in/otp/complete', { body: { identifier: 'you@example.com', code: h.mail.lastCode('you@example.com'), next: '/\\evil.com' } });
    expect(done.json.redirectUrl).toBe('/account');
  });
});

describe('personal data in logs', () => {
  it('the dev sender logs the code but not the address', async () => {
    const lines: string[] = [];
    const m = new DevMessenger((l) => lines.push(l));
    await m.sendOtp({ channel: 'email', to: 'someone@example.com', code: '123456', ttlMinutes: 10 });
    await m.sendOtp({ channel: 'sms', to: '+966501234567', code: '654321', ttlMinutes: 10 });
    await m.sendInvite({ to: 'bob@example.com', teamName: 'Acme', invitedBy: 'alice@example.com', link: 'https://x.test/invite?token=t', ttlDays: 14 });
    expect(lines.join('\n')).not.toMatch(/someone@|501234567|bob@|alice@|Acme/);
    expect(lines[0]).toContain('123456');
    expect(maskAddress('someone@example.com')).toBe('s…@example.com');
  });

  it('the test checkout logs the account id, not its email', async () => {
    const h = await harness({ TEST_CHECKOUT_EMAILS: 'payer@example.com' });
    const token = await h.signIn('payer@example.com');
    const co = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } });
    const order = co.json.sessionId as string;
    const page = await h.call('GET', `/test-checkout/${order}?lang=en`);
    const tok = /name="token" value="([^"]+)"/.exec(page.json)?.[1];
    expect(tok).toBeTruthy();
    await h.app.request(`/test-checkout/${order}`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: `token=${tok}&result=approve` });
    expect(h.logs.some((l) => l.startsWith('test checkout:'))).toBe(true);
    expect(h.logs.join('\n')).not.toContain('payer@example.com');
  });
});

describe('join and invite links', () => {
  it('JOIN_URL moves them; unset they are on this server', () => {
    expect(loadConfig({ MEMORY_DB: '1', PUBLIC_URL: 'https://api.test' }).joinUrl).toBe('https://api.test');
    expect(loadConfig({ MEMORY_DB: '1', PUBLIC_URL: 'https://api.test', JOIN_URL: 'https://labib.bot/' }).joinUrl).toBe('https://labib.bot');
  });
});

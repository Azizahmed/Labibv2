import { describe, expect, it } from 'vitest';
import { EXTENSION } from '@labib/brand';
import { FAVICON_SVG } from '../src/http/look';
import { loadConfig } from '../src/config';
import { harness, subscribe } from './helpers';

describe('the web pages', () => {
  it('sends checkout back to the app through a page, in the language asked', async () => {
    const h = await harness();
    const ok = await h.call('GET', '/checkout/return?order=ord_1&status=success', { headers: { 'accept-language': 'ar' } });
    expect(ok.status).toBe(200);
    expect(ok.json).toContain('labib://cloud/checkout-done?status=success&amp;order=ord_1');
    // an order it doesn't know as paid isn't called received
    expect(ok.json).toContain('بانتظار تأكيد خدمة الدفع');
    expect(ok.json).not.toContain('وصلت الدفعة');
    const no = await h.call('GET', '/checkout/return?order=ord_1&status=failure&lang=en');
    expect(no.json).toContain('labib://cloud/checkout-done?status=failure');
    expect(no.json).toContain('Nothing was charged');
    // anything but "success" is a failure: nobody gets a success page by guessing
    expect((await h.call('GET', '/checkout/return?status=maybe&lang=en')).json).toContain('status=failure');
  });

  it('shows the invite page with a link into the app, and refuses a junk token', async () => {
    const h = await harness();
    const t = 'invtok_' + 'a'.repeat(30);
    const r = await h.call('GET', `/invite?token=${t}&lang=en`);
    expect(r.status).toBe(200);
    expect(r.json).toContain(`labib://cloud/invite?token=${t}`);
    expect((await h.call('GET', '/invite?token=short')).status).toBe(400);
  });

  it('shows a join link with a button into the app, the code filled in, and the code to type, in both languages', async () => {
    const h = await harness();
    const en = await h.call('GET', '/j/k7qfm2xr?lang=en');
    expect(en.status).toBe(200);
    expect(en.json).toContain('href="labib://cloud/join?code=K7QF-M2XR"');
    expect(en.json).toContain('Open Labib on your computer with this button, and the code is filled in for you.');
    expect(en.json).toContain('Or choose Join a workspace in Labib and type this code:');
    expect(en.json).toContain('<p class="big" dir="ltr"><bdi>K7QF-M2XR</bdi></p>');
    const ar = await h.call('GET', '/j/K7QF-M2XR', { headers: { 'accept-language': 'ar' } });
    expect(ar.json).toContain('dir="rtl"');
    expect(ar.json).toContain('أو اختر «الانضمام إلى مساحة عمل» في لبيب واكتب هذا الرمز:');
    expect(ar.json).toContain('href="labib://cloud/join?code=K7QF-M2XR"');
    expect((await h.call('GET', '/j/short')).status).toBe(400);
  });

  it('shows Labib\'s mark, the app icon, on the sign-in page in both languages, inline and as the tab\'s icon', async () => {
    const h = await harness();
    for (const lang of ['en', 'ar'] as const) {
      const r = await h.call('GET', `/sign-in?lang=${lang}`);
      expect(r.status).toBe(200);
      const page = r.json as string;
      // the mark drawn as shapes, so its eyes move; decorative (the heading names Labib)
      expect(page).toMatch(/<main><div class="top"><svg class="mark" id="face"[^>]* data-eyes="open" aria-hidden="true"[^>]*>/);
      // the tab's icon is the same mark, turned over in a dark browser
      expect(FAVICON_SVG).toMatch(/^<svg [\s\S]*prefers-color-scheme:dark/);
      expect(page).toContain(`<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,${encodeURIComponent(FAVICON_SVG)}">`);
      expect(page).toContain(lang === 'ar' ? 'تسجيل الدخول إلى لبيب' : 'Sign in to Labib');
      // the icon loads nothing: only data: pictures are allowed
      expect(r.res.headers.get('content-security-policy')).toContain("default-src 'none'; img-src data:; font-src 'self';");
    }
  });

  it('escapes everything it prints and sends a strict content security policy', async () => {
    const h = await harness();
    const evil = '"><script>alert(1)</script>';
    const r = await h.call('GET', `/checkout/return?order=${encodeURIComponent(evil)}&status=success&lang=en`);
    expect(r.json).not.toContain('<script>alert(1)</script>');
    const csp = r.res.headers.get('content-security-policy')!;
    expect(csp).toMatch(/script-src 'nonce-[\w-]+'/);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(r.res.headers.get('cache-control')).toBe('no-store');
  });

  it('keeps the account page for a signed-in browser, and a portal link opens it once the signature checks out', async () => {
    const h = await harness();
    const anon = await h.call('GET', '/account');
    expect(anon.status).toBe(302);
    expect(anon.res.headers.get('location')).toContain('/sign-in?next=%2Faccount');
    expect((await h.call('GET', '/portal?t=garbage')).status).toBe(400);
    const { token } = await subscribe(h);
    const p = (await h.call('POST', '/v1/billing/portal', { token, body: {} })).json.url as string;
    const [body, sig] = decodeURIComponent(p.split('?t=')[1]!).split('.');
    expect((await h.call('GET', `/portal?t=${encodeURIComponent(`${body}.${sig!.replace(/.$/, (c) => (c === '0' ? '1' : '0'))}`)}`)).status).toBe(400);
    expect((await h.call('GET', p.replace('https://api.test', ''))).status).toBe(302);
    // the app says its language: the page the link leads to is in it, whatever the browser's own is
    const said = await h.app.request(`${p.replace('https://api.test', '')}&lang=ar`, { headers: { accept: 'text/html', 'accept-language': 'en' } });
    const cookie = said.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    // (the plan is on the website now: test/sitePlan.test.ts)
    expect([said.status, said.headers.get('location')]).toEqual([302, expect.stringMatching(/^https:\/\/web\.test\/account\/#plan&t=/)]);
    const page = await h.app.request('/account', { headers: { cookie, accept: 'text/html', 'accept-language': 'en' } });
    expect(await page.text()).toContain('<html lang="ar"');
    // it lapses after a day
    h.advance(25 * 3_600_000);
    expect((await h.call('GET', p.replace('https://api.test', ''))).status).toBe(400);
  });

  it('web sign-in sets an HttpOnly session cookie and returns to the page asked for, never to another site', async () => {
    const h = await harness();
    await h.call('POST', '/sign-in/otp/request', { body: { identifier: 'web@example.com' } });
    const r = await h.call('POST', '/sign-in/otp/complete', { body: { identifier: 'web@example.com', code: h.mail.lastCode('web@example.com'), next: '//evil.example' } });
    expect(r.json.redirectUrl).toBe('/account');
    expect(r.res.headers.get('set-cookie')).toMatch(/__Host-labib_web=cs_[^;]+; .*HttpOnly/i);
    const cookie = r.res.headers.get('set-cookie')!.split(';')[0]!;
    const page = await h.call('GET', '/account', { headers: { cookie, 'accept-language': 'ar' } });
    expect(page.status).toBe(200);
    expect(page.json).toContain('الحساب');
  });
});

describe('configuration', () => {
  it('refuses to start in production on development settings or without secrets', () => {
    expect(() => loadConfig({ NODE_ENV: 'production', MEMORY_DB: '1' })).toThrow(/SERVER_SECRET is required/);
    expect(() => loadConfig({ NODE_ENV: 'production', MEMORY_DB: '1' })).toThrow(/PAYMENT_PROVIDER=fake/);
    expect(() => loadConfig({ NODE_ENV: 'production', MEMORY_DB: '1', OTP_SENDER: 'dev' })).toThrow(/OTP_SENDER=dev/);
    expect(() => loadConfig({ NODE_ENV: 'production', MEMORY_DB: '1' })).toThrow(/EMAIL_API_KEY is required/);
    expect(() => loadConfig({ PAYMENT_PROVIDER: 'edfapay', MEMORY_DB: '1' })).toThrow(/EDFAPAY_API_KEY/);
    expect(() => loadConfig({ COMPUTE_PROVIDER: 'cranl', MEMORY_DB: '1' })).toThrow(/CRANL_API_KEY/);
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
  });

  it('takes the domain from labib/packages/brand and the secrets from the environment', () => {
    const c = loadConfig({ MEMORY_DB: '1' });
    expect(c.publicUrl).toBe('https://run.labib.bot');
    expect(c.webUrl).toBe('https://labib.bot');
    expect(c.APP_SCHEME).toBe('labib');
    expect(c.allowedRedirects).toEqual(['labib://cloud/signed-in', EXTENSION.redirect]);
    expect(c.joinUrl).toBe('https://run.labib.bot');
    const p = loadConfig({
      NODE_ENV: 'production', DATABASE_URL: 'postgres://x', SERVER_SECRET: 's'.repeat(40), CONNECT_TICKET_SECRET_HEX: 'a'.repeat(64), PAYMENT_PROVIDER: 'edfapay', EDFAPAY_API_KEY: 'k',
      EDFAPAY_WEBHOOK_SECRET: 'w', COMPUTE_PROVIDER: 'cranl', CRANL_API_KEY: 'c', OTP_SENDER: 'none', EMAIL_API_KEY: 'e',
    });
    expect(p.production).toBe(true);
    expect(p.EDFAPAY_BASE_URL).toBe('https://app-api.edfapay.com');
    expect(p.CRANL_BASE_URL).toBe('https://app.cranl.com/api/v1');
  });
});

// The web version at /app (docs/HOME-DESIGN.md, "The web"): the page and its files, the API for it (the session cookie,
// only for the app's own requests), and what it shares its origin with (the account pages, the operators' panel).
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { harness, subscribe, type Harness } from './helpers';

const dir = mkdtempSync(join(tmpdir(), 'labib-web-'));
mkdirSync(join(dir, 'web', 'assets'), { recursive: true });
writeFileSync(join(dir, 'web.html'), '<!doctype html><title>Labib</title><script type="module" src="/app/web/assets/main-abc.js"></script>');
writeFileSync(join(dir, 'web', 'assets', 'main-abc.js'), 'console.log(1);\n'.repeat(200));
writeFileSync(join(dir, 'web', 'assets', 'ort-abc.wasm'), Buffer.from([0, 97, 115, 109]));
writeFileSync(join(dir, 'secret.txt'), 'not for anyone');
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const ORIGIN = 'https://api.test'; // the harness's PUBLIC_URL
/** what a browser sends for the app's own request (a same-origin fetch POST or a cross-origin one carries Origin) */
const fromApp = (cookie: string, more: Record<string, string> = {}) => ({ cookie, 'x-labib-web': '1', origin: ORIGIN, ...more });
const web = (env: Record<string, string> = {}) => harness({ WEB_APP_DIR: dir, ...env });

/** sign in on the web's own page: the session cookie a browser would keep */
async function webSignIn(h: Harness, email: string, next?: string): Promise<{ cookie: string; to: string }> {
  h.advance(60_000); // one code per address each 30 s
  await h.call('POST', '/sign-in/otp/request', { body: { identifier: email } });
  const r = await h.call('POST', '/sign-in/otp/complete', { body: { identifier: email, code: h.mail.lastCode(email), ...(next ? { next } : {}) } });
  expect(r.status).toBe(200);
  return { cookie: r.res.headers.get('set-cookie')!.split(';')[0]!, to: r.json.redirectUrl as string };
}

describe('the web app: its page and files', () => {
  it('serves the page at /app and /app/, never cached, and at the return addresses of iMessage and the apps', async () => {
    const h = await web();
    for (const path of ['/app', '/app/', '/app?app=telegram', '/app/imessage/signed-in?code=x&state=y', '/app/apps/signed-in?code=x&state=y']) {
      const r = await h.call('GET', path);
      expect(r.status, path).toBe(200);
      expect(r.res.headers.get('content-type')).toContain('text/html');
      expect(r.res.headers.get('cache-control')).toBe('no-cache');
      expect(r.json).toContain('/app/web/assets/main-abc.js');
    }
  });

  it('hands an app’s sign-in to the Labib app on that device, in the person’s language, and nothing that isn’t one', async () => {
    const h = await web();
    const state = 'a'.repeat(32);
    const page = await h.call('GET', `/apps/signed-in?code=ab.c-1&state=${state}`, { headers: { 'accept-language': 'ar' } });
    expect(page.status).toBe(200);
    expect(page.res.headers.get('cache-control')).toBe('no-store');
    expect(page.json).toContain('خطوة أخيرة');
    expect(page.json).toContain(`labib://apps/signed-in?code=ab.c-1&amp;state=${state}`);
    const no = await h.call('GET', `/apps/signed-in?error=access_denied&state=${state}`);
    expect(no.json).toContain('Not connected');
    expect(no.json).toContain('labib://apps/signed-in?error=access_denied');
    const odd = await h.call('GET', '/apps/signed-in?code=%3Cscript%3Ealert(1)%3C/script%3E&state=x');
    expect(odd.json).not.toContain('alert(1)');
    expect(odd.json).toContain('error=refused');
  });

  it('serves its files with their types, cached for good', async () => {
    const h = await web();
    const js = await h.call('GET', '/app/web/assets/main-abc.js');
    expect(js.status).toBe(200);
    expect(js.res.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(js.res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(js.res.headers.get('x-content-type-options')).toBe('nosniff');
    const wasm = await h.app.request('/app/web/assets/ort-abc.wasm');
    expect(wasm.headers.get('content-type')).toBe('application/wasm');
    const icon = await h.call('GET', '/app/favicon.svg');
    expect(icon.status).toBe(200);
    expect(icon.res.headers.get('content-type')).toContain('image/svg+xml');
    expect(await (await h.app.request('/app/favicon.svg')).text()).toContain('prefers-color-scheme:dark');
  });

  it('serves nothing but the built files', async () => {
    const h = await web();
    for (const path of ['/app/web/assets/nope.js', '/app/web/assets/..%2F..%2Fsecret.txt', '/app/web/assets/..%5C..%5Csecret.txt', '/app/web/assets/%2E%2E', '/app/web/secret.txt', '/app/web.html', '/app/secret.txt']) {
      const r = await h.call('GET', path);
      expect(r.status, path).toBe(404);
      expect(JSON.stringify(r.json)).not.toContain('not for anyone');
    }
  });

  it('says so plainly, in either language, where the files were never built', async () => {
    const h = await harness({ WEB_APP_DIR: join(dir, 'nothing-here') });
    const en = await h.call('GET', '/app', { headers: { 'accept-language': 'en' } });
    expect(en.status).toBe(503);
    expect(en.json).toContain('The web version isn’t available here');
    const ar = await h.call('GET', '/app/', { headers: { 'accept-language': 'ar' } });
    expect(ar.json).toContain('dir="rtl"');
    expect(ar.json).toContain('نسخة الويب');
    expect((await h.call('GET', '/app/web/assets/main-abc.js')).status).toBe(404);
  });

  it('gives the page a strict policy of its own', async () => {
    const h = await web();
    const csp = (await h.call('GET', '/app')).res.headers.get('content-security-policy')!;
    const of = (name: string) => csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `))?.slice(name.length + 1);
    expect(of('default-src')).toBe("'none'");
    expect(of('script-src')).toBe("'self' 'wasm-unsafe-eval'");
    expect(of('connect-src')).toBe("'self' blob: data: https://*.c.labib.bot wss://*.c.labib.bot https://raw.githubusercontent.com");
    expect(of('frame-src')).toBe('blob: https://*.c.labib.bot');
    for (const d of ['frame-ancestors', 'object-src', 'base-uri', 'form-action']) expect(of(d), d).toBe("'none'");
    // CranL's sandboxes only when computers are made there
    const cranl = await web({ COMPUTE_PROVIDER: 'cranl', CRANL_API_KEY: 'k' });
    expect((await cranl.call('GET', '/app')).res.headers.get('content-security-policy')).toContain('wss://*.sandbox.cranl.net');
  });
});

describe('the web app: its API', () => {
  it('is the v1 API for the signed-in cookie, when the request is the app’s own', async () => {
    const h = await web();
    const { cookie } = await webSignIn(h, 'web@example.com');
    const post = await h.call('GET', '/app/v1/overview', { headers: fromApp(cookie) });
    expect(post.status).toBe(200);
    expect(post.json.account.email).toBe('web@example.com');
    // a same-origin GET carries no Origin: the browser says where it came from instead
    const get = await h.call('GET', '/app/v1/overview', { headers: { cookie, 'x-labib-web': '1', 'sec-fetch-site': 'same-origin' } });
    expect(get.status).toBe(200);
    expect(get.res.headers.get('cache-control')).toBe('no-store');
  });

  it('refuses the cookie without the app’s header', async () => {
    const h = await web();
    const { cookie } = await webSignIn(h, 'web@example.com');
    const r = await h.call('GET', '/app/v1/overview', { headers: { cookie, origin: ORIGIN, 'sec-fetch-site': 'same-origin' } });
    expect(r.status).toBe(403);
    expect(r.json.account).toBeUndefined();
  });

  it('refuses another origin, a same-site neighbour, and a request that says neither', async () => {
    const h = await web();
    const { cookie } = await webSignIn(h, 'web@example.com');
    const get = (headers: Record<string, string>) => h.call('GET', '/app/v1/overview', { headers: { cookie, 'x-labib-web': '1', ...headers } });
    expect((await get({ origin: 'https://evil.example' })).status).toBe(403);
    // a cloud computer's address is the same site, not the same origin
    expect((await get({ origin: 'https://x.c.labib.bot', 'sec-fetch-site': 'same-site' })).status).toBe(403);
    expect((await get({ origin: 'null', 'sec-fetch-site': 'same-origin' })).status).toBe(403);
    expect((await get({ 'sec-fetch-site': 'same-site' })).status).toBe(403);
    expect((await get({})).status).toBe(403);
    // and a POST must name its origin
    expect((await h.call('POST', '/app/v1/computer/start', { body: {}, headers: { cookie, 'x-labib-web': '1', 'sec-fetch-site': 'same-origin' } })).status).toBe(403);
  });

  it('takes the cookie only: no bearer on /app/v1, no cookie on /v1', async () => {
    const h = await web();
    const token = await h.signIn('phone@example.com');
    expect((await h.call('GET', '/app/v1/overview', { headers: { 'x-labib-web': '1', origin: ORIGIN, authorization: `Bearer ${token}` } })).status).toBe(401);
    const { cookie } = await webSignIn(h, 'web@example.com');
    expect((await h.call('GET', '/v1/overview', { headers: fromApp(cookie, { 'sec-fetch-site': 'same-origin' }) })).status).toBe(401);
    // the cookie wins over a token sent beside it
    const both = await h.call('GET', '/app/v1/overview', { headers: fromApp(cookie, { authorization: `Bearer ${token}` }) });
    expect(both.json.account.email).toBe('web@example.com');
  });

  it('keeps the session in a cookie no neighbouring address can set, and drops it on sign-out', async () => {
    const h = await web();
    const { cookie } = await webSignIn(h, 'web@example.com');
    expect(cookie).toMatch(/^__Host-labib_web=/);
    // one planted under the bare name, as a page at another *.labib.bot address could
    expect((await h.call('GET', '/app/v1/overview', { headers: fromApp(cookie.replace('__Host-', '')) })).status).toBe(401);
    const out = await h.app.request('/account/sign-out', { method: 'POST', headers: { cookie, 'sec-fetch-site': 'same-origin' } });
    expect(out.headers.get('set-cookie')).toMatch(/^__Host-labib_web=; Max-Age=0; Path=\/; Secure/);
  });

  it('allows no other site to read it (no CORS)', async () => {
    const h = await web();
    const { cookie } = await webSignIn(h, 'web@example.com');
    for (const origin of [ORIGIN, 'https://labib.bot']) {
      const r = await h.call('GET', '/app/v1/overview', { headers: fromApp(cookie, { origin }) });
      expect(r.res.headers.get('access-control-allow-origin')).toBeNull();
    }
    // the public catalog is open to other sites on /v1 only
    expect((await h.call('GET', '/app/v1/billing/catalog', { headers: fromApp(cookie) })).res.headers.get('access-control-allow-origin')).toBeNull();
    const pre = await h.app.request('/app/v1/overview', { method: 'OPTIONS', headers: { origin: 'https://labib.bot', 'access-control-request-method': 'GET' } });
    expect(pre.status).not.toBe(204);
    expect(pre.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('never reaches the computers’ own routes, the webhooks, the operators’ API or the hosts’ enrolment', async () => {
    const h = await web();
    const { cookie } = await webSignIn(h, 'web@example.com');
    const gets = ['/app/v1/computer/standing', '/app/v1/admin/servers', '/app/v1/admin/overview', '/app/v1/health', '/app/v1/auth/session'];
    const posts = [
      '/app/v1/computer/heartbeat', '/app/v1/computer/runner', '/app/v1/computer/sealed', '/app/v1/connect/ticket', '/app/v1/relay/wake', '/app/v1/runner', '/app/v1/home', '/app/v1/sealed',
      '/app/v1/webhooks/edfapay', '/app/v1/webhooks/cranl', '/app/v1/hosts/enrol', '/app/v1/admin/servers', '/app/v1/auth/token', '/app/v1/auth/password/sign-in',
      '/app/v1/voice/speak', '/app/v1/photos/make', '/app/v1/auth/site', '/app/v1/billing/portal',
    ];
    for (const path of gets) expect((await h.call('GET', path, { headers: fromApp(cookie) })).status, path).toBe(404);
    for (const path of posts) expect((await h.call('POST', path, { body: {}, headers: fromApp(cookie) })).status, path).toBe(404);
  });

  it('says what is left of the photos and minutes, and sells more, coming back to /app', async () => {
    const h = await web({ PHOTO_PROVIDER: 'fake' });
    const { cookie } = await webSignIn(h, 'web@example.com');
    for (const what of ['photos', 'voice']) {
      expect((await h.call('GET', `/app/v1/${what}/allowance`, { headers: fromApp(cookie) })).status, what).toBe(200);
      const r = await h.call('POST', `/app/v1/${what}/checkout`, { body: {}, headers: fromApp(cookie) });
      expect((await h.ctx.repo.payments.get(r.json.sessionId))?.meta.web, what).toBe(true);
    }
  });

  it('does what the window does: the catalog, a checkout that comes back to /app, the computer and its devices', async () => {
    const h = await web();
    const { cookie } = await webSignIn(h, 'web@example.com');
    expect((await h.call('GET', '/app/v1/billing/catalog?v=2', { headers: fromApp(cookie) })).status).toBe(200);
    const co = await h.call('POST', '/app/v1/billing/checkout', { body: { plan: 'starter', interval: 'monthly' }, headers: fromApp(cookie) });
    expect(co.status).toBe(200);
    const sent = h.payments.checkouts.at(-1)!;
    expect(sent.successUrl).toContain('/checkout/return?');
    const back = await h.call('GET', sent.successUrl.slice(ORIGIN.length));
    expect(back.status).toBe(303);
    // its webhook isn't there yet
    expect(back.res.headers.get('location')).toBe('/app?checkout=success&confirming=1');
    const failed = await h.call('GET', sent.failureUrl.slice(ORIGIN.length));
    expect(failed.res.headers.get('location')).toBe('/app?checkout=failure');
    await h.pay(co.json.sessionId);
    expect((await h.call('GET', sent.successUrl.slice(ORIGIN.length))).res.headers.get('location')).toBe('/app?checkout=success');
    await h.work();
    expect((await h.call('GET', '/app/v1/computer', { headers: fromApp(cookie) })).json.state).toBe('running');
    expect((await h.call('GET', '/app/v1/computer/notices?after=0', { headers: fromApp(cookie) })).status).toBe(200);
    expect((await h.call('POST', '/app/v1/computer/start', { body: {}, headers: fromApp(cookie) })).status).toBe(200);
  });

  it('keeps the app’s own checkout page for the desktop and the phone', async () => {
    const h = await web();
    const token = await h.signIn('phone@example.com');
    await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } });
    const back = await h.call('GET', h.payments.checkouts.at(-1)!.successUrl.slice(ORIGIN.length));
    expect(back.status).toBe(200);
    expect(back.json).toContain('labib://cloud/checkout-done?status=success');
  });

  it('counts a request once against the same limits as /v1', async () => {
    const h = await web({ RATE_LIMIT_ACCOUNT_PER_MIN: '3' });
    const { cookie } = await webSignIn(h, 'web@example.com');
    for (let i = 0; i < 3; i++) expect((await h.call('GET', '/app/v1/overview', { headers: fromApp(cookie) })).status).toBe(200);
    expect((await h.call('GET', '/app/v1/overview', { headers: fromApp(cookie) })).status).toBe(429);
    const ip = await web({ RATE_LIMIT_IP_PER_MIN: '4' }); // two for the sign-in itself
    const c = (await webSignIn(ip, 'web@example.com')).cookie;
    expect((await ip.call('GET', '/app/v1/overview', { headers: fromApp(c) })).status).toBe(200);
    expect((await ip.call('GET', '/app/v1/overview', { headers: fromApp(c) })).status).toBe(200);
    expect((await ip.call('GET', '/app/v1/overview', { headers: fromApp(c) })).status).toBe(429);
  });

  it('ends on the server when the person signs out, and keeps the session’s own expiry', async () => {
    const h = await web();
    const { cookie } = await webSignIn(h, 'web@example.com');
    const out = await h.app.request('/account/sign-out', { method: 'POST', headers: { cookie, 'sec-fetch-site': 'same-origin', origin: ORIGIN } });
    expect(out.status).toBe(303);
    expect((await h.call('GET', '/app/v1/overview', { headers: fromApp(cookie) })).status).toBe(401);
    const again = (await webSignIn(h, 'web@example.com')).cookie;
    h.advance(91 * 86_400_000);
    expect((await h.call('GET', '/app/v1/overview', { headers: fromApp(again) })).status).toBe(401);
  });
});

describe('the web app: what it shares its origin with', () => {
  it('lands in the app after sign-in, `?app=` kept, and never leaves this server', async () => {
    const h = await web();
    expect((await webSignIn(h, 'a@example.com', '/app?app=telegram')).to).toBe('/app?app=telegram');
    for (const next of ['https://evil.example/app', '//evil.example/app', '/\\evil.example']) expect((await webSignIn(await web(), 'b@example.com', next)).to).toBe('/account');
    const page = await h.call('GET', `/sign-in?next=${encodeURIComponent('/app?app=telegram')}&lang=en`);
    expect(page.json).toContain('"next":"/app?app=telegram"');
  });

  it('takes the account pages’ forms from their own page only, never from a neighbour on the same site', async () => {
    const h = await web();
    const { token } = await subscribe(h);
    const { cookie } = await webSignIn(h, 'you@example.com');
    const post = (path: string, headers: Record<string, string>) => h.app.request(path, { method: 'POST', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded', ...headers }, body: 'do=cancel' });
    const elsewhere: Record<string, string>[] = [{ 'sec-fetch-site': 'same-site', origin: 'null' }, { 'sec-fetch-site': 'cross-site' }, { origin: 'https://x.c.labib.bot' }];
    for (const headers of elsewhere) {
      expect((await post('/account/subscription', headers)).status).toBe(403);
      expect((await post('/account/sign-out', headers)).status).toBe(403);
    }
    expect((await h.call('GET', '/v1/account', { token })).json.subscription.cancelAtPeriodEnd).toBe(false);
    expect((await h.call('GET', '/account', { headers: { cookie } })).status).toBe(200);
    // the page's own form: this site sends no referrer, so a browser names the origin `null` and says same-origin
    expect((await post('/account/subscription', { 'sec-fetch-site': 'same-origin', origin: 'null' })).status).toBe(303);
    expect((await h.call('GET', '/v1/account', { token })).json.subscription.cancelAtPeriodEnd).toBe(true);
  });
});

import { createPrivateKey, createPublicKey, verify } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { harness, type Harness } from './helpers';

const SEED = Buffer.from(Array.from({ length: 32 }, (_, i) => i));
const PUBLIC = createPublicKey(createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), SEED]), format: 'der', type: 'pkcs8' }));
const KEY = { JADAWEL_LINK_SECRET_HEX: SEED.toString('hex') };
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const query = (over: Record<string, string> = {}) => String(new URLSearchParams({ response_type: 'code', client_id: 'c1', redirect_uri: 'http://127.0.0.1:5377/apps/signed-in', code_challenge: CHALLENGE, code_challenge_method: 'S256', state: 'f'.repeat(32), ...over }));
const authorize = (over: Record<string, string> = {}) => `https://app.jadawl.site/oauth/authorize/?${query(over)}`;
const b64 = (text: string) => Buffer.from(text).toString('base64url');

/** what Jadawel reads: the pass checked with the public key alone */
function read(url: string) {
  const u = new URL(url), at = new URLSearchParams(u.hash.slice(1));
  const [version, payload, signature] = at.get('pass')!.split('.');
  const bytes = Buffer.from(payload!, 'base64url');
  expect(version).toBe('v1');
  expect(verify(null, Buffer.concat([Buffer.from('labib-jadawel-pass-v1\n'), bytes]), PUBLIC, Buffer.from(signature!, 'base64url'))).toBe(true);
  return { page: `${u.origin}${u.pathname}${u.search}`, request: Buffer.from(at.get('request') ?? '', 'base64url').toString(), next: at.get('next'), claims: JSON.parse(bytes.toString()) as Record<string, unknown> };
}
const page = (h: Harness, token: string, url: string, headers: Record<string, string> = {}) => h.call('POST', '/v1/jadawel/page', { token, body: { url }, headers });
/** a browser signed in on the account pages */
async function browser(h: Harness, email: string): Promise<{ cookie: string; accept: string }> {
  const account = (await h.ctx.repo.accounts.find({ email }))[0];
  const { token } = await h.services.auth.createSession(account!, { name: 'Web', platform: 'web' });
  return { cookie: `__Host-labib_web=${token}`, accept: 'text/html' };
}

describe('one account with Jadawel', () => {
  it('says who the person is, for the one sign-in their computer waits on', async () => {
    const h = await harness(KEY);
    const token = await h.signIn('noura@example.com');
    const url = authorize();
    const r = read((await page(h, token, url, { 'x-labib-language': 'en' })).json.url);
    expect(r.page).toBe('https://app.jadawl.site/labib');
    expect(r.request).toBe(query());
    expect(r.claims).toMatchObject({ m: 'noura@example.com', l: 'en', c: CHALLENGE, e: Math.floor((h.now() + 600_000) / 1000) });
    const account = (await h.ctx.repo.accounts.find({ email: 'noura@example.com' }))[0];
    expect(r.claims.s).toBe(account!.id);
    expect(String(r.claims.s)).toMatch(/^[\w-]{8,64}$/);
    // another each time
    expect(read((await page(h, token, url)).json.url).claims.i).not.toBe(r.claims.i);
    expect(h.logs.join('\n')).not.toContain('v1.');
  });

  it('never for a request that goes elsewhere, a computer, or an email nobody confirmed', async () => {
    const h = await harness(KEY);
    const token = await h.signIn('noura@example.com');
    expect((await page(h, token, authorize({ redirect_uri: 'https://api.test/apps/signed-in' }))).status).toBe(200);
    for (const bad of [
      authorize({ redirect_uri: 'https://evil.example/cb' }), authorize({ redirect_uri: 'https://api.test.evil.example/cb' }), authorize({ redirect_uri: 'https://api.test@evil.example/' }), authorize({ redirect_uri: 'labib://apps/signed-in' }),
      authorize({ code_challenge: 'short' }), `${authorize()}&code_challenge=${'x'.repeat(43)}`,
      authorize().replace('app.jadawl.site', 'jadawl.evil.example'), authorize().replace('/oauth/authorize/', '/other/'),
    ]) expect((await page(h, token, bad)).status, bad).toBe(400);
    expect((await h.call('POST', '/v1/jadawel/page', { body: { url: authorize() } })).status).toBe(401);
    expect((await page(h, 'bk_cmp_1.0123', authorize())).status).toBe(401);
    const account = (await h.ctx.repo.accounts.find({ email: 'noura@example.com' }))[0];
    await h.ctx.repo.accounts.update(account!.id, { emailVerified: false });
    expect((await page(h, token, authorize())).json.error.code).toBe('email_unverified');
  });

  it('signs in to one of their apps, for Labib’s own window, and nowhere else', async () => {
    const h = await harness(KEY);
    const token = await h.signIn('noura@example.com');
    const go = (next: unknown, as = token) => h.call('POST', '/v1/jadawel/sign-in', { token: as, body: { next }, headers: { 'x-labib-language': 'en' } });
    const r = read((await go('/page/12')).json.url);
    expect(r).toMatchObject({ page: 'https://app.jadawl.site/labib', next: '/page/12', request: '', claims: { m: 'noura@example.com', l: 'en' } });
    expect(r.claims.c).toBeUndefined();
    for (const bad of ['/', '/page/12/x', '/page/12?x=1', '//evil.example/page/1', 'https://evil.example', undefined]) expect((await go(bad)).status, String(bad)).toBe(400);
    expect((await go('/page/12', 'bk_cmp_1.0123')).status).toBe(401);
    expect((await h.call('POST', '/v1/jadawel/sign-in', { body: { next: '/page/12' } })).status).toBe(401);
  });

  it('is off without a key: the app then opens Jadawel’s own page', async () => {
    const h = await harness();
    const token = await h.signIn('noura@example.com');
    expect((await page(h, token, authorize())).json.error.code).toBe('not_ready');
    expect((await h.call('GET', '/jadawel?next=/page/4')).status).toBe(404);
    const phone = await h.call('GET', `/jadawel?request=${b64(query())}`);
    expect(phone.res.headers.get('location')).toBe(authorize());
  });

  it('signs in to Jadawel from its own sign-in page', async () => {
    const h = await harness(KEY);
    await h.signIn('noura@example.com');
    const as = await browser(h, 'noura@example.com');
    const go = async (path: string, headers = {}) => { const { status, json, res } = await h.call('GET', path, { headers }); return { status, headers: res.headers, text: String(json) }; };
    const r = read((await go('/jadawel?next=/page/4&lang=ar', as)).headers.get('location')!);
    expect(r).toMatchObject({ page: 'https://app.jadawl.site/labib', next: '/page/4', request: '', claims: { l: 'ar' } });
    expect(r.claims.c).toBeUndefined();
    expect(read((await go('/jadawel?next=https://evil.example', as)).headers.get('location')!).next).toBe('/');
    // the cookie doesn't come with a link from another site: this site's page asks again, and only then is it a sign-in
    const first = await go('/jadawel?next=/page/4');
    expect(first.status).toBe(200);
    expect(first.text).toContain('/jadawel?next=%2Fpage%2F4&go=1');
    expect((await go('/jadawel?next=/page/4&go=1&lang=en')).headers.get('location')).toBe('/sign-in?next=%2Fjadawel%3Fnext%3D%252Fpage%252F4%26go%3D1&lang=en');
  });

  it('connects the phone’s Labib with one press, on this site’s own page', async () => {
    const h = await harness(KEY);
    await h.signIn('noura@example.com');
    const as = await browser(h, 'noura@example.com');
    const request = b64(query({ redirect_uri: 'https://api.test/apps/signed-in' }));
    const shown = (await h.call('GET', `/jadawel?request=${request}&lang=en`, { headers: as })).json as string;
    expect(shown).toContain('noura@example.com');
    expect(shown).not.toContain('pass=');
    const press = (value: string, headers: Record<string, string>) => h.app.request('/jadawel', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body: String(new URLSearchParams({ request: value })) });
    const done = await (await press(request, { ...as, 'sec-fetch-site': 'same-origin' })).text();
    const link = /href="(https:\/\/app\.jadawl\.site\/labib#[^"]+)"/.exec(done)![1]!.replace(/&amp;/g, '&');
    expect(read(link).claims.c).toBe(CHALLENGE);
    // not from another site, not for a program on a computer, not without a session
    expect((await press(request, { ...as, 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect((await press(b64(query()), as)).status).toBe(400);
    expect((await press(request, {})).headers.get('location')).toMatch(/^\/sign-in\?next=%2Fjadawel/);
    for (const bad of ['***', b64('a"b'), b64('x\ny')]) expect((await h.call('GET', `/jadawel?request=${encodeURIComponent(bad)}`, { headers: as })).status).toBe(404);
  });
});

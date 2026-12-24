import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { WEB_FONT } from '@labib/brand';
import { FakeGoogle } from '../src/adapters/google';
import { MailError } from '../src/adapters/messaging/mailer';
import { panelEnrolCommand } from '../src/admin/panelEnrol';
import { totpAt, TOTP_STEP_MS } from '../src/panel/totp';
import { hashPassword } from '../src/services/passwords';
import { harness, subscribe, type Harness } from './helpers';

/**
 * Customers sign in with Google or a code sent to their email, and nothing else (the owner, 2026-12-24). An account from
 * before keeps what it has; its password only ever let in older clients and the operators.
 */
const PW = 'correct horse battery';
const DEVICE = { name: 'Test Mac', platform: 'macos' };
const verifier = 'v'.repeat(43);
const challenge = createHash('sha256').update(verifier).digest('base64url');
const APP = { challenge, state: 'state-state-1', redirect: 'labib://cloud/signed-in' };
const HTML = { accept: 'text/html,application/xhtml+xml', 'accept-language': 'en' };

const signUp = async (h: Harness, email: string): Promise<string> => (await h.call('POST', '/v1/auth/password/sign-up', { body: { email, password: PW, device: DEVICE } })).json.token as string;
/** the sign-in page's own two steps, from the app (a session for it) or from the web (its cookie) */
async function byCode(h: Harness, email: string, flow: object = APP) {
  h.advance(31_000);
  expect((await h.call('POST', '/sign-in/otp/request', { body: { identifier: email } })).json).toEqual({ sent: true, ttlSeconds: 600 });
  const r = await h.call('POST', '/sign-in/otp/complete', { body: { identifier: email, code: h.mail.lastCode(email.toLowerCase()), ...flow } });
  expect(r.status).toBe(200);
  if (flow !== APP) return { cookie: (r.res.headers.get('set-cookie') ?? '').split(';')[0]!, to: r.json.redirectUrl as string, token: '' };
  const code = new URL(r.json.redirectUrl).searchParams.get('code');
  const t = await h.call('POST', '/v1/auth/token', { body: { code, codeVerifier: verifier, device: DEVICE } });
  expect(t.status).toBe(200);
  return { cookie: '', to: r.json.redirectUrl as string, token: t.json.token as string };
}

describe('an account that had a password', () => {
  it('confirmed: a code to its email opens the same account, with its data, plan and teams, and signs nobody out', async () => {
    const h = await harness();
    const { token: old } = await subscribe(h, 'sara@x.test');
    const id = (await h.ctx.repo.accounts.one({ email: 'sara@x.test' }))!.id;
    await h.ctx.repo.passwords.insert({ id, hash: await hashPassword(PW), updatedAt: h.now() });
    await h.call('PATCH', '/v1/account/profile', { token: old, body: { name: 'Sara' } });
    h.advance(31_000);
    const co = await h.call('POST', '/v1/billing/checkout', { token: old, body: { plan: 'team', interval: 'monthly', members: 3, teamName: 'Sales' } });
    await h.pay(co.json.sessionId);
    await h.work();
    const before = (await h.call('GET', '/v1/account', { token: old })).json;
    expect(before).toMatchObject({ id, name: 'Sara', emailVerified: true, subscription: { plan: 'starter', status: 'active' }, teams: [{ name: 'Sales' }] });
    const computer = (await h.ctx.repo.computers.one({ ownerKind: 'account', ownerId: id }))!.id;

    const { token } = await byCode(h, 'Sara@X.test');
    expect((await h.call('GET', '/v1/account', { token })).json).toEqual(before);
    expect((await h.ctx.repo.computers.one({ ownerKind: 'account', ownerId: id }))!.id).toBe(computer);
    expect((await h.call('GET', '/v1/account', { token: old })).status).toBe(200);
    // nothing of theirs was removed: the stored password too
    expect(await h.ctx.repo.passwords.get(id)).toBeTruthy();
    expect(await h.ctx.repo.accounts.count({ email: 'sara@x.test' })).toBe(1);
  });

  for (const way of ['the app’s sign-in', 'the web’s sign-in', 'the apps’ own code route'] as const) {
    it(`never confirmed: whoever proves the address by ${way} gets it, and whoever only typed it is out everywhere`, async () => {
      const h = await harness();
      const squatter = await signUp(h, 'owner@x.test');
      const id = (await h.call('GET', '/v1/account', { token: squatter })).json.id as string;
      await h.call('PATCH', '/v1/account/profile', { token: squatter, body: { name: 'Kept', phone: '0551234567' } });
      // everything that would let them back in: a second session, a sign-in on its way to an app, a billing link, and a
      // browser that their app let in and that hasn't taken its session yet
      const web = (await h.services.auth.createSession((await h.ctx.repo.accounts.get(id))!, { name: 'Web', platform: 'web' })).token;
      const grant = await h.services.auth.issueGrant(id, APP);
      const portal = new URL((await h.call('POST', '/v1/billing/portal', { token: squatter, body: {} })).json.url);
      const ask = await h.services.appRequests.create('0551234567', { challenge, publicKey: 'k'.repeat(43), device: { name: 'Chrome', platform: 'web' } as never });
      const waiting = (await h.services.appRequests.list(id, undefined, 0)).items[0]!;
      h.advance(32_000);
      await h.services.appRequests.answer(id, waiting.id, true, undefined);

      let mine: string;
      if (way === 'the app’s sign-in') mine = (await byCode(h, 'owner@x.test')).token;
      else if (way === 'the apps’ own code route') mine = await h.signIn('owner@x.test');
      else {
        const w = await byCode(h, 'owner@x.test', { next: '/account' });
        expect(w.to).toBe('/account');
        expect((await h.call('GET', '/account?lang=en', { headers: { cookie: w.cookie } })).json).toContain('owner@x.test');
        mine = w.cookie.split('=')[1]!;
      }
      expect((await h.call('GET', '/v1/account', { token: mine })).json).toMatchObject({ id, name: 'Kept', emailVerified: true });
      for (const token of [squatter, web]) expect((await h.call('GET', '/v1/account', { token })).status).toBe(401);
      expect((await h.call('POST', '/v1/auth/token', { body: { code: grant.code, codeVerifier: verifier, device: DEVICE } })).status).toBe(401);
      expect((await h.call('GET', portal.pathname + portal.search)).status).toBe(400);
      expect((await h.call('POST', '/v1/auth/app/redeem', { body: { id: ask.id, verifier } })).status).toBe(401);
      expect((await h.call('POST', '/v1/auth/password/sign-in', { body: { email: 'owner@x.test', password: PW, device: DEVICE } })).status).toBe(401);
    });
  }

  it('is still let in by the route older clients call', async () => {
    const h = await harness();
    await signUp(h, 'old@x.test');
    expect((await h.call('POST', '/v1/auth/password/sign-in', { body: { email: 'old@x.test', password: PW, device: DEVICE } })).status).toBe(200);
  });
});

describe('the sign-in page', () => {
  it('is one step for everyone, in both languages, with Google first where it is configured, and no password anywhere', async () => {
    const h = await harness();
    const g = await harness({}, undefined, { google: new FakeGoogle() });
    for (const path of ['/sign-in', '/sign-up']) {
      for (const [x, google] of [[h, false], [g, true]] as const) {
        for (const lang of ['ar', 'en']) {
          const page = (await x.call('GET', `${path}?lang=${lang}&next=%2Fapp`)).json as string;
          expect(page).toContain(`lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"`);
          expect(page).toContain(lang === 'ar' ? 'سجّل دخولك إلى لبيب' : 'Sign in to Labib');
          expect(page).toContain('autocomplete="one-time-code"');
          expect(page).not.toMatch(/type="password"|forgot|reset-password/);
          // the other language keeps where the person is going
          expect(page).toContain(`href="/sign-in?next=%2Fapp&amp;lang=${lang === 'ar' ? 'en' : 'ar'}"`);
          expect(page.includes('/auth/google/start?')).toBe(google);
          if (google) expect(page.indexOf('/auth/google/start?')).toBeLessThan(page.indexOf('id="email"'));
        }
      }
    }
  });

  it('says where to write when there is no way in, instead of a form that can’t work', async () => {
    const h = await harness({ OTP_SENDER: 'none' });
    expect((await h.call('POST', '/sign-in/otp/request', { body: { identifier: 'a@example.com' } })).status).toBe(404);
    const page = (await h.call('GET', '/sign-in?lang=en')).json as string;
    expect(page).toContain('mailto:support@labib.bot');
    expect(page).not.toMatch(/<form|<input/);
  });

  it('asks for nothing outside and runs nothing inline: every script and style carries the nonce', async () => {
    const h = await harness();
    const web = await byCode(h, 'you@example.com', { next: '/account' });
    for (const path of ['/sign-in', '/account', '/account/delete', '/j/K7QF-M2XR', '/checkout/return?status=success', `/invite?token=${'a'.repeat(30)}`, '/nowhere']) {
      const r = await h.call('GET', path, { headers: { ...HTML, cookie: web.cookie } });
      const nonce = /style-src 'nonce-([\w-]+)'/.exec(r.res.headers.get('content-security-policy')!)![1]!;
      const page = r.json as string;
      expect(page, path).not.toMatch(/\son[a-z]+=|\sstyle=|javascript:/i);
      for (const tag of page.match(/<(script|style)[^>]*>/g)!) expect(tag, path).toContain(`nonce="${nonce}"`);
      expect(page.match(/(src|url)\(?=?"?https?:/g), path).toBeNull();
    }
  });

  it('says the same for an address with an account and one without: the page, the answer and the failure', async () => {
    const h = await harness();
    await h.signIn('known@x.test');
    h.advance(31_000);
    const ask = async (identifier: string) => { const r = await h.call('POST', '/sign-in/otp/request', { body: { identifier } }); return [r.status, r.json]; };
    expect(await ask('known@x.test')).toEqual(await ask('nobody@x.test'));
    expect(await ask('known@x.test')).toEqual(await ask('nobody@x.test')); // too soon, for both
    h.advance(31_000);
    h.mail.sendOtp = async () => { throw new MailError('the email was not sent (503)'); };
    const failed = await ask('known@x.test');
    expect(failed).toEqual(await ask('nobody@x.test'));
    expect(failed[0]).toBe(502);
    expect((failed[1] as { error: { code: string } }).error.code).toBe('provider_error');
  });

  it('takes a code typed with Arabic digits', async () => {
    const h = await harness();
    await h.call('POST', '/sign-in/otp/request', { body: { identifier: 'a@x.test' } });
    const code = h.mail.lastCode('a@x.test')!.replace(/\d/g, (d) => String.fromCharCode(0x660 + Number(d)));
    expect((await h.call('POST', '/sign-in/otp/complete', { body: { identifier: 'a@x.test', code, next: '/account' } })).json).toEqual({ redirectUrl: '/account' });
  });

  it('comes back with what the app asked for when Google’s round trip fails', async () => {
    const g = new FakeGoogle();
    const h = await harness({}, undefined, { google: g });
    const start = await h.app.request(`/auth/google/start?${new URLSearchParams({ ...APP, lang: 'ar' })}`);
    const cookie = start.headers.get('set-cookie')!.split(';')[0]!;
    const r = await h.call('GET', `/auth/google/callback?error=access_denied&state=${encodeURIComponent(g.started.at(-1)!.state)}`, { headers: { cookie } });
    expect(r.status).toBe(400);
    expect(r.json).toContain('لم يكتمل الدخول بحساب Google');
    expect(r.json).toContain(`"challenge":"${challenge}"`);
    expect(r.json).toContain('id="email"');
  });

  it('keeps the language a person picked for the next pages', async () => {
    const h = await harness();
    const r = await h.call('GET', '/sign-in?lang=en', { headers: { accept: 'text/html', 'accept-language': 'ar' } });
    const cookie = /labib_lang=en/.exec(r.res.headers.get('set-cookie')!)![0];
    expect((await h.call('GET', '/j/K7QF-M2XR', { headers: { cookie, 'accept-language': 'ar' } })).json).toContain('dir="ltr"');
  });
});

describe('what is left of customers’ passwords', () => {
  it('old links lead to signing in, and the pages that took a password are gone', async () => {
    const h = await harness();
    for (const path of ['/reset-password?t=abcdefghijklmnopqrstuvwxyz&lang=ar', '/reset-password?lang=ar', '/forgot-password?lang=ar']) {
      const r = await h.call('GET', path);
      expect([r.status, r.res.headers.get('location')], path).toEqual([302, '/sign-in?lang=ar']);
    }
    for (const path of ['/sign-in/password', '/sign-up/password', '/forgot-password', '/reset-password']) {
      expect((await h.call('POST', path, { body: { email: 'a@x.test', password: PW, t: 'x'.repeat(30) } })).status, path).toBe(404);
    }
  });
});

describe('an operator', () => {
  const OP = 'owner@example.com';
  const start = async () => {
    const h = await harness({ PANEL_OPERATORS: OP });
    for (const email of [OP, 'customer@example.com']) {
      await h.signIn(email);
      await h.ctx.repo.passwords.insert({ id: (await h.ctx.repo.accounts.one({ email }))!.id, hash: await hashPassword(PW), updatedAt: h.now() });
    }
    const secret = /secret: ([A-Z2-7]+)/.exec(await panelEnrolCommand(h.services, [OP]))![1]!;
    return { h, code: () => totpAt(secret, Math.floor(h.now() / TOTP_STEP_MS)) };
  };
  const form = (h: Harness, path: string, body: Record<string, string>, headers: Record<string, string> = {}) =>
    h.app.request(path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'sec-fetch-site': 'same-origin', ...headers }, body: new URLSearchParams(body).toString() });

  it('signs in to the website’s console with the password and the authenticator, as before', async () => {
    const { h, code } = await start();
    const login = (body: object) => h.call('POST', '/v1/admin/login', { body: { email: OP, password: PW, ...body } });
    expect((await login({})).json).toEqual({ step: 'totp', email: OP, role: 'owner' });
    expect((await login({ code: code() })).json).toMatchObject({ token: expect.stringMatching(/^cs_/), operator: { email: OP } });
  });

  it('signs in to the panel on a page of its own: the password, then the authenticator', async () => {
    const { h, code } = await start();
    const page = await h.call('GET', '/panel/sign-in?lang=en');
    expect(page.json).toContain('type="password"');
    const r = await form(h, '/panel/sign-in', { email: OP, password: PW });
    expect([r.status, r.headers.get('location')]).toEqual([303, '/panel']);
    const cookie = r.headers.get('set-cookie')!.split(';')[0]!;
    const second = (await h.call('GET', '/panel?lang=en', { headers: { cookie } })).json as string;
    expect(second).toContain('Authenticator code');
    const ok = await form(h, '/panel/verify', { csrf: /name="csrf" value="([0-9a-f]+)"/.exec(second)![1]!, code: code() }, { cookie });
    expect(ok.status).toBe(303);
    const panel = /labib_panel=[^;]+/.exec(ok.headers.get('set-cookie')!)![0];
    expect((await h.call('GET', '/panel?lang=en', { headers: { cookie: `${cookie}; ${panel}` } })).json).toContain('Overview');
  });

  it('that page tells a customer, a wrong password and a stranger the same, signs none of them in, and takes no other site’s form', async () => {
    const { h } = await start();
    const answers: string[] = [];
    for (const [email, password] of [['customer@example.com', PW], [OP, 'not the password at all'], ['nobody@example.com', PW]]) {
      const r = await form(h, '/panel/sign-in', { email: email!, password: password! });
      expect(r.status).toBe(401);
      expect(r.headers.get('set-cookie')).toBeNull();
      answers.push((await r.text()).replace(/nonce="[\w-]+"/g, ''));
    }
    expect(new Set(answers).size).toBe(1);
    expect((await form(h, '/panel/sign-in', { email: OP, password: PW }, { 'sec-fetch-site': 'same-site' })).status).toBe(403);
    for (let i = 0; i < 10; i++) await form(h, '/panel/sign-in', { email: OP, password: 'not the password at all' });
    expect((await form(h, '/panel/sign-in', { email: OP, password: PW })).status).toBe(429);
  });

  it('without operators there is no such page', async () => {
    const h = await harness();
    expect((await h.call('GET', '/panel/sign-in')).status).toBe(404);
    expect((await form(h, '/panel/sign-in', { email: OP, password: PW })).status).toBe(404);
  });
});

describe('what a browser gets when something is wrong', () => {
  it('a page in its language, and an app or a script the JSON it knows', async () => {
    const h = await harness();
    const page = await h.call('GET', '/nowhere', { headers: { accept: 'text/html', 'accept-language': 'ar' } });
    expect([page.status, page.res.headers.get('content-security-policy')]).toEqual([404, expect.stringContaining("default-src 'none'")]);
    expect(page.json).toContain('هذه الصفحة غير موجودة');
    expect((await h.call('GET', '/nowhere')).json).toEqual({ error: { code: 'not_found', message: 'No such route.' } });
    expect((await h.call('GET', '/v1/nowhere', { headers: HTML })).json.error.code).toBe('unauthorized');
  });

  it('someone else’s team is not there, rather than a sign-in that leads back to it', async () => {
    const h = await harness();
    const { cookie } = await byCode(h, 'you@example.com', { next: '/account' });
    expect((await h.call('GET', '/account/teams/team_none', { headers: { ...HTML, cookie } })).status).toBe(404);
    expect((await h.call('GET', '/account/teams/team_none', { headers: HTML })).res.headers.get('location')).toMatch(/^\/sign-in\?next=/);
  });

  it('too many requests from one place is said on a page too', async () => {
    const h = await harness({ RATE_LIMIT_IP_PER_MIN: '1' });
    await h.call('GET', '/sign-in', { headers: HTML });
    const r = await h.call('GET', '/sign-in', { headers: HTML });
    expect([r.status, r.res.headers.get('retry-after')]).toEqual([429, expect.any(String)]);
    expect(r.json).toContain('Too many tries');
    expect(r.res.headers.get('content-security-policy')).toContain("default-src 'none'");
  });
});

describe('the pages’ font', () => {
  it('comes from this server alone, and a browser keeps it', async () => {
    const h = await harness();
    const r = await h.app.request('/sign-in');
    expect(r.headers.get('content-security-policy')).toContain("font-src 'self'");
    const urls = [...(await r.text()).matchAll(/url\("(\/fonts\/[^"]+)"\)/g)].map((m) => m[1]!);
    expect(urls).toHaveLength(WEB_FONT.files.length);
    for (const u of urls) {
      const f = await h.app.request(u);
      expect([f.status, f.headers.get('content-type'), f.headers.get('cache-control')]).toEqual([200, 'font/woff2', 'public, max-age=31536000, immutable']);
      expect(f.headers.get('x-content-type-options')).toBe('nosniff');
      expect(Buffer.from(await f.arrayBuffer()).subarray(0, 4).toString('latin1')).toBe('wOF2');
    }
    for (const bad of ['/fonts/..%2Fpages.ts', '/fonts/Thmanyah-LICENSE.pdf', '/fonts/IBMPlexSansArabic-Regular.woff2']) expect((await h.app.request(bad)).status, bad).toBe(404);
  });
});

describe('the language of a code’s email', () => {
  it('is the asking page’s; an app that doesn’t say, or says something else, still gets its code', async () => {
    const h = await harness();
    const ask = async (path: string, body: object, headers: Record<string, string> = {}, token?: string) => {
      h.advance(60_000);
      const r = await h.call('POST', path, { body, headers, ...(token ? { token } : {}) });
      expect(r.status).toBe(200);
      return h.mail.otps.at(-1)!.locale;
    };
    expect(await ask('/sign-in/otp/request', { identifier: 'a@x.test', locale: 'ar' })).toBe('ar');
    expect(await ask('/v1/auth/otp/request', { identifier: 'a@x.test', locale: 'en' })).toBe('en');
    expect(await ask('/v1/auth/otp/request', { identifier: 'a@x.test' }, { 'x-labib-language': 'ar' })).toBe('ar');
    expect(await ask('/v1/auth/otp/request', { identifier: 'a@x.test' })).toBeUndefined();
    expect(await ask('/v1/auth/otp/request', { identifier: 'a@x.test', locale: 'fr' })).toBeUndefined();
    const a = await h.services.auth.signUpPassword('b@x.test', 'correct horse battery');
    const { token } = await h.services.auth.createSession(a, { name: 'Mac', platform: 'macos' });
    expect(await ask('/v1/account/verify-email/request', { locale: 'ar' }, {}, token)).toBe('ar');
    expect(await ask('/v1/account/verify-email/request', {}, {}, token)).toBeUndefined();
    expect((await h.app.request('/sign-in?lang=ar')).status).toBe(200);
    expect(await (await h.app.request('/sign-in?lang=ar')).text()).toContain('locale:"ar"');
  });
});

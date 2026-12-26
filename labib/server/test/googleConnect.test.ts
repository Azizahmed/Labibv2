/** Connecting Google to an account someone is signed in to, from run.labib.bot/account: what it does, and each refusal. */
import { describe, expect, it } from 'vitest';
import { FakeGoogle } from '../src/adapters/google';
import { MINUTE } from '../src/util';
import { harness } from './helpers';

const YOU = 'you@example.com';
const WEB = '__Host-labib_web';

async function start(o: { google?: boolean } = {}) {
  const google = new FakeGoogle();
  const h = await harness({}, undefined, o.google === false ? {} : { google });
  await h.signIn(YOU);
  const you = (await h.ctx.repo.accounts.one({ email: YOU }))!;
  google.next = { sub: 'g-you', email: YOU, emailVerified: true, name: 'You' };
  const web = async (id: string) => (await h.services.auth.createSession((await h.ctx.repo.accounts.get(id))!, { name: 'Web', platform: 'web' })).token;
  const token = await web(you.id);
  const get = (path: string, cookie = `${WEB}=${token}`) => h.app.request(path, { headers: { cookie, 'accept-language': 'en' } });
  /** press the button; back from Google the browser sends only the round trip's own cookie (the session's is SameSite=Strict) */
  const press = async (lang = 'en', cookie?: string) => {
    const r = await get(`/account/google?lang=${lang}`, cookie);
    expect(r.status).toBe(302);
    const set = r.headers.get('set-cookie')!;
    const state = google.started.at(-1)!.state;
    return { set, back: (q = `code=good-code&state=${encodeURIComponent(state)}`) => h.app.request(`/auth/google/callback?${q}`, { headers: { cookie: set.split(';')[0]! } }) };
  };
  const identities = async () => (await h.ctx.repo.identities.find({})).map((i) => [i.id, i.accountId]);
  /** refused: said so, and nothing changed */
  const refused = async (r: Response, words: string) => {
    expect(r.status).toBe(400);
    const html = await r.text();
    expect(html).toContain(words);
    expect(r.headers.get('set-cookie') ?? '').not.toContain(WEB);
    expect(await h.ctx.repo.identities.get('google:g-you')).toBeUndefined();
    return html;
  };
  return { h, google, you, token, web, get, press, identities, refused };
}

describe('connecting Google from the account page', () => {
  it('connects the account’s own address, says so there, and signs in with it after that', async () => {
    for (const [l, button, done, shown] of [['en', 'Continue with Google', 'Google is connected', 'Connected'], ['ar', 'المتابعة باستخدام Google', 'تم ربط حساب Google', 'مربوط']] as const) {
      const x = await start();
      const before = await (await x.get(`/account?lang=${l}`)).text();
      expect(before).toContain('href="/account/google');
      expect(before).toContain(button);
      const p = await x.press(l);
      expect(p.set).toMatch(/HttpOnly/i);
      expect(p.set).toMatch(/Path=\/auth\/google/i);
      expect(x.google.started.at(-1)).toMatchObject({ redirectUri: 'https://api.test/auth/google/callback' });
      const r = await p.back();
      expect(r.status).toBe(200);
      const page = await r.text();
      expect(page).toContain(done);
      expect(page).toContain('href="/account"');
      // it makes no session: whoever is signed in stays signed in as they were
      expect(r.headers.get('set-cookie') ?? '').not.toContain(WEB);
      expect(await x.identities()).toEqual([['google:g-you', x.you.id]]);
      const after = await (await x.get(`/account?lang=${l}`)).text();
      expect(after).toContain(shown);
      expect(after).not.toContain('href="/account/google');
      expect((await x.h.services.auth.googleSignIn(x.google.next)).id).toBe(x.you.id);
      // asked again, it is connected
      expect((await (await x.press(l)).back()).status).toBe(200);
      expect(await x.identities()).toHaveLength(1);
      expect(await x.h.ctx.repo.accounts.count({})).toBe(1);
    }
  });

  it('is only for someone signed in: also when the session ends on the way', async () => {
    const x = await start();
    const out = await x.get('/account/google', '');
    expect(out.status).toBe(302);
    expect(out.headers.get('location')).toMatch(/^\/sign-in\?next=%2Faccount/);
    expect(x.google.started).toEqual([]);
    const signedOut = await x.press();
    await x.h.services.auth.signOut(x.token);
    await x.refused(await signedOut.back(), 'You were signed out before this finished.');
    expect(x.google.exchanged).toEqual([]);
    // the account closed, or was suspended, meanwhile
    for (const patch of [{ deletedAt: 1 }, { suspended: true }]) {
      const y = await start();
      const p = await y.press();
      await y.h.ctx.repo.accounts.update(y.you.id, patch);
      await y.refused(await p.back(), 'You were signed out before this finished.');
    }
  });

  it('another state, a code that isn’t Google’s, a round trip that took too long, or none at all: nothing changes', async () => {
    const x = await start();
    for (const q of ['code=good-code&state=forged', 'code=good-code', `error=access_denied&state=x`]) await x.refused(await (await x.press()).back(q), 'Connecting Google didn’t finish.');
    const bad = await x.press();
    await x.refused(await bad.back(`code=bad-code&state=${encodeURIComponent(x.google.started.at(-1)!.state)}`), 'Connecting Google didn’t finish.');
    const late = await x.press();
    x.h.advance(11 * MINUTE);
    await x.refused(await late.back(), 'Connecting Google didn’t finish.');
    const state = encodeURIComponent(x.google.started.at(-1)!.state);
    expect((await x.h.app.request(`/auth/google/callback?code=good-code&state=${state}`)).status).toBe(400);
    // a cookie somebody wrote themselves
    expect((await x.h.app.request(`/auth/google/callback?code=good-code&state=${state}`, { headers: { cookie: `${late.set.split(';')[0]}x` } })).status).toBe(400);
    expect(await x.identities()).toEqual([]);
  });

  it('an address Google hasn’t verified is refused', async () => {
    const x = await start();
    x.google.next = { ...x.google.next, emailVerified: false };
    await x.refused(await (await x.press()).back(), 'Google hasn’t verified that account’s email, so nothing was changed.');
    await x.refused(await (await x.press('ar')).back(), 'غير موثّق');
  });

  it('another address is refused, and the page says which one to choose; nobody is signed up by it', async () => {
    const x = await start();
    x.google.next = { sub: 'g-you', email: 'other@gmail.test', emailVerified: true, name: 'You' };
    const html = await x.refused(await (await x.press()).back(), 'That Google account has another address, so nothing was changed.');
    expect(html).toContain(YOU);
    await x.refused(await (await x.press('ar')).back(), 'بريد حساب Google هذا مختلف');
    expect(await x.h.ctx.repo.accounts.count({})).toBe(1);
  });

  it('a Google account of another Labib account stays there, and whose it is isn’t said', async () => {
    const x = await start();
    await x.h.signIn('friend@example.com');
    const friend = (await x.h.ctx.repo.accounts.one({ email: 'friend@example.com' }))!;
    // (its address was changed at Google since)
    await x.h.ctx.repo.identities.insert({ id: 'google:g-you', accountId: friend.id, provider: 'google', subject: 'g-you', email: 'friend@example.com', createdAt: x.h.now() });
    const r = await (await x.press()).back();
    expect(r.status).toBe(400);
    const html = await r.text();
    expect(html).toContain('connected to another Labib account, so nothing was changed.');
    expect(html).not.toContain('friend');
    expect(await x.identities()).toEqual([['google:g-you', friend.id]]);
    // once that account is deleted it is free
    await x.h.ctx.repo.accounts.update(friend.id, { deletedAt: x.h.now() });
    expect((await (await x.press()).back()).status).toBe(200);
    expect(await x.identities()).toEqual([['google:g-you', x.you.id]]);
  });

  it('two people at once with one Google account: it is one’s, and the other is told', async () => {
    const x = await start();
    await x.h.signIn('friend@example.com');
    const friend = (await x.h.ctx.repo.accounts.one({ email: 'friend@example.com' }))!;
    const get = x.h.ctx.repo.identities.get.bind(x.h.ctx.repo.identities);
    let first = true;
    x.h.ctx.repo.identities.get = async (id) => {
      const row = await get(id);
      if (first) { first = false; await x.h.ctx.repo.identities.insert({ id, accountId: friend.id, provider: 'google', subject: 'g-you', email: YOU, createdAt: x.h.now() }); }
      return row;
    };
    expect(await x.h.services.auth.connectGoogle(x.you.id, x.google.next)).toBe('taken');
  });

  it('an account whose email isn’t confirmed confirms it first; where Google isn’t set up nothing is offered', async () => {
    const x = await start();
    await x.h.ctx.repo.accounts.update(x.you.id, { emailVerified: false });
    const r = await x.get('/account/google');
    expect(r.headers.get('location')).toBe('/account');
    expect(x.google.started).toEqual([]);
    expect(await (await x.get('/account')).text()).not.toContain('/account/google');
    await expect(x.h.services.auth.connectGoogle(x.you.id, x.google.next)).rejects.toThrow();
    const none = await start({ google: false });
    expect((await none.get('/account/google')).status).toBe(404);
    expect(await (await none.get('/account')).text()).not.toContain('/account/google');
  });

  it('someone else’s round trip, started while signed in as another person, connects only that person’s own address', async () => {
    const x = await start();
    await x.h.signIn('friend@example.com');
    const friend = (await x.h.ctx.repo.accounts.one({ email: 'friend@example.com' }))!;
    const p = await x.press('en', `${WEB}=${await x.web(friend.id)}`);
    await x.refused(await p.back(), 'friend@example.com');
  });
});

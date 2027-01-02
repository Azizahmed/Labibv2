/**
 * The phone's account against the real backend's code (labib/server, in memory, its payment service and its cloud
 * hosts stood in for): everything between "Start with Labib" and the computer being open on the phone.
 */
import { createHash, randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeEach, describe, expect, test } from 'vitest';
import { CloudAccount, type WordStore } from './cloudAccount';
import { asksToInvite, checkoutFromParams, inviteErrorKey, inviteProblem, signedInFromParams, startScreen, teamsToInvite } from './cloudStart';
import type { PairInfo } from './pairing';

interface Server {
  app: { request(path: string, init?: RequestInit): Response | Promise<Response> };
  mail: { lastCode(email: string): string | undefined };
  now(): number; advance(ms: number): void; work(): Promise<void>;
  pay(order: string, o?: { status: string }): Promise<{ status: number }>;
  call(method: string, path: string, o?: { token?: string; body?: unknown }): Promise<{ status: number; json: any; res: Response }>;
  signIn(email: string): Promise<string>;
}
// by its address: the server's own types are not the phone's to check
const helpers = (await import(/* @vite-ignore */ pathToFileURL(join(__dirname, '..', '..', '..', 'server', 'test', 'helpers.ts')).href)) as { harness(env?: Record<string, string>): Promise<Server>; subscribe(h: Server, email: string, body?: object): Promise<{ token: string }> };

const words = () => { const m = new Map<string, string>(); return { m, get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: string) => { m.set(k, v); }, delete: async (k: string) => { m.delete(k); } } satisfies WordStore & { m: Map<string, string> }; };

let h: Server, secret: ReturnType<typeof words>, plain: ReturnType<typeof words>, pairs: PairInfo[], sent: string[], down: boolean;
const phone = () => new CloudAccount({
  baseUrl: 'https://api.test', secret, plain, now: () => h.now(), language: () => 'ar',
  fetch: (async (u: string | URL, init?: RequestInit) => {
    if (down) throw new TypeError('Network request failed');
    const url = new URL(String(u));
    sent.push(`${init?.method ?? 'GET'} ${url.pathname}`);
    const body = typeof init?.body === 'string' ? init.body : undefined;
    return h.app.request(url.pathname + url.search, { ...init, headers: { ...(init?.headers as Record<string, string>), ...(body ? { 'content-length': String(Buffer.byteLength(body)) } : {}) } });
  }) as typeof fetch,
  device: async () => ({ id: 'dev-phone-0001', name: 'Pixel 9', platform: 'android' }) as never,
  crypto: { randomBytes: (n) => new Uint8Array(randomBytes(n)), sha256: async (b) => new Uint8Array(createHash('sha256').update(b).digest()) },
  pairWith: async (info) => { pairs.push(info); },
});
const screen = (a: CloudAccount) => { const s = a.store.get(); return startScreen({ signedIn: s.signedIn, view: s.view, paying: s.paying, now: h.now() }); };
const join1 = async (a: CloudAccount, email = 'new@example.com') => { await a.boot(); await a.askCode(email); await a.signInWithCode(email, h.mail.lastCode(email)!); };

beforeEach(async () => { h = await helpers.harness(); secret = words(); plain = words(); pairs = []; sent = []; down = false; });

describe('a new person, on this phone alone', () => {
  test('joins, pays, and the cloud computer is made and opened', async () => {
    const a = phone();
    a.choosePath('new');
    await join1(a);
    expect(screen(a).kind).toBe('plans');
    expect(a.store.get().view?.catalog?.plans.map((p) => p.id)).toContain('starter');

    const url = await a.checkout({ kind: 'personal', plan: 'starter', interval: 'monthly' });
    expect(url).toMatch(/^https:/);
    const order = a.store.get().paying!.order;

    // the page came back before the payment service's word: waited for, not asked to pay again
    const back = await h.call('GET', `/checkout/return?order=${order}&status=success`);
    const link = /labib:\/\/cloud\/checkout-done\?[^"'\s<\\]+/.exec(`${back.res.headers.get('location') ?? ''} ${back.json}`)![0].replaceAll('&amp;', '&');
    const q = new URL(link).searchParams;
    await a.checkoutBack(checkoutFromParams({ status: q.get('status')!, order: q.get('order')! })!);
    expect(screen(a).kind).toBe('confirming');

    expect((await h.pay(order)).status).toBe(200);
    await a.refresh();
    expect(screen(a).kind).toBe('setting-up');
    expect(a.store.get().paying).toBeNull();
    await h.work();
    await a.refresh();
    expect(screen(a)).toEqual({ kind: 'open' });

    expect(await a.connect()).toEqual([]);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({ deviceId: 'dev-phone-0001', connectKey: expect.any(String), code: expect.stringMatching(/^\d{6}$/) });
  }, 30_000);

  test('a refused card leaves the plan that was picked, and the next try works', async () => {
    const a = phone();
    await join1(a);
    await a.checkout({ kind: 'personal', plan: 'pro', interval: 'yearly' });
    const first = a.store.get().paying!.order;
    await h.pay(first, { status: 'Declined' });
    await a.checkoutBack({ status: 'failure', order: first });
    expect(screen(a).kind).toBe('plans');
    expect(a.store.get()).toMatchObject({ pick: { plan: 'pro', interval: 'yearly' }, paying: { back: 'failure' } });
    await a.checkout({ kind: 'personal', plan: 'pro', interval: 'yearly' });
    const again = a.store.get().paying!;
    expect(again.back).toBeUndefined();
    await h.pay(again.order);
    await h.work();
    await a.refresh();
    expect(screen(a).kind).toBe('open');
  }, 30_000);

  test('the app ended while paying: it starts again where the account is', async () => {
    const a = phone();
    await join1(a);
    await a.checkout({ kind: 'personal', plan: 'starter', interval: 'monthly' });
    const order = a.store.get().paying!.order;
    const b = phone();
    await b.boot();
    expect(b.store.get()).toMatchObject({ signedIn: true, paying: { order }, pick: { plan: 'starter' } });
    await h.pay(order);
    await b.refresh();
    expect(screen(b).kind).toBe('setting-up');
  }, 30_000);

  test('a company’s plan makes its team’s computer, and this phone opens that', async () => {
    const a = phone();
    await join1(a, 'boss@example.com');
    await a.checkout({ kind: 'work', plan: 'team', interval: 'monthly', members: 3, company: ' شركة النخلة ' });
    await h.pay(a.store.get().paying!.order);
    await a.refresh();
    expect(screen(a).kind).toBe('setting-up');
    await h.work();
    await a.refresh();
    const s = screen(a);
    expect(s).toMatchObject({ kind: 'open', team: expect.any(String) });
    expect(a.store.get().view?.teams?.[0]?.team.name).toBe('شركة النخلة');
    const id = (s as { team: string }).team;
    await a.connect(id);
    expect(pairs).toHaveLength(1);

    // and the people are invited from here, until the places are taken
    const mine = () => teamsToInvite(a.store.get().view).find((t) => t.id === id)!;
    expect(asksToInvite(mine())).toBe(true);
    expect(inviteProblem(mine(), 'noura')).toBe('invite.badEmail');
    expect(inviteProblem(mine(), 'Boss@example.com')).toBe('invite.already');
    await a.invite(id, ' Noura@example.com ');
    expect(mine().people.map((p) => [p.email, p.status])).toEqual([['boss@example.com', 'active'], ['noura@example.com', 'invited']]);
    expect(asksToInvite(mine())).toBe(false);
    expect(inviteProblem(mine(), 'noura@example.com')).toBe('invite.already');
    await a.invite(id, 'omar@example.com');
    expect(inviteProblem(mine(), 'third@example.com')).toBe('invite.full');
    const refused = await a.invite(id, 'third@example.com').catch((e: unknown) => e);
    expect(inviteErrorKey(refused)).toBe('invite.full');
    await a.refresh();
    expect(mine().used).toBe(3);
  }, 30_000);
});

describe('a person who has Labib', () => {
  test('signs in and their computer opens, with nothing to buy', async () => {
    await helpers.subscribe(h, 'old@example.com');
    h.advance(31_000);
    const a = phone();
    a.choosePath('existing');
    await join1(a, 'old@example.com');
    expect(screen(a)).toEqual({ kind: 'open' });
    // two asks at once (the screen drawn twice) are one pairing
    await Promise.all([a.connect(), a.connect()]);
    expect(pairs).toHaveLength(1);
  }, 30_000);

  test('by the browser: once, for the sign-in this phone started', async () => {
    const a = phone();
    await a.boot();
    const url = new URL(await a.startGoogle());
    expect(url.pathname).toBe('/auth/google/start');
    expect(url.searchParams.get('lang')).toBe('ar');
    const ask = Object.fromEntries(['challenge', 'state', 'redirect'].map((k) => [k, url.searchParams.get(k)]));
    expect(ask.redirect).toBe('labib://cloud/signed-in');
    await h.call('POST', '/sign-in/otp/request', { body: { identifier: 'g@example.com' } });
    const done = await h.call('POST', '/sign-in/otp/complete', { body: { identifier: 'g@example.com', code: h.mail.lastCode('g@example.com'), ...ask } });
    const q = new URL(done.json.redirectUrl).searchParams;
    const back = signedInFromParams({ code: q.get('code')!, state: q.get('state')! })!;
    // another app's sign-in, thrown at this phone
    await expect(a.finishSignIn({ ...back, state: 'someone-elses-state' })).rejects.toMatchObject({ code: 'stale' });
    // Android closed the app meanwhile, and both the browser's answer and its link arrive
    const b = phone();
    await b.boot();
    await Promise.all([b.finishSignIn(back), b.finishSignIn(back)]);
    expect(b.store.get()).toMatchObject({ signedIn: true, view: { account: { email: 'g@example.com' } } });
    expect(sent.filter((x) => x === 'POST /v1/auth/token')).toHaveLength(1);
    expect(secret.m.has('labib.account.signIn')).toBe(false);
  }, 30_000);
});

describe('when things go wrong', () => {
  test('a wrong code is said, and the right one still works', async () => {
    const a = phone();
    await a.boot();
    await a.askCode('x@example.com');
    const code = h.mail.lastCode('x@example.com')!;
    await expect(a.signInWithCode('x@example.com', code === '000000' ? '111111' : '000000')).rejects.toBeTruthy();
    expect(a.store.get().signedIn).toBe(false);
    await a.signInWithCode('x@example.com', code);
    expect(a.store.get().signedIn).toBe(true);
  });

  test('no internet keeps what was read, and says so only when nothing was', async () => {
    const a = phone();
    await join1(a);
    down = true;
    await a.refresh();
    expect(a.store.get()).toMatchObject({ signedIn: true, view: { account: { email: 'new@example.com' }, error: 'network' } });
    const b = phone();
    await b.boot();
    await b.refresh();
    expect(screen(b).kind).toBe('error');
    down = false;
    await b.refresh();
    expect(screen(b).kind).toBe('plans');
  });

  test('a session ended elsewhere signs this phone out, and signing out forgets everything of the account', async () => {
    const a = phone();
    await join1(a);
    await a.checkout({ kind: 'personal', plan: 'starter', interval: 'monthly' });
    const token = secret.m.get('labib.account.session')!;
    await a.signOut();
    expect(a.store.get()).toMatchObject({ signedIn: false, view: null, paying: null, pick: null });
    expect([...secret.m.keys()]).toEqual([]);
    expect(plain.m.get('labib.account.v1')).not.toContain('ord_');
    expect((await h.call('GET', '/v1/account', { token })).status).toBe(401);
    // the same from the other side
    secret.m.set('labib.account.session', token);
    const b = phone();
    await b.boot();
    await b.refresh();
    expect(b.store.get().signedIn).toBe(false);
    expect(secret.m.size).toBe(0);
  });
});

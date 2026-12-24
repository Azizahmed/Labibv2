/** "Send to my Labib apps": the browser's request, the apps' answer, and what neither may learn or do. */
import { describe, expect, it } from 'vitest';
import { AnswererApi, RequesterApi, newSealKeys, newVerifier, open, seal } from '@labib/bridge';
import { EXTENSION } from '@labib/brand';
import { CloudApi, startPkce } from '@appubot/client';
import { harness, pgSchemaUrl, subscribe, type Harness } from './helpers';
import { pgRepo } from '../src/db/repo';
import { loadConfig } from '../src/config';
import { CranlMailer } from '../src/adapters/messaging/cranl';
import { EmailMessenger } from '../src/adapters/messaging/mailer';
import { backendTokenFor } from '../src/context';

const device = { name: 'Chrome on Windows', platform: 'web', browser: 'Chrome 146' };
const fetchOf = (h: Harness) => ((url: string, init?: RequestInit) => h.app.request(url.replace('https://api.test', ''), init)) as typeof fetch;
const fresh = () => { const { verifier, challenge } = newVerifier(); const keys = newSealKeys(); return { verifier, challenge, keys, body: { challenge, publicKey: keys.public, device } }; };
const requester = (h: Harness, token?: string) => new RequesterApi({ baseUrl: 'https://api.test', fetch: fetchOf(h), token: () => token });
const answerer = (h: Harness, token: string, computer = false) => new AnswererApi({ baseUrl: 'https://api.test', fetch: fetchOf(h), token: () => token, computer });
const DESKTOP = { name: 'Nora’s PC', platform: 'windows' };

const stores: [string, () => Promise<Harness>][] = [['memory', () => harness()]];
const pgUrl = await pgSchemaUrl();
if (pgUrl) stores.push(['postgres', async () => harness({}, await pgRepo(pgUrl))]);

describe.each(stores)('sign in from the person’s apps (%s)', (_name, make) => {
  it('goes from the request to a session, once', async () => {
    const h = await make();
    const app = answerer(h, await h.signIn('nora@example.com', DESKTOP));
    const f = fresh();
    const made = await requester(h).create({ identifier: ' Nora@Example.com ', ...f.body });
    expect(made.ttlSeconds).toBe(180);
    expect((await requester(h).poll(made.id, 0)).status).toBe('waiting');

    const [p] = (await app.list(undefined, 0)).items;
    expect(p).toMatchObject({ kind: 'sign-in', challenge: f.challenge, publicKey: f.keys.public, device: { name: device.name, browser: device.browser } });
    // the apps' handle neither polls nor redeems
    expect(p!.id).not.toBe(made.id);
    expect((await requester(h).poll(p!.id, 0)).status).toBe('ended');

    await app.answer({ id: p!.id, approve: true, sealed: seal(p!.publicKey, p!.id, { hello: 1 }) });
    expect((await requester(h).poll(made.id, 0)).status).toBe('approved');
    const got = await requester(h).redeem(made.id, f.verifier);
    expect(open(f.keys, p!.id, got.sealed!)).toEqual({ hello: 1 });
    const who = await h.call('GET', '/v1/auth/session', { token: got.token! });
    expect(who.json).toMatchObject({ account: { email: 'nora@example.com' }, device: { name: 'Chrome on Windows', platform: 'web' } });

    await expect(requester(h).redeem(made.id, f.verifier)).rejects.toMatchObject({ status: 401 });
    expect((await requester(h).poll(made.id, 0)).status).toBe('ended');
    // neither the id nor the pairing stays in the table
    const [row] = await h.ctx.repo.appRequests.find({ handle: p!.id });
    expect(row!.sealed).toBeNull();
    expect(JSON.stringify(row)).not.toContain(made.id);
    expect(JSON.stringify(row)).not.toContain('nora@');
  });

  it('is one session when it is taken many times at once', async () => {
    const h = await make();
    const app = answerer(h, await h.signIn('race@example.com', DESKTOP));
    const f = fresh();
    const made = await requester(h).create({ identifier: 'race@example.com', ...f.body });
    const [p] = (await app.list(undefined, 0)).items;
    await app.answer({ id: p!.id, approve: true });
    const all = await Promise.allSettled(Array.from({ length: 6 }, () => requester(h).redeem(made.id, f.verifier)));
    expect(all.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });
});

describe('what a stranger can learn or do', () => {
  it('hears the same for an address with and without an account, and for a refusal', async () => {
    const h = await harness();
    const app = answerer(h, await h.signIn('real@example.com', DESKTOP));
    const f = fresh(), g = fresh(), ph = fresh();
    const known = await requester(h).create({ identifier: 'real@example.com', ...f.body });
    const nobody = await requester(h).create({ identifier: 'nobody@example.com', ...g.body });
    const phone = await requester(h).create({ identifier: '0512345678', ...ph.body });
    for (const x of [nobody, phone]) expect(Object.keys(x).sort()).toEqual(Object.keys(known).sort());
    expect(nobody.id).toHaveLength(known.id.length);
    await app.answer({ id: (await app.list(undefined, 0)).items[0]!.id, approve: false });
    expect((await requester(h).poll(known.id, 0)).status).toBe('waiting');
    expect((await requester(h).poll(nobody.id, 0)).status).toBe('waiting');
    // each address meets the same limit
    for (const who of ['real@example.com', 'nobody@example.com']) await expect(requester(h).create({ identifier: who, ...fresh().body })).rejects.toMatchObject({ status: 429, code: 'rate_limited' });
    h.advance(181_000);
    expect((await requester(h).poll(known.id, 0)).status).toBe('ended');
    expect((await requester(h).poll(nobody.id, 0)).status).toBe('ended');
  });

  it('gets five requests to one address in a quarter of an hour', async () => {
    const h = await harness();
    for (let i = 0; i < 5; i++) { await requester(h).create({ identifier: 'a@example.com', ...fresh().body }); h.advance(16_000); }
    await expect(requester(h).create({ identifier: 'a@example.com', ...fresh().body })).rejects.toMatchObject({ status: 429 });
    await requester(h).create({ identifier: 'b@example.com', ...fresh().body });
    h.advance(15 * 60_000);
    await requester(h).create({ identifier: 'a@example.com', ...fresh().body });
  });

  it('cannot take an approved request without the verifier, and a wrong one ends it', async () => {
    const h = await harness();
    const app = answerer(h, await h.signIn('v@example.com', DESKTOP));
    const f = fresh();
    const made = await requester(h).create({ identifier: 'v@example.com', ...f.body });
    await app.answer({ id: (await app.list(undefined, 0)).items[0]!.id, approve: true });
    await expect(requester(h).redeem(made.id, newVerifier().verifier)).rejects.toMatchObject({ status: 401 });
    await expect(requester(h).redeem(made.id, f.verifier)).rejects.toMatchObject({ status: 401 });
  });

  it('cannot redeem before a yes, after the time, or once it was taken back', async () => {
    const h = await harness();
    const app = answerer(h, await h.signIn('t@example.com', DESKTOP));
    const f = fresh();
    const one = await requester(h).create({ identifier: 't@example.com', ...f.body });
    await expect(requester(h).redeem(one.id, f.verifier)).rejects.toMatchObject({ status: 401 });
    // someone else's verifier takes nothing back
    await requester(h).cancel(one.id, newVerifier().verifier);
    const [p] = (await app.list(undefined, 0)).items;
    await requester(h).cancel(one.id, f.verifier);
    expect((await app.list(undefined, 0)).items).toEqual([]);
    await expect(app.answer({ id: p!.id, approve: true })).rejects.toMatchObject({ status: 404 });
    h.advance(20_000);
    const g = fresh();
    const two = await requester(h).create({ identifier: 't@example.com', ...g.body });
    await app.answer({ id: (await app.list(undefined, 0)).items[0]!.id, approve: true });
    h.advance(121_000);
    await expect(requester(h).redeem(two.id, g.verifier)).rejects.toMatchObject({ status: 401 });
  });

  it('is answered only by the account’s own apps, not another account and not a browser', async () => {
    const h = await harness();
    const app = answerer(h, await h.signIn('mine@example.com', DESKTOP));
    const other = answerer(h, await h.signIn('other@example.com', DESKTOP));
    h.advance(31_000);
    const browser = answerer(h, await h.signIn('mine@example.com', { name: 'Chrome', platform: 'web' }));
    await requester(h).create({ identifier: 'mine@example.com', ...fresh().body });
    const [p] = (await app.list(undefined, 0)).items;
    expect((await other.list(undefined, 0)).items).toEqual([]);
    await expect(other.answer({ id: p!.id, approve: true })).rejects.toMatchObject({ status: 404 });
    await expect(browser.list(undefined, 0)).rejects.toMatchObject({ status: 401 });
    await expect(browser.answer({ id: p!.id, approve: true })).rejects.toMatchObject({ status: 401 });
    await expect(answerer(h, 'cs_wrong').list(undefined, 0)).rejects.toMatchObject({ status: 401 });
    await app.answer({ id: p!.id, approve: true });
    await expect(app.answer({ id: p!.id, approve: false })).rejects.toMatchObject({ status: 404 });
  });

  it('refuses a device name that hides or reorders text', async () => {
    const h = await harness();
    await expect(requester(h).create({ identifier: 'x@example.com', ...fresh().body, device: { ...device, name: 'Nora\u202e’s PC' } })).rejects.toMatchObject({ status: 400 });
  });
});

describe('the held polls', () => {
  it('answer as soon as something changes, both ways', async () => {
    const h = await harness();
    const app = answerer(h, await h.signIn('wait@example.com', DESKTOP));
    const empty = await app.list(undefined, 0);
    const heard = app.list(empty.rev, 20);
    const f = fresh();
    const t0 = Date.now();
    const made = await requester(h).create({ identifier: 'wait@example.com', ...f.body });
    const { items } = await heard;
    expect(items).toHaveLength(1);
    const told = requester(h).poll(made.id, 20);
    await app.answer({ id: items[0]!.id, approve: true });
    expect((await told).status).toBe('approved');
    expect(Date.now() - t0).toBeLessThan(3000);
  });
});

describe('a cloud computer answers for its owner', () => {
  it('with its own token; a paused account’s or a made-up one can’t', async () => {
    const h = await harness();
    await subscribe(h, 'cloud@example.com');
    const [c] = await h.ctx.repo.computers.find({});
    const app = answerer(h, backendTokenFor(h.ctx, c!.id), true);
    const f = fresh();
    const made = await requester(h).create({ identifier: 'cloud@example.com', ...f.body });
    await app.answer({ id: (await app.list(undefined, 0)).items[0]!.id, approve: true });
    expect((await requester(h).redeem(made.id, f.verifier)).token).toMatch(/^cs_/);
    await expect(answerer(h, 'bk_nope', true).list(undefined, 0)).rejects.toMatchObject({ status: 401 });
    // a team's computer is nobody's own
    await h.ctx.repo.computers.update(c!.id, { ownerKind: 'team' });
    await expect(app.list(undefined, 0)).rejects.toMatchObject({ status: 404 });
  });
});

describe('a signed-in browser asks for a computer', () => {
  it('gets a pairing sealed for it, no new session, and is told of a no', async () => {
    const h = await harness();
    const app = answerer(h, await h.signIn('c@example.com', DESKTOP));
    h.advance(31_000);
    const mine = requester(h, await h.signIn('c@example.com', { name: 'Chrome', platform: 'web' }));
    const f = fresh();
    const made = await mine.connect(f.body);
    const [p] = (await app.list(undefined, 0)).items;
    expect(p!.kind).toBe('connect');
    await expect(app.answer({ id: p!.id, approve: true })).rejects.toMatchObject({ status: 400 });
    await app.answer({ id: p!.id, approve: true, sealed: seal(p!.publicKey, p!.id, { pairing: true }) });
    const got = await mine.redeem(made.id, f.verifier);
    expect(got.token).toBeUndefined();
    expect(open(f.keys, p!.id, got.sealed!)).toEqual({ pairing: true });
    h.advance(20_000);
    const again = await mine.connect(fresh().body);
    await app.answer({ id: (await app.list(undefined, 0)).items[0]!.id, approve: false });
    expect((await mine.poll(again.id, 0)).status).toBe('refused');
    await expect(requester(h).connect(fresh().body)).rejects.toMatchObject({ status: 401 });
  });
});

describe('the website’s sign-in returns to Labib in Chrome', () => {
  it('with a grant only its verifier redeems, and no other extension’s address is taken', async () => {
    const h = await harness();
    const api = new CloudApi({ baseUrl: 'https://api.test', fetch: fetchOf(h) });
    const p = await startPkce('https://api.test', EXTENSION.redirect);
    expect((await h.call('GET', p.url.replace('https://api.test', ''))).status).toBe(200);
    await h.call('POST', '/v1/auth/otp/request', { body: { identifier: 'w@example.com' } });
    const done = await h.call('POST', '/sign-in/otp/complete', { body: { identifier: 'w@example.com', code: h.mail.lastCode('w@example.com'), challenge: p.challenge, state: p.state, redirect: EXTENSION.redirect } });
    expect(done.json.redirectUrl.startsWith(`${EXTENSION.redirect}?`)).toBe(true);
    const back = new URL(done.json.redirectUrl);
    expect(back.searchParams.get('state')).toBe(p.state);
    const s = await api.redeemGrant(back.searchParams.get('code')!, p.verifier, { name: 'Chrome', platform: 'web' });
    expect(s.token).toMatch(/^cs_/);
    const evil = EXTENSION.redirect.replace(EXTENSION.id, 'a'.repeat(32));
    expect((await h.call('GET', `/sign-in?challenge=${p.challenge}&state=${p.state}&redirect=${encodeURIComponent(evil)}`)).status).toBe(400);

  });
  it('reads EXTENSION_IDS strictly', () => {
    const env = { MEMORY_DB: '1' };
    expect(loadConfig({ ...env, EXTENSION_IDS: '' }).allowedRedirects).toEqual(['labib://cloud/signed-in']);
    expect(() => loadConfig({ ...env, EXTENSION_IDS: 'evil.example' })).toThrow(/EXTENSION_IDS/);
  });
});

describe('codes by email', () => {
  it('are sent by the email service, to email addresses only', async () => {
    const sent: { url: string; body: { to: string; subject: string; text: string } }[] = [];
    const mailer = new CranlMailer({ apiKey: 'k', from: 'Labib <x@labib.bot>', baseUrl: 'https://mail.test', fetch: (async (url: string, init: RequestInit) => { sent.push({ url, body: JSON.parse(String(init.body)) }); return new Response(JSON.stringify({ sent: true })); }) as typeof fetch });
    const h = await harness({ OTP_SENDER: 'email', EMAIL_API_KEY: 'k' }, undefined, { messenger: new EmailMessenger(mailer) });
    expect((await h.call('POST', '/v1/auth/otp/request', { body: { identifier: 'm@example.com' } })).json).toEqual({ sent: true, ttlSeconds: 600 });
    const code = /\b(\d{6})\b/.exec(sent[0]!.body.text)![1]!;
    expect(sent[0]!.body.to).toBe('m@example.com');
    const v = await h.call('POST', '/v1/auth/otp/verify', { body: { identifier: 'm@example.com', code, device: { name: 'Chrome', platform: 'web' } } });
    expect(v.json.token).toMatch(/^cs_/);
    expect((await h.call('POST', '/v1/auth/otp/request', { body: { identifier: '0512345678' } })).status).toBe(400);
    expect(h.logs.join('\n')).not.toContain(code);
  });
  it('work in production with the email service, and are refused without it', () => {
    const prod = { NODE_ENV: 'production', SERVER_SECRET: 'x'.repeat(40), DATABASE_URL: 'postgres://x', CONNECT_TICKET_SECRET_HEX: 'ab'.repeat(32), PAYMENT_PROVIDER: 'edfapay', EDFAPAY_API_KEY: 'a', EDFAPAY_WEBHOOK_SECRET: 'b', COMPUTE_PROVIDER: 'cranl', CRANL_API_KEY: 'c' };
    expect(loadConfig({ ...prod, OTP_SENDER: 'email', EMAIL_API_KEY: 'k' }).otpSignIn).toBe(true);
    // said nothing about, they are on: customers have no other way in until Google is set up
    expect(loadConfig({ ...prod, EMAIL_API_KEY: 'k' }).otpSignIn).toBe(true);
    expect(loadConfig({ ...prod, EMAIL_API_KEY: 'k', OTP_SENDER: 'none' }).otpSignIn).toBe(false);
    expect(() => loadConfig({ ...prod, OTP_SENDER: 'email' })).toThrow(/EMAIL_API_KEY/);
    expect(() => loadConfig({ ...prod, OTP_SENDER: 'dev' })).toThrow(/OTP_SENDER=dev/);
  });
});

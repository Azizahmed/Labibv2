import { describe, expect, it } from 'vitest';
import { CloudTeamSchema } from '@appubot/protocol';
import { MailError } from '../src/adapters/messaging/mailer';
import { enrol, harness, type Harness } from './helpers';

/** an address somebody only typed (a sign-up with a password proves nothing) opens nothing that is meant for its owner */
const DEVICE = { name: 'Test Mac', platform: 'macos' };
const PW = 'correct horse battery';

const signUp = async (h: Harness, email: string, password = PW): Promise<string> => {
  const r = await h.call('POST', '/v1/auth/password/sign-up', { body: { email, password, device: DEVICE } });
  expect(r.status).toBe(200);
  return r.json.token as string;
};
const account = async (h: Harness, token: string) => (await h.call('GET', '/v1/account', { token })).json;

/** Alice's team, with an invite for `email` that nobody but its reader has seen */
async function invited(h: Harness, email = 'bob@acme.test') {
  const alice = await h.signIn('alice@acme.test');
  const co = await h.call('POST', '/v1/billing/checkout', { token: alice, body: { plan: 'team', interval: 'monthly', members: 4, teamName: 'Acme' } });
  await h.pay(co.json.sessionId);
  await h.work();
  const id = (await account(h, alice)).teams[0].id as string;
  const inv = await h.call('POST', `/v1/teams/${id}/invites`, { token: alice, body: { email } });
  expect(inv.status).toBe(200);
  const inviteId = inv.json.people.find((p: { status: string }) => p.status === 'invited').id as string;
  const secret = new URL(h.mail.invites.at(-1)!.link).searchParams.get('token')!;
  return { alice, id, inviteId, secret };
}

describe('an invite is for whoever has the address', () => {
  it('someone who registers an invited address with a password neither sees the invite nor joins the team', async () => {
    const h = await harness();
    const { id, inviteId } = await invited(h);
    const mallory = await signUp(h, 'bob@acme.test');
    expect((await account(h, mallory)).invites).toEqual([]);
    // even with the invite's id, however they came by it
    const accept = await h.call('POST', '/v1/invites/accept', { token: mallory, body: { inviteId } });
    expect([accept.status, accept.json.error?.code]).toEqual([403, 'email_unverified']);
    const decline = await h.call('POST', '/v1/invites/decline', { token: mallory, body: { inviteId } });
    expect([decline.status, decline.json.error?.code]).toEqual([403, 'email_unverified']);
    expect((await h.ctx.repo.teamInvites.get(inviteId))!.status).toBe('open');
    expect(await h.ctx.repo.teamMembers.count({ teamId: id })).toBe(1);
  });

  it('the secret in the emailed link still lets that address in, but doesn’t prove it for anything else', async () => {
    const h = await harness();
    const { id, secret } = await invited(h);
    const bob = await signUp(h, 'bob@acme.test');
    const ok = await h.call('POST', '/v1/invites/accept', { token: bob, body: { token: secret } });
    expect([ok.status, ok.json.id]).toEqual([200, id]);
    expect((await account(h, bob)).emailVerified).toBe(false);
    // and he can't send invites in that address's name, even as an admin
    await h.ctx.repo.teamMembers.update(`${id}:${(await account(h, bob)).id}`, { role: 'admin' });
    expect((await h.call('POST', `/v1/teams/${id}/invites`, { token: bob, body: { email: 'x@acme.test' } })).json.error.code).toBe('email_unverified');
    expect(h.mail.invites).toHaveLength(1);
  });

  it('a join code asks for a confirmed email too, since the admin decides by it, and an old request waits for that', async () => {
    const h = await harness();
    const { alice, id } = await invited(h);
    const { code } = (await h.call('POST', `/v1/teams/${id}/join-code`, { token: alice, body: {} })).json;
    const mallory = await signUp(h, 'carol@acme.test');
    expect((await h.call('POST', '/v1/join', { token: mallory, body: { code } })).json.error.code).toBe('email_unverified');
    const who = (await account(h, mallory)).id;
    await h.ctx.repo.joinRequests.insert({ id: 'jr_old', teamId: id, accountId: who, codeId: 'jc', at: h.now(), expiresAt: h.now() + 86_400_000, status: 'pending', answeredBy: null, answeredAt: null });
    expect((await h.call('GET', `/v1/teams/${id}/join-requests`, { token: alice })).json.requests).toEqual([]);
    expect((await h.call('POST', `/v1/teams/${id}/join-requests/jr_old`, { token: alice, body: { approve: true } })).status).toBe(409);
    await h.ctx.repo.accounts.update(who, { emailVerified: true });
    expect((await h.call('GET', `/v1/teams/${id}/join-requests`, { token: alice })).json.requests).toHaveLength(1);
  });
});

describe('confirming an email', () => {
  const ask = (h: Harness, token: string) => h.call('POST', '/v1/account/verify-email/request', { token, body: {} });
  const give = (h: Harness, token: string, body: Record<string, unknown>) => h.call('POST', '/v1/account/verify-email', { token, body });

  it('a code to the address, with the account’s password, confirms it: the invite shows, and nobody is signed out', async () => {
    const h = await harness();
    await invited(h);
    const bob = await signUp(h, 'bob@acme.test');
    h.advance(31_000);
    expect((await ask(h, bob)).json).toEqual({ sent: true, ttlSeconds: 600, waitSeconds: 30, emailVerified: false, password: true });
    expect(h.mail.otps.at(-1)).toMatchObject({ to: 'bob@acme.test', channel: 'email', purpose: 'verify' });
    const code = h.mail.lastCode('bob@acme.test')!;
    // a stranger who registered the address knows the password, not the code; the owner led into that account, the reverse
    const no = await give(h, bob, { code });
    expect([no.status, no.json.error.code, no.json.error.reason]).toEqual([400, 'invalid_request', 'password']);
    expect((await give(h, bob, { code: code === '000000' ? '111111' : '000000', password: PW })).json.error.reason).toBe('code');
    expect((await give(h, bob, { code: '12345', password: PW })).status).toBe(400);
    expect((await account(h, bob)).emailVerified).toBe(false);
    const ok = await give(h, bob, { code, password: PW });
    expect(ok.status).toBe(200);
    expect(ok.json).toMatchObject({ emailVerified: true, invites: [{ teamName: 'Acme' }] });
    expect(ok.json).not.toHaveProperty('confirmEmail');
    expect((await h.call('POST', '/v1/auth/password/sign-in', { body: { email: 'bob@acme.test', password: PW, device: DEVICE } })).status).toBe(200);
    expect((await ask(h, bob)).json).toMatchObject({ sent: false, emailVerified: true });
  });

  it('a code at sign-in proves it too, and takes the account from whoever registered it: password, sessions and links', async () => {
    const h = await harness();
    const squatter = await signUp(h, 'bob@acme.test');
    const link = new URL((await h.call('POST', '/v1/billing/portal', { token: squatter, body: {} })).json.url);
    const grant = await h.services.auth.issueGrant((await account(h, squatter)).id, { challenge: 'c'.repeat(43), state: 'state-1', redirect: 'labib://cloud/signed-in' });
    h.advance(31_000);
    const bob = await h.signIn('bob@acme.test');
    expect((await account(h, bob)).emailVerified).toBe(true);
    expect((await h.call('GET', '/v1/account', { token: squatter })).status).toBe(401);
    expect((await h.call('POST', '/v1/auth/password/sign-in', { body: { email: 'bob@acme.test', password: PW, device: DEVICE } })).status).toBe(401);
    expect(await h.ctx.repo.grants.count({ usedAt: null })).toBe(0);
    expect(grant.code).toBeTruthy();
    expect((await h.call('GET', link.pathname + link.search)).status).toBe(400);
  });

  /** a browser signed in to an account; its cookie follows what the server sets */
  const browser = async (h: Harness, email: string) => {
    const web = await h.services.auth.createSession((await h.ctx.repo.accounts.one({ email }))!, { name: 'Web', platform: 'web' });
    const b = {
      cookie: `__Host-labib_web=${web.token}`,
      page: async (lang: string) => (await h.call('GET', `/account?lang=${lang}`, { headers: { cookie: b.cookie } })).json as string,
      async post(path: string, body: object, site = 'same-origin') {
        const r = await h.call('POST', path, { headers: { cookie: b.cookie, 'sec-fetch-site': site }, body });
        const set = /__Host-labib_web=[^;]*/.exec(r.res.headers.get('set-cookie') ?? '');
        if (set) b.cookie = set[0];
        return r;
      },
    };
    return b;
  };

  it('is offered on the account page, from its own page only', async () => {
    const h = await harness();
    await signUp(h, 'bob@acme.test');
    const b = await browser(h, 'bob@acme.test');
    const page = await b.page('ar');
    expect(page).toContain('تأكيد البريد');
    // the sign-up sent a code: the field for it is there at once, and the status is said both ways
    expect(page).toContain('غير مؤكَّد');
    expect(page).toMatch(/<form id="v1" hidden>.*<form id="v2" novalidate>/s);
    expect(page).not.toMatch(/type="password"/);
    h.advance(31_000);
    expect((await b.post('/account/verify-email/request', {}, 'same-site')).status).toBe(403);
    expect((await b.post('/account/verify-email/request', {})).status).toBe(200);
    expect((await b.post('/account/verify-email', { code: h.mail.lastCode('bob@acme.test') })).json).toEqual({ ok: true });
    const after = await b.page('ar');
    expect(after).not.toContain('تأكيد البريد');
    expect(after).toMatch(/bob@acme\.test<\/bdi><small>مؤكَّد/);
    expect(await b.page('en')).toContain('>Verified<');
    expect((await h.call('POST', '/account/verify-email', { headers: { 'sec-fetch-site': 'same-origin' }, body: { code: '123456' } })).status).toBe(401);
  });

  it('there, a code alone makes an old account with a password the address’s owner’s: whoever chose the password is out', async () => {
    const h = await harness();
    // Mallory registered Bob's address and got Bob's browser signed in to that account
    const mallory = await signUp(h, 'bob@acme.test');
    const b = await browser(h, 'bob@acme.test');
    expect(await b.page('en')).toContain('other devices are signed out of this account');
    const before = b.cookie;
    const wrong = h.mail.lastCode('bob@acme.test') === '000000' ? '111111' : '000000';
    expect((await b.post('/account/verify-email', { code: wrong })).json.error.reason).toBe('code');
    expect((await h.call('GET', '/v1/account', { token: mallory })).status).toBe(200);
    expect((await b.post('/account/verify-email', { code: h.mail.lastCode('bob@acme.test') })).status).toBe(200);
    expect(b.cookie).not.toBe(before);
    expect(await b.page('en')).toContain('>Verified<');
    expect((await h.call('GET', '/v1/account', { token: mallory })).status).toBe(401);
    expect((await h.call('POST', '/v1/auth/password/sign-in', { body: { email: 'bob@acme.test', password: PW, device: DEVICE } })).status).toBe(401);
  });

  it('is not offered where no code can be sent, and the account works as before', async () => {
    const h = await harness({ OTP_SENDER: 'none' });
    const bob = await signUp(h, 'bob@acme.test');
    expect(h.mail.otps).toHaveLength(0);
    expect(await account(h, bob)).not.toHaveProperty('confirmEmail');
    const page = await (await browser(h, 'bob@acme.test')).page('en');
    expect(page).not.toMatch(/Not verified|verify-email/);
    expect((await ask(h, bob)).status).toBe(404);
    expect((await h.call('GET', '/v1/overview', { token: bob })).status).toBe(200);
  });
});

describe('the code a sign-up sends by itself', () => {
  it('goes to a new account’s address, and the apps know it is there', async () => {
    const h = await harness();
    const bob = await signUp(h, 'bob@acme.test');
    expect(h.mail.otps).toMatchObject([{ to: 'bob@acme.test', purpose: 'verify' }]);
    expect((await account(h, bob)).confirmEmail).toEqual({ password: true, codeUntil: expect.any(Number) });
    const ok = await h.call('POST', '/v1/account/verify-email', { token: bob, body: { code: h.mail.lastCode('bob@acme.test'), password: PW } });
    expect(ok.json.emailVerified).toBe(true);
    // an address that has an account is a sign-in: nothing more goes out
    await signUp(h, 'bob@acme.test');
    expect(h.mail.otps).toHaveLength(1);
  });

  it('keeps the limits: another one waits its 30 seconds, and one place can’t send to many mailboxes', async () => {
    const h = await harness();
    const bob = await signUp(h, 'bob@acme.test');
    const again = await h.call('POST', '/v1/account/verify-email/request', { token: bob, body: {} });
    expect([again.status, again.json.error.retryAfter]).toEqual([429, 30]);
    // the sign-ups go on; thirty emails from one place in fifteen minutes, the one refused above counted
    for (let i = 0; i < 31; i++) { await signUp(h, `p${i}@acme.test`); h.advance(20_000); }
    expect(h.mail.otps).toHaveLength(29);
  });

  it('an email that fails doesn’t fail the sign-up, names nobody in the log, and no code is said to be there', async () => {
    const h = await harness();
    h.mail.sendOtp = async () => { throw new MailError('the email was not sent (503 sends_frozen)'); };
    const bob = await signUp(h, 'bob@acme.test');
    expect((await account(h, bob)).confirmEmail).toEqual({ password: true });
    expect(h.logs.join('\n')).toContain('503 sends_frozen');
    expect(h.logs.join('\n')).not.toContain('bob@');
  });

  it('five wrong tries use the code up: the answer says to ask for a new one', async () => {
    const h = await harness();
    const bob = await signUp(h, 'bob@acme.test');
    const right = h.mail.lastCode('bob@acme.test')!;
    const wrong = right === '000000' ? '111111' : '000000';
    const give = async (code: string) => (await h.call('POST', '/v1/account/verify-email', { token: bob, body: { code, password: PW } })).json.error.reason;
    for (let i = 0; i < 5; i++) expect(await give(wrong)).toBe('code');
    expect(await give(right)).toBe('expired');
    expect((await account(h, bob)).confirmEmail).toEqual({ password: true });
  });
});

describe('an address our email comes back from', () => {
  const bounced = async () => { throw new MailError('the email was not sent (400 suppressed)', true, true); };

  it('is said to the person signed in with it, and to nobody else', async () => {
    const h = await harness();
    const bob = await signUp(h, 'bob@acme.test');
    h.advance(31_000);
    h.mail.sendOtp = bounced;
    const r = await h.call('POST', '/v1/account/verify-email/request', { token: bob, body: {} });
    expect([r.status, r.json.error.reason]).toEqual([400, 'undeliverable']);
    expect(r.json.error.message).toContain('support@');
    h.advance(31_000);
    for (const identifier of ['bob@acme.test', 'nobody@acme.test']) {
      const out = await h.call('POST', '/v1/auth/otp/request', { body: { identifier } });
      expect([out.status, out.json]).toEqual([200, { sent: true, ttlSeconds: 600 }]);
    }
  });
});

describe('other lists of emails', () => {
  it('an operator’s address registered by someone else opens no panel, until it is confirmed', async () => {
    const h = await harness({ PANEL_OPERATORS: 'owner@example.com' });
    await signUp(h, 'owner@example.com');
    const code = await enrol(h, 'owner@example.com');
    const login = () => h.call('POST', '/v1/admin/login', { body: { email: 'owner@example.com', password: PW, code: code() } });
    expect((await login()).status).toBe(401);
    await h.ctx.repo.accounts.update((await h.ctx.repo.accounts.one({ email: 'owner@example.com' }))!.id, { emailVerified: true });
    expect((await login()).json.operator.role).toBe('owner');
  });

  it('“Send to my Labib apps” reaches no app of an account whose address isn’t confirmed, and says nothing about it', async () => {
    const h = await harness();
    await signUp(h, 'bob@acme.test');
    const r = await h.services.appRequests.create('bob@acme.test', { challenge: 'c'.repeat(43), publicKey: 'k'.repeat(43), device: { name: 'Chrome', platform: 'web' } as never });
    expect(r.ttlSeconds).toBe(180);
    expect((await h.ctx.repo.appRequests.find({}))[0]!.accountId).toBeNull();
  });
});

describe('email that people cause', () => {
  it('an invite whose email fails stands, tells the admins, and goes out when resent', async () => {
    const h = await harness();
    const real = h.mail.sendInvite.bind(h.mail);
    h.mail.sendInvite = async () => { throw new Error('the email was not sent (422 domain_not_verified)'); };
    const alice = await h.signIn('alice@acme.test');
    const co = await h.call('POST', '/v1/billing/checkout', { token: alice, body: { plan: 'team', interval: 'monthly', members: 4, teamName: 'Acme' } });
    await h.pay(co.json.sessionId);
    const id = (await account(h, alice)).teams[0].id as string;
    const r = await h.call('POST', `/v1/teams/${id}/invites`, { token: alice, body: { email: 'bob@acme.test' } });
    expect(r.status).toBe(200);
    const row = CloudTeamSchema.parse(r.json).people.find((p) => p.status === 'invited')!;
    expect(row.mailFailed).toBe(true);
    expect(h.logs.join('\n')).toContain('422 domain_not_verified');
    expect(h.logs.join('\n')).not.toContain('bob@');
    h.mail.sendInvite = real;
    const again = await h.call('POST', `/v1/teams/${id}/invites/${row.id}/resend`, { token: alice, body: {} });
    expect(again.json.people.find((p: { id: string }) => p.id === row.id)).not.toHaveProperty('mailFailed');
    expect(h.mail.invites).toHaveLength(1);
  });

  it('one address gets five invite emails an hour at most, and a refused resend leaves the last link working', async () => {
    const h = await harness();
    const { alice, id, inviteId } = await invited(h);
    const resend = () => h.call('POST', `/v1/teams/${id}/invites/${inviteId}/resend`, { token: alice, body: {} });
    for (let i = 0; i < 4; i++) expect((await resend()).status).toBe(200);
    expect((await resend()).json.error).toMatchObject({ code: 'rate_limited', retryAfter: expect.any(Number) });
    // nor by taking it back and inviting again
    await h.call('POST', `/v1/teams/${id}/invites/${inviteId}/revoke`, { token: alice, body: {} });
    expect((await h.call('POST', `/v1/teams/${id}/invites`, { token: alice, body: { email: 'bob@acme.test' } })).status).toBe(429);
    expect(h.mail.invites).toHaveLength(5);
    h.advance(61 * 60_000);
    expect((await h.call('POST', `/v1/teams/${id}/invites`, { token: alice, body: { email: 'bob@acme.test' } })).status).toBe(200);
  });

  it('codes: twenty a day to an address, thirty in fifteen minutes from one place', async () => {
    const h = await harness();
    const ask = (identifier: string) => h.call('POST', '/v1/auth/otp/request', { body: { identifier } });
    for (let i = 0; i < 20; i++) { expect((await ask('bob@acme.test')).status).toBe(200); h.advance(6 * 60_000); }
    expect((await ask('bob@acme.test')).status).toBe(429);
    h.advance(24 * 3_600_000);
    expect((await ask('bob@acme.test')).status).toBe(200);
    const other = await harness();
    const statuses: number[] = [];
    for (let i = 0; i < 31; i++) { statuses.push((await other.call('POST', '/v1/auth/otp/request', { body: { identifier: `p${i}@acme.test` } })).status); other.advance(5_000); }
    expect(statuses.filter((s) => s === 200)).toHaveLength(30);
    expect(statuses.at(-1)).toBe(429);
  });

  it('a code that couldn’t be sent says so', async () => {
    const h = await harness();
    h.mail.sendOtp = async () => { throw new Error('the email service did not answer'); };
    const r = await h.call('POST', '/v1/auth/otp/request', { body: { identifier: 'bob@acme.test' } });
    expect([r.status, r.json.error.code]).toEqual([502, 'provider_error']);
  });
});

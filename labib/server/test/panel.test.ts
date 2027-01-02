import { afterEach, describe, expect, it } from 'vitest';
import { panelEnrolCommand } from '../src/admin/panelEnrol';
import { loadConfig, parsePanelOperators } from '../src/config';
import { base32Encode, openSecret, sealSecret, totpAt, totpStep, TOTP_STEP_MS } from '../src/panel/totp';
import { MINUTE, sha256hex } from '../src/util';
import { pgRepo } from '../src/db/repo';
import { ADMIN_PW, admin, enrol, harness, pgSchemaUrl, SECRET, subscribe, withPassword, type Harness } from './helpers';

/** the operators' panel (src/panel): who gets in, what it shows and never shows, the changes it makes, the record of them, and where its old address leads */
const OWNER = 'owner@example.com';
const VIEWER = 'staff@example.com';
const HOST_TOKEN = 'host-token-0000-0000-0000-0000-0000-0000';
const HOSTS = JSON.stringify([{ name: 'host1', url: 'https://host1.test', token: HOST_TOKEN }, { name: 'host2', url: 'https://host2.test', token: HOST_TOKEN }]);
const hostFetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input);
  if (url !== 'https://host1.test/v1/info') throw new Error('connect ECONNREFUSED');
  if ((init?.headers as Record<string, string>).authorization !== `Bearer ${HOST_TOKEN}`) return new Response('{}', { status: 401 });
  return Response.json({ computers: 3, running: 2, maxComputers: 6, memAvailableMb: 5120, diskFreeMb: 92_160, image: 'labib-computer:latest', imagePresent: true });
}) as typeof fetch;

let open: Harness[] = [];
afterEach(async () => { for (const h of open) await h.close(); open = []; });

async function start(env: Record<string, string> = {}, pgUrl?: string): Promise<Harness> {
  const h = await harness({ PANEL_OPERATORS: `${OWNER},${VIEWER}=viewer`, COMPUTE_HOSTS: HOSTS, ...env }, pgUrl ? await pgRepo(pgUrl) : undefined, { hostFetch });
  open.push(h);
  return h;
}
const login = (h: Harness, body: { email?: string; password?: string; code?: string }) => h.call('POST', '/v1/admin/login', { body: { email: OWNER, password: ADMIN_PW, ...body } });
const wrongFor = (code: string): string => (code === '000000' ? '000001' : '000000');
/** every address the console reads, but the two that name somebody */
const READS = ['/v1/admin/me', '/v1/admin/overview', '/v1/admin/customers', '/v1/admin/teams', '/v1/admin/payments', '/v1/admin/servers', '/v1/admin/moves', '/v1/admin/audit'];

describe('the authenticator code', () => {
  it('matches RFC 6238 and refuses a code already used', () => {
    const secret = base32Encode(Buffer.from('12345678901234567890'));
    expect(totpAt(secret, Math.floor(59_000 / TOTP_STEP_MS))).toBe('287082');
    expect(totpAt(secret, Math.floor(1_111_111_109_000 / TOTP_STEP_MS))).toBe('081804');
    const now = 1_111_111_109_000, step = Math.floor(now / TOTP_STEP_MS);
    expect(totpStep(secret, '081804', now)).toBe(step);
    expect(totpStep(secret, '081804', now + TOTP_STEP_MS)).toBe(step); // a slow phone: the step before still passes
    expect(totpStep(secret, '081804', now + 2 * TOTP_STEP_MS)).toBeNull();
    expect(totpStep(secret, '081804', now, step)).toBeNull(); // used already
    expect(totpStep(secret, '08180', now)).toBeNull();
  });
  it('is kept sealed under the server secret', () => {
    const sealed = sealSecret(SECRET, 'JBSWY3DPEHPK3PXP');
    expect(sealed).not.toContain('JBSWY3DPEHPK3PXP');
    expect(openSecret(SECRET, sealed)).toBe('JBSWY3DPEHPK3PXP');
    expect(openSecret(`${SECRET}-rotated`, sealed)).toBeNull();
  });
});

describe('PANEL_OPERATORS', () => {
  it('reads emails and roles and refuses anything else', () => {
    expect(parsePanelOperators(' Owner@Example.com , staff@example.com=viewer ')).toEqual([{ email: OWNER, role: 'owner' }, { email: VIEWER, role: 'viewer' }]);
    expect(parsePanelOperators('')).toEqual([]);
    for (const bad of ['not-an-email', 'a@b.co=admin', 'a@b.co,a@b.co']) expect(() => loadConfig({ MEMORY_DB: '1', PANEL_OPERATORS: bad })).toThrow(/PANEL_OPERATORS/);
  });
});

describe('the old address, /panel', () => {
  const go = (h: Harness, path: string, headers: Record<string, string> = {}, method = 'GET') => h.app.request(path, { method, headers: { accept: 'text/html', ...headers } });

  it('sends every page of the old panel to the one on the website, in the language that fits', async () => {
    const h = await start();
    const AR = 'https://web.test/admin/', EN = 'https://web.test/en/admin/';
    for (const p of ['/panel', '/panel/', '/panel/sign-in', '/panel/customers', '/panel/customers/acc_1', '/panel/teams/tm_1', '/panel/payments?before=5', '/panel/servers', '/panel/audit', '/panel/a/b/c']) {
      const r = await go(h, p);
      expect([r.status, r.headers.get('location'), r.headers.get('cache-control')], p).toEqual([302, EN, 'no-store']);
      expect((await go(h, p, { 'accept-language': 'ar-SA,ar;q=0.9' })).headers.get('location'), p).toBe(AR);
    }
    // the language asked for, then the one the old panel or a page of ours remembers, then the browser's
    expect((await go(h, '/panel?lang=ar')).headers.get('location')).toBe(AR);
    expect((await go(h, '/panel?lang=en', { 'accept-language': 'ar', cookie: 'labib_panel_lang=ar' })).headers.get('location')).toBe(EN);
    expect((await go(h, '/panel', { cookie: 'labib_panel_lang=ar' })).headers.get('location')).toBe(AR);
    expect((await go(h, '/panel', { cookie: 'labib_panel_lang=//evil.test' })).headers.get('location')).toBe(EN);
  });

  it('goes nowhere but there, whatever the request says, and signs nobody in', async () => {
    const h = await start();
    await admin(h, OWNER);
    for (const p of ['/panel?next=https://evil.test', '/panel//evil.test', '/panel/%2F%2Fevil.test', '/panel/..%2f..%2fevil', '/panel?lang=//evil.test', '/panel/https://evil.test/']) {
      expect((await go(h, p, { host: 'evil.test', 'x-forwarded-host': 'evil.test', referer: 'https://evil.test/' })).headers.get('location'), p).toBe('https://web.test/en/admin/');
    }
    // a form still open in an old tab: the browser follows with a GET, without what was typed
    for (const p of ['/panel/sign-in', '/panel/verify', '/panel/sign-out', '/panel/customers/acc_1/suspend']) {
      const r = await h.app.request(p, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ email: OWNER, password: ADMIN_PW, code: '000000' }).toString() });
      expect([r.status, r.headers.get('location'), r.headers.get('set-cookie'), await r.text()], p).toEqual([303, 'https://web.test/en/admin/', null, '']);
    }
    // the website's address is not under /panel, so it can't come back here even when both are one origin
    const one = await start({ WEB_URL: 'https://api.test/' });
    expect((await go(one, '/panel')).headers.get('location')).toBe('https://api.test/en/admin/');
    expect((await go(one, '/en/admin/')).status).toBe(404);
    // and nothing else moved
    expect((await go(h, '/panels')).status).toBe(404);
  });

  it('is a 404 like any other where nobody is an operator', async () => {
    const h = await start({ PANEL_OPERATORS: '' });
    for (const p of ['/panel', '/panel/sign-in', '/panel/customers']) expect((await go(h, p)).status).toBe(404);
  });
});

describe('who gets in', () => {
  it('answers 404 everywhere when no operator is listed', async () => {
    const h = await start({ PANEL_OPERATORS: '' });
    await withPassword(h, OWNER);
    expect((await login(h, {})).status).toBe(404);
    for (const p of READS) expect((await h.call('GET', p)).status, p).toBe(404);
  });

  it('an operator with an authenticator signs in with the password and its code, and not without', async () => {
    const h = await start();
    await subscribe(h, 'buyer@example.com');
    await withPassword(h, OWNER);
    const code = await enrol(h, OWNER);
    // the password alone asks for the code, and opens nothing
    const first = await login(h, {});
    expect([first.status, first.json]).toEqual([200, { step: 'totp', email: OWNER, role: 'owner' }]);
    for (const c of [wrongFor(code()), '', 'abcdef', '12345']) {
      const r = await login(h, { code: c });
      expect(r.json.token, c).toBeUndefined();
      expect(r.json.panelToken, c).toBeUndefined();
    }
    expect(await h.ctx.repo.panelSessions.count({})).toBe(0);
    const used = code();
    const ok = await login(h, { code: used });
    expect(ok.json).toEqual({ token: expect.stringMatching(/^cs_/), panelToken: expect.stringMatching(/^ps_/), operator: { email: OWNER, role: 'owner', totpEnrolled: true } });
    const list = await h.call('GET', '/v1/admin/customers', { token: ok.json.token, headers: { 'x-panel-token': ok.json.panelToken } });
    expect(list.json.rows.map((r: { email: string }) => r.email)).toContain('buyer@example.com');
    // each code works once (the one used, kept: a new one is made when 30 seconds turn over meanwhile)
    const again = await login(h, { code: used });
    expect([again.status, again.json.error.code]).toEqual([401, 'badCode']);
    expect((await h.ctx.repo.panelAudit.find({ operator: OWNER }, { orderBy: ['at', 'asc'] })).map((a) => a.action)).toEqual(['sign_in.refused', 'sign_in.refused', 'sign_in.refused', 'sign_in', 'sign_in.refused']);
  });

  it('an operator with no authenticator is refused, told the command to run first, and let in once it is run', async () => {
    const h = await start();
    await withPassword(h, OWNER);
    for (const body of [{}, { code: '123456' }]) {
      const r = await login(h, body);
      expect([r.status, r.json.error.code]).toEqual([403, 'notEnrolled']);
      expect(r.json.error.message).toContain('pnpm --filter @labib/server panel-enrol owner@example.com');
      expect(JSON.stringify(r.json)).not.toMatch(/cs_|ps_/);
    }
    expect(await h.ctx.repo.panelSessions.count({})).toBe(0);
    expect(await h.ctx.repo.sessions.count({})).toBe(0);
    expect((await h.ctx.repo.panelAudit.find({ operator: OWNER })).map((a) => [a.action, a.detail])).toEqual([['sign_in.refused', { reason: 'no authenticator' }], ['sign_in.refused', { reason: 'no authenticator' }]]);
    const code = await enrol(h, OWNER);
    expect((await login(h, { code: code() })).json.operator).toMatchObject({ email: OWNER, totpEnrolled: true });
  });

  it('an authenticator the server can no longer read is none', async () => {
    const h = await start();
    await withPassword(h, OWNER);
    await enrol(h, OWNER);
    const row = (await h.ctx.repo.panelOperators.one({ email: OWNER }))!;
    await h.ctx.repo.panelOperators.update(row.id, { secret: sealSecret(`${SECRET}-before`, 'JBSWY3DPEHPK3PXP') });
    expect((await login(h, {})).json.error.code).toBe('notEnrolled');
    const code = await enrol(h, OWNER, '--replace');
    expect((await login(h, { code: code() })).status).toBe(200);
  });

  it('a session opened before without an authenticator is over', async () => {
    const h = await start();
    const id = await withPassword(h, OWNER);
    const web = await h.services.auth.createSession((await h.ctx.repo.accounts.get(id))!, { name: 'Admin Web Console', platform: 'web' });
    // as the server of before opened one
    const now = h.now();
    await h.ctx.repo.panelSessions.insert({ id: sha256hex('ps_from_before'), email: OWNER, accountId: id, webSessionId: web.session.id, createdAt: now, expiresAt: now + 60 * MINUTE, lastSeenAt: now, revokedAt: null });
    const ask = () => h.call('GET', '/v1/admin/customers', { token: web.token, headers: { 'x-panel-token': 'ps_from_before' } });
    expect((await ask()).status).toBe(401);
    // nor does enrolling bring it back to life
    await enrol(h, OWNER);
    expect((await ask()).status).toBe(401);
  });

  it('a customer, a wrong password and a stranger get one answer, and no session', async () => {
    const h = await start();
    await withPassword(h, OWNER);
    await withPassword(h, 'customer@example.com');
    const suspended = await withPassword(h, 'gone@example.com');
    await h.ctx.repo.accounts.update(suspended, { suspended: true });
    const answers = [];
    for (const body of [{ email: 'customer@example.com' }, { password: 'not the password at all' }, { email: 'nobody@example.com' }, { email: 'gone@example.com' }, { email: 'not an email' }]) answers.push(await login(h, body));
    for (const a of answers) expect([a.status, a.json]).toEqual([401, answers[0]!.json]);
    expect(await h.ctx.repo.sessions.count({})).toBe(0);
    // ten tries at one account in ten minutes, the right password among them
    for (let i = 0; i < 10; i += 1) await login(h, { password: 'not the password at all' });
    expect((await login(h, {})).status).toBe(429);
  });

  it('shows a customer nothing, and takes a panel token only with the session it was opened on', async () => {
    const h = await start();
    const a = await admin(h, OWNER);
    const customer = await h.signIn('someone@example.com');
    const second = await h.services.auth.createSession((await h.ctx.repo.accounts.one({ email: OWNER }))!, { name: 'Web', platform: 'web' });
    for (const p of READS) {
      expect((await h.call('GET', p)).status, p).toBe(401);
      expect((await h.call('GET', p, { token: customer })).status, p).toBe(401);
      expect((await h.call('GET', p, { token: customer, headers: { 'x-panel-token': a.panelToken } })).status, p).toBe(404);
      expect((await h.call('GET', p, { token: a.token })).status, p).toBe(401);
      expect((await h.call('GET', p, { token: second.token, headers: { 'x-panel-token': a.panelToken } })).status, p).toBe(401);
      expect((await a.call('GET', p)).status, p).toBe(200);
    }
  });

  it('closes after half an hour idle, on leaving, and when the operator is taken off the list', async () => {
    const h = await start();
    const a = await admin(h, OWNER);
    h.advance(29 * MINUTE);
    expect((await a.call('GET', '/v1/admin/me')).status).toBe(200);
    h.advance(31 * MINUTE);
    expect((await a.call('GET', '/v1/admin/me')).status).toBe(401);
    const b = await admin(h, VIEWER);
    expect((await b.call('POST', '/v1/admin/logout', {})).status).toBe(200);
    expect((await b.call('GET', '/v1/admin/me')).status).toBe(401);
    expect((await h.ctx.repo.panelAudit.find({ operator: VIEWER, action: 'sign_out' })).length).toBe(1);
    h.advance(MINUTE);
    await a.signIn();
    h.ctx.config.panelOperators.length = 0;
    expect((await a.call('GET', '/v1/admin/me')).status).toBe(404);
  });

  it('stops guessing after five wrong codes', async () => {
    const h = await start();
    await withPassword(h, OWNER);
    const code = await enrol(h, OWNER);
    const wrong = wrongFor(code());
    for (let i = 0; i < 5; i += 1) expect((await login(h, { code: wrong })).status).toBe(401);
    const r = await login(h, { code: code() });
    expect([r.status, r.json.error.code]).toEqual([429, 'tooManyCodes']);
  });

  it('counts wrong codes only: a right one starts the count again', async () => {
    const h = await start();
    await withPassword(h, OWNER);
    const code = await enrol(h, OWNER);
    for (let i = 0; i < 4; i += 1) {
      expect((await login(h, { code: wrongFor(code()) })).status).toBe(401);
      expect((await login(h, { code: code() })).status).toBe(200);
      h.advance(30_000);
    }
  });

  it('enrols only listed operators, once unless told to replace', async () => {
    const h = await start();
    await expect(panelEnrolCommand(h.services, ['stranger@example.com'])).rejects.toThrow(/PANEL_OPERATORS/);
    await expect(panelEnrolCommand(h.services, [])).rejects.toThrow(/usage/);
    const a = await admin(h, OWNER);
    await expect(panelEnrolCommand(h.services, [OWNER])).rejects.toThrow(/--replace/);
    const said = await panelEnrolCommand(h.services, [OWNER, '--replace']);
    expect(said).toContain('otpauth://totp/Labib%3Aowner%40example.com?secret=');
    // it says where to sign in: the website, in either language
    expect(said).toContain('https://web.test/en/admin/');
    expect(said).not.toContain('/panel');
    // the old authenticator's session ends with it
    expect((await a.call('GET', '/v1/admin/me')).status).toBe(401);
    expect((await h.ctx.repo.panelOperators.one({ email: OWNER }))!.secret).toMatch(/^v1\./);
  });

  it('answers only Labib’s own pages across sites', async () => {
    const h = await start();
    const from = async (origin: string) => (await h.app.request('/v1/admin/login', { method: 'OPTIONS', headers: { origin } })).headers.get('access-control-allow-origin');
    expect(await from('https://web.test')).toBe('https://web.test');
    for (const o of ['https://evil.test', 'https://web.test.evil.test', 'null']) expect(await from(o), o).toBeNull();
  });
});

describe('what the panel shows', () => {
  it('counts customers, paying customers and the monthly income', async () => {
    const h = await start();
    await subscribe(h, 'a@example.com', { plan: 'starter', interval: 'monthly' });
    await subscribe(h, 'b@example.com', { plan: 'pro', interval: 'yearly' });
    await h.signIn('free@example.com');
    const a = await admin(h, OWNER);
    // 89 a month, and a yearly Pro (1,990) counted as a twelfth; the operator's own account is no customer
    expect((await a.call('GET', '/v1/admin/overview')).json.overview).toMatchObject({ customers: 3, staffAccounts: 1, payingCustomers: 2, trials: 0, pastDue: 0, monthlyHalalas: 8_900 + 16_583, received30Halalas: 8_900 + 199_000, computers: 2, computersRunning: 2, suspended: 0 });
  });

  it('lists customers, teams and payments with what their pages say, and searches by email', async () => {
    const h = await start();
    const { orderId } = await subscribe(h, 'a@example.com');
    await subscribe(h, 'lead@example.com', { plan: 'team', interval: 'monthly', members: 3, teamName: 'Acme' });
    const a = await admin(h, OWNER);
    const emails = async (q = '') => (await a.call('GET', `/v1/admin/customers${q}`)).json.rows.map((r: { email: string }) => r.email);
    expect(await emails()).toEqual(expect.arrayContaining(['a@example.com', 'lead@example.com']));
    expect(await emails('?q=LEAD')).toEqual(['lead@example.com']);
    const id = (await h.ctx.repo.accounts.one({ email: 'a@example.com' }))!.id;
    expect((await a.call('GET', `/v1/admin/customers/${id}`)).json).toMatchObject({
      line: { plan: { plan: 'starter', interval: 'monthly', periodEnd: expect.any(Number) } }, emailVerified: true, payments: [{ id: orderId, amount: 8_900 }],
      computer: { cpu: 2, memoryGb: 4, diskGb: 12, lastActiveAt: expect.any(Number) }, teams: [], history: [], canSuspend: true,
    });
    expect((await a.call('GET', '/v1/admin/customers/acc_nobody')).status).toBe(404);
    const team = (await h.ctx.repo.teams.find({}))[0]!;
    expect((await a.call('GET', '/v1/admin/teams')).json.items).toMatchObject([{ name: 'Acme', members: 1, archived: false }]);
    expect((await a.call('GET', `/v1/admin/teams/${team.id}`)).json).toMatchObject({ team: { name: 'Acme' }, members: [{ email: 'lead@example.com', role: 'admin' }], openInvites: 0 });
    expect((await a.call('GET', '/v1/admin/payments')).json.rows).toMatchObject([{ email: 'lead@example.com' }, { id: orderId, accountId: id, amount: 8_900, refundedHalalas: 0, notApplied: false }]);
    // a refund needs a reason, the order's number typed and a fresh code (ops.test.ts): the address alone does nothing
    expect((await a.call('POST', `/v1/admin/payments/${orderId}/refund`, {})).status).toBe(400);
  });

  it('shows each server as its hostd reports it, and says when one does not answer', async () => {
    const h = await start();
    await subscribe(h, 'a@example.com');
    const c = (await h.ctx.repo.computers.find({}))[0]!;
    await h.ctx.repo.computers.update(c.id, { providerId: 'host1:abc' });
    const a = await admin(h, OWNER);
    const [one, two] = (await a.call('GET', '/v1/admin/servers')).json.items;
    expect(one).toMatchObject({ name: 'host1', reachable: true, computers: 3, running: 2, maxComputers: 6, memAvailableMb: 5120, diskFreeMb: 92_160, image: 'labib-computer:latest', imagePresent: true, placed: 1 });
    expect(two).toMatchObject({ name: 'host2', reachable: false, running: null, placed: 0 });
  });

  it('never shows a secret: no card token, computer key, address, session or host token in any answer', async () => {
    const h = await start();
    const { token } = await subscribe(h, 'a@example.com');
    await subscribe(h, 'lead@example.com', { plan: 'team', interval: 'monthly', members: 3, teamName: 'Acme' });
    const id = (await h.ctx.repo.accounts.one({ email: 'a@example.com' }))!.id;
    const sub = (await h.ctx.repo.subscriptions.one({ ownerId: id }))!;
    await h.ctx.repo.subscriptions.update(sub.id, { recurringToken: 'CARD-TOKEN-SECRET' });
    const comp = (await h.ctx.repo.computers.one({ ownerId: id }))!;
    await h.ctx.repo.computers.update(comp.id, { controlKey: 'CONTROL-KEY-SECRET', publicUrl: 'https://private-address.c.test' });
    const a = await admin(h, OWNER);
    const team = (await h.ctx.repo.teams.find({}))[0]!;
    const sealed = (await h.ctx.repo.panelOperators.one({ email: OWNER }))!.secret;
    for (const p of [...READS, `/v1/admin/customers/${id}`, `/v1/admin/teams/${team.id}`]) {
      const r = await a.call('GET', p);
      expect(r.status, p).toBe(200);
      const text = JSON.stringify(r.json);
      for (const secret of ['CARD-TOKEN-SECRET', 'CONTROL-KEY-SECRET', 'private-address', token, HOST_TOKEN, SECRET, sealed, 'cs_', 'ps_']) expect(text, `${p} shows ${secret}`).not.toContain(secret);
    }
  });

  it('names every field of a customer, whether their email is confirmed among them, and nothing else of the row', async () => {
    const h = await start();
    const PW = 'correct horse battery';
    const signUp = (email: string) => h.call('POST', '/v1/auth/password/sign-up', { body: { email, password: PW, device: { name: 'Mac', platform: 'macos' } } });
    await signUp(OWNER);
    await h.ctx.repo.accounts.update((await h.ctx.repo.accounts.one({ email: OWNER }))!.id, { emailVerified: true });
    await signUp('typed@example.com');
    const panel = h.services.panel;
    const LINE = ['createdAt', 'deleted', 'email', 'emailVerified', 'id', 'name', 'plan', 'staff', 'status', 'suspended'];
    const { rows } = await panel.customers();
    for (const r of rows) expect(Object.keys(r).filter((k) => r[k as keyof typeof r] !== undefined || k === 'status').sort()).toEqual(LINE);
    expect(Object.fromEntries(rows.map((r) => [r.email, r.emailVerified]))).toMatchObject({ [OWNER]: true, 'typed@example.com': false });
    const d = (await panel.customer(rows.find((r) => r.email === 'typed@example.com')!.id))!;
    expect([d.emailVerified, d.line.emailVerified]).toEqual([false, false]);
    expect(Object.keys(d).sort()).toEqual(['computer', 'devices', 'emailVerified', 'history', 'isOperator', 'line', 'locale', 'payments', 'phone', 'staff', 'teams', 'timeZone']);
  });
});

describe('suspending a customer', () => {
  it('takes the customer’s email and a reason, stops their sessions, and is written down', async () => {
    const h = await start();
    const { token } = await subscribe(h, 'a@example.com');
    const id = (await h.ctx.repo.accounts.one({ email: 'a@example.com' }))!.id;
    const a = await admin(h, OWNER);
    const at = `/v1/admin/customers/${id}`;
    // each missing piece is refused, in words an older console can show as they are, and changes nothing
    const wrong = await a.call('POST', `${at}/suspend`, { reason: 'abuse report 12', confirm: 'wrong@example.com' });
    expect([wrong.status, wrong.json.error]).toEqual([400, { code: 'confirmMismatch', message: 'What you typed doesn’t match.' }]);
    expect((await a.call('POST', `${at}/suspend`, { reason: '', confirm: 'a@example.com' })).status).toBe(400);
    expect((await h.call('POST', `${at}/suspend`, { token: a.token, body: { reason: 'abuse report 12', confirm: 'a@example.com' } })).status).toBe(401);
    expect((await a.call('POST', `${at}/unsuspend`, { reason: 'not suspended', confirm: 'a@example.com' })).json.error.code).toBe('notSuspended');
    expect((await h.ctx.repo.accounts.get(id))!.suspended).toBe(false);
    expect((await h.call('GET', '/v1/account', { token })).status).toBe(200);

    expect((await a.call('POST', `${at}/suspend`, { reason: 'abuse report 12', confirm: 'A@Example.com' })).status).toBe(200);
    expect((await h.ctx.repo.accounts.get(id))!.suspended).toBe(true);
    expect((await h.call('GET', '/v1/account', { token })).json.error.code).toBe('suspended');
    const row = { operator: OWNER, action: 'customer.suspend', targetKind: 'account', targetId: id, detail: { reason: 'abuse report 12' } };
    expect((await a.call('GET', at)).json).toMatchObject({ line: { suspended: true }, history: [row] });
    expect((await a.call('GET', '/v1/admin/audit')).json.items).toEqual(expect.arrayContaining([expect.objectContaining(row)]));

    expect((await a.call('POST', `${at}/unsuspend`, { reason: 'cleared after review', confirm: 'a@example.com' })).status).toBe(200);
    expect((await h.call('GET', '/v1/account', { token })).status).toBe(200);
    expect((await h.ctx.repo.panelAudit.count({ action: 'customer.unsuspend', targetId: id }))).toBe(1);
  });

  it('is the owner’s to do: a viewer reads only, and an operator’s own account can’t be locked out', async () => {
    const h = await start();
    await subscribe(h, 'a@example.com');
    const id = (await h.ctx.repo.accounts.one({ email: 'a@example.com' }))!.id;
    const staff = await admin(h, VIEWER);
    expect((await staff.call('GET', `/v1/admin/customers/${id}`)).json).toMatchObject({ line: { email: 'a@example.com' }, canSuspend: false, canDelete: false });
    expect((await staff.call('POST', `/v1/admin/customers/${id}/suspend`, { reason: 'trying anyway', confirm: 'a@example.com' })).json.error.code).toBe('readOnly');
    expect((await h.ctx.repo.accounts.get(id))!.suspended).toBe(false);
    const owner = await admin(h, OWNER);
    const viewer = (await h.ctx.repo.accounts.one({ email: VIEWER }))!;
    expect((await owner.call('POST', `/v1/admin/customers/${viewer.id}/suspend`, { reason: 'locking the door', confirm: VIEWER })).status).toBe(409);
    expect((await h.ctx.repo.accounts.get(viewer.id))!.suspended).toBe(false);
    expect(await h.ctx.repo.panelAudit.count({ action: 'customer.suspend' })).toBe(0);
  });
});

/** the same panel on Postgres (its three tables made at start): skipped without DATABASE_URL, like test/pg.e2e.test.ts */
const pgUrl = await pgSchemaUrl();
describe.skipIf(!pgUrl)('the panel on Postgres', () => {
  it('signs an operator in, reads everything and suspends a customer', async () => {
    const h = await start({}, pgUrl!);
    const { token } = await subscribe(h, 'a@example.com');
    await subscribe(h, 'lead@example.com', { plan: 'team', interval: 'monthly', members: 3, teamName: 'Acme' });
    const id = (await h.ctx.repo.accounts.one({ email: 'a@example.com' }))!.id;
    const team = (await h.ctx.repo.teams.find({}))[0]!;
    const a = await admin(h, OWNER);
    // the operator's own account is no customer
    expect(await h.services.panel.overview()).toMatchObject({ customers: 2, staffAccounts: 1, payingCustomers: 2, teams: 1, monthlyHalalas: 8_900 + 19_900 + 2 * 7_500 });
    for (const p of [...READS, '/v1/admin/customers?q=example', `/v1/admin/customers/${id}`, `/v1/admin/teams/${team.id}`]) expect((await a.call('GET', p)).status, p).toBe(200);
    expect((await a.call('POST', `/v1/admin/customers/${id}/suspend`, { reason: 'abuse report 12', confirm: 'a@example.com' })).status).toBe(200);
    expect((await h.call('GET', '/v1/account', { token })).json.error.code).toBe('suspended');
    expect((await h.ctx.repo.panelAudit.find({ targetId: id }))[0]).toMatchObject({ operator: OWNER, action: 'customer.suspend', detail: { reason: 'abuse report 12' } });
    expect((await h.services.panel.overview()).suspended).toBe(1);
  });
});

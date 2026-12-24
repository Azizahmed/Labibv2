import { afterEach, describe, expect, it } from 'vitest';
import { panelEnrolCommand } from '../src/admin/panelEnrol';
import { loadConfig, parsePanelOperators } from '../src/config';
import { base32Encode, openSecret, sealSecret, totpAt, totpStep, TOTP_STEP_MS } from '../src/panel/totp';
import { MINUTE } from '../src/util';
import { pgRepo } from '../src/db/repo';
import { harness, pgSchemaUrl, SECRET, subscribe, type Harness } from './helpers';

/** the operator panel (src/panel): who gets in, what it shows and never shows, the one change it makes, and the record of it */
const OWNER = 'owner@example.com';
const VIEWER = 'staff@example.com';
const HOST_TOKEN = 'host-token-0000-0000-0000-0000-0000-0000';
const HOSTS = JSON.stringify([{ name: 'host1', url: 'https://host1.test', token: HOST_TOKEN }, { name: 'host2', url: 'https://host2.test', token: HOST_TOKEN }]);
const hostFetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input);
  if (url !== 'https://host1.test/v1/info') throw new Error('connect ECONNREFUSED');
  if ((init?.headers as Record<string, string>).authorization !== `Bearer ${HOST_TOKEN}`) return new Response('{}', { status: 401 });
  return Response.json({ computers: 3, running: 2, maxComputers: 6, memAvailableMb: 5120, image: 'labib-computer:latest', imagePresent: true });
}) as typeof fetch;

let open: Harness[] = [];
afterEach(async () => { for (const h of open) await h.close(); open = []; });

interface Visitor { cookie: string; get(path: string, headers?: Record<string, string>): Promise<{ status: number; html: string; res: Response }>; post(path: string, form: Record<string, string>): Promise<{ status: number; html: string; res: Response }>; csrf(): Promise<string> }

async function start(env: Record<string, string> = {}, pgUrl?: string) {
  const h = await harness({ PANEL_OPERATORS: `${OWNER},${VIEWER}=viewer`, COMPUTE_HOSTS: HOSTS, ...env }, pgUrl ? await pgRepo(pgUrl) : undefined, { hostFetch });
  open.push(h);
  /** a browser signed in to the account `email` (the usual web session), with its cookies kept between requests */
  const visitor = async (email: string): Promise<Visitor> => {
    if (!(await h.ctx.repo.accounts.one({ email }))) await h.signIn(email);
    const account = (await h.ctx.repo.accounts.one({ email }))!;
    const web = await h.services.auth.createSession(account, { name: 'Web', platform: 'web' });
    const v: Visitor = {
      cookie: `__Host-labib_web=${web.token}`,
      async get(path, headers = {}) {
        const res = await h.app.request(path, { headers: { cookie: v.cookie, ...headers } });
        return { status: res.status, html: await res.text(), res };
      },
      async post(path, form) {
        const res = await h.app.request(path, { method: 'POST', headers: { cookie: v.cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form).toString() });
        const set = res.headers.get('set-cookie');
        const m = set ? /labib_panel=([^;]*)/.exec(set) : null;
        if (m) v.cookie = `${v.cookie.replace(/; labib_panel=[^;]*/, '')}; labib_panel=${m[1]}`;
        return { status: res.status, html: await res.text(), res };
      },
      async csrf() { return /name="csrf" value="([0-9a-f]+)"/.exec((await v.get('/panel')).html)![1]!; },
    };
    return v;
  };
  /** enrol the operator's authenticator with the server's command and give back what makes its codes */
  const enrol = async (email: string): Promise<(offsetSteps?: number) => string> => {
    const out = await panelEnrolCommand(h.services, [email]);
    const secret = /secret: ([A-Z2-7]+)/.exec(out)![1]!;
    return (offset = 0) => totpAt(secret, Math.floor(h.now() / TOTP_STEP_MS) + offset);
  };
  /** an operator all the way in */
  const operator = async (email = OWNER): Promise<Visitor> => {
    const v = await visitor(email);
    const code = await enrol(email);
    expect((await v.post('/panel/verify', { csrf: await v.csrf(), code: code() })).status).toBe(303);
    return v;
  };
  return { h, visitor, enrol, operator };
}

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

describe('who gets in', () => {
  it('answers 404 everywhere when no operator is listed', async () => {
    const { h, visitor } = await start({ PANEL_OPERATORS: '' });
    const v = await visitor(OWNER);
    for (const p of ['/panel', '/panel/customers', '/panel/audit']) expect((await v.get(p)).status).toBe(404);
    expect((await h.app.request('/panel')).status).toBe(404);
  });

  it('sends a stranger to sign in, and shows a customer who is not an operator nothing at all', async () => {
    const { h, visitor } = await start();
    const anon = await h.app.request('/panel/customers');
    expect(anon.status).toBe(302);
    expect(anon.headers.get('location')).toBe('/sign-in?next=%2Fpanel&lang=en');
    const customer = await visitor('someone@example.com');
    for (const p of ['/panel', '/panel/customers', '/panel/payments', '/panel/servers']) expect((await customer.get(p)).status).toBe(404);
    expect((await customer.post('/panel/verify', { code: '000000', csrf: 'x' })).status).toBe(404);
  });

  it('asks an operator for a code before showing anything, and takes each code once', async () => {
    const { h, visitor, enrol } = await start();
    await subscribe(h, 'buyer@example.com');
    const v = await visitor(OWNER);
    // listed but with no authenticator: told to enrol on the server, and no way in
    const bare = await v.get('/panel/customers');
    expect(bare.status).toBe(200);
    expect(bare.html).toContain('panel-enrol');
    expect(bare.html).not.toContain('buyer@example.com');
    const code = await enrol(OWNER);
    const gate = await v.get('/panel/customers', { 'accept-language': 'ar' });
    expect(gate.html).toContain('dir="rtl"');
    expect(gate.html).toContain('رمز المصادقة');
    expect(gate.html).not.toContain('buyer@example.com');
    const csrf = await v.csrf();
    // a wrong code, a missing form token, then the right code
    const wrong = await v.post('/panel/verify', { csrf, code: code() === '000000' ? '000001' : '000000' });
    expect(wrong.status).toBe(401);
    expect((await v.post('/panel/verify', { csrf: 'nope', code: code() })).status).toBe(403);
    expect((await v.get('/panel/customers')).html).not.toContain('buyer@example.com');
    const good = code();
    const ok = await v.post('/panel/verify', { csrf, code: good });
    expect(ok.status).toBe(303);
    expect(ok.res.headers.get('set-cookie')).toMatch(/labib_panel=ps_[^;]+; Max-Age=43200; Path=\/panel; HttpOnly; Secure; SameSite=Strict/);
    expect((await v.get('/panel/customers')).html).toContain('buyer@example.com');
    // the same code again, from another browser on the same account: refused
    const second = await visitor(OWNER);
    expect((await second.post('/panel/verify', { csrf: await second.csrf(), code: good })).status).toBe(401);
    // the panel cookie alone is nothing: it rides on the account session it was opened with
    expect((await second.get('/panel/customers', { cookie: `${second.cookie}; ${/labib_panel=[^;]+/.exec(v.cookie)![0]}` })).html).not.toContain('buyer@example.com');
    const log = await h.ctx.repo.panelAudit.find({}, { orderBy: ['at', 'asc'] });
    expect(log.map((a) => [a.operator, a.action])).toEqual([['cli', 'operator.enrol'], [OWNER, 'sign_in.refused'], [OWNER, 'sign_in'], [OWNER, 'sign_in.refused']]);
  });

  it('closes after half an hour idle, on leaving, and when the operator is taken off the list', async () => {
    const { h, operator } = await start();
    const v = await operator();
    expect((await v.get('/panel')).html).toContain('Monthly income');
    h.advance(31 * MINUTE);
    expect((await v.get('/panel')).html).toContain('Authenticator code');
    const w = await operator(VIEWER);
    expect((await w.post('/panel/sign-out', { csrf: await w.csrf() })).status).toBe(303);
    expect((await w.get('/panel')).html).toContain('Authenticator code');
    h.ctx.config.panelOperators.length = 0;
    expect((await w.get('/panel')).status).toBe(404);
  });

  it('stops guessing after five wrong codes', async () => {
    const { visitor, enrol } = await start();
    const v = await visitor(OWNER);
    const code = await enrol(OWNER);
    const csrf = await v.csrf();
    const wrong = code() === '000000' ? '000001' : '000000';
    for (let i = 0; i < 5; i += 1) expect((await v.post('/panel/verify', { csrf, code: wrong })).status).toBe(401);
    expect((await v.post('/panel/verify', { csrf, code: code() })).status).toBe(429);
  });

  it('enrols only listed operators, once unless told to replace', async () => {
    const { h, operator } = await start();
    await expect(panelEnrolCommand(h.services, ['stranger@example.com'])).rejects.toThrow(/PANEL_OPERATORS/);
    await expect(panelEnrolCommand(h.services, [])).rejects.toThrow(/usage/);
    const v = await operator();
    await expect(panelEnrolCommand(h.services, [OWNER])).rejects.toThrow(/--replace/);
    expect(await panelEnrolCommand(h.services, [OWNER, '--replace'])).toContain('otpauth://totp/Labib%3Aowner%40example.com?secret=');
    // the old authenticator's session ends with it
    expect((await v.get('/panel')).html).toContain('Authenticator code');
    expect((await h.ctx.repo.panelOperators.one({ email: OWNER }))!.secret).toMatch(/^v1\./);
  });
});

describe('what the panel shows', () => {
  it('counts customers, paying customers and the monthly income, in both languages', async () => {
    const { h, operator } = await start();
    await subscribe(h, 'a@example.com', { plan: 'starter', interval: 'monthly' });
    await subscribe(h, 'b@example.com', { plan: 'pro', interval: 'yearly' });
    await h.signIn('free@example.com');
    const v = await operator();
    const o = await h.services.panel.overview();
    // 89 a month, and a yearly Pro (1,990) counted as a twelfth; the operator's own account is a customer too
    expect(o).toMatchObject({ customers: 4, payingCustomers: 2, trials: 0, pastDue: 0, monthlyHalalas: 8_900 + 16_583, received30Halalas: 8_900 + 199_000, computers: 2, computersRunning: 2, suspended: 0 });
    const en = (await v.get('/panel?lang=en')).html;
    expect(en).toContain('dir="ltr"');
    expect(en).toContain('SAR 254.83');
    expect(en).toContain('Paying customers');
    const ar = (await v.get('/panel?lang=ar')).html;
    expect(ar).toContain('<html lang="ar" dir="rtl">');
    expect(ar).toContain('254.83 ر.س');
    expect(ar).toContain('العملاء الدافعون');
    // the choice is remembered
    expect((await v.get('/panel', { cookie: `${v.cookie}; labib_panel_lang=ar` })).html).toContain('نظرة عامة');
  });

  it('lists customers, teams and payments, and searches by email', async () => {
    const { h, operator } = await start();
    const { orderId } = await subscribe(h, 'a@example.com');
    await subscribe(h, 'lead@example.com', { plan: 'team', interval: 'monthly', members: 3, teamName: 'Acme' });
    const v = await operator();
    const list = (await v.get('/panel/customers')).html;
    expect(list).toContain('a@example.com');
    expect(list).toContain('lead@example.com');
    const found = (await v.get('/panel/customers?q=LEAD')).html;
    expect(found).toContain('lead@example.com');
    expect(found).not.toContain('a@example.com');
    const a = (await h.ctx.repo.accounts.one({ email: 'a@example.com' }))!;
    const one = (await v.get(`/panel/customers/${a.id}`)).html;
    expect(one).toContain('Starter');
    expect(one).toContain(orderId);
    expect(one).toContain('2 CPU · 4 GB memory · 12 GB disk');
    expect((await v.get('/panel/customers/acc_nobody')).status).toBe(404);
    const team = (await h.ctx.repo.teams.find({}))[0]!;
    expect((await v.get('/panel/teams')).html).toContain('Acme');
    const t = (await v.get(`/panel/teams/${team.id}`)).html;
    expect(t).toContain('lead@example.com');
    expect(t).toContain('Admin');
    const pay = (await v.get('/panel/payments')).html;
    expect(pay).toContain(orderId);
    expect(pay).toContain('SAR 89.00');
    // refunds stay on the server's command: the panel has no address for one
    expect(pay).toContain('refund command');
    expect((await v.post(`/panel/payments/${orderId}/refund`, { csrf: await v.csrf() })).status).toBe(404);
  });

  it('shows each server as its hostd reports it, and says when one does not answer', async () => {
    const { h, operator } = await start();
    await subscribe(h, 'a@example.com');
    const c = (await h.ctx.repo.computers.find({}))[0]!;
    await h.ctx.repo.computers.update(c.id, { providerId: 'host1:abc' });
    const v = await operator();
    const [one, two] = await h.services.panel.hosts();
    expect(one).toEqual({ name: 'host1', reachable: true, computers: 3, running: 2, maxComputers: 6, memAvailableMb: 5120, image: 'labib-computer:latest', imagePresent: true, placed: 1 });
    expect(two).toMatchObject({ name: 'host2', reachable: false, running: null, placed: 0 });
    const page = (await v.get('/panel/servers')).html;
    expect(page).toContain('3 of 6');
    expect(page).toContain('5.0 GB');
    expect(page).toContain('Not answering');
    expect(page).not.toContain(HOST_TOKEN);
  });

  it('never shows a secret: no card token, computer key, address, session or host token on any page', async () => {
    const { h, operator } = await start();
    const { token } = await subscribe(h, 'a@example.com');
    await subscribe(h, 'lead@example.com', { plan: 'team', interval: 'monthly', members: 3, teamName: 'Acme' });
    const a = (await h.ctx.repo.accounts.one({ email: 'a@example.com' }))!;
    const sub = (await h.ctx.repo.subscriptions.one({ ownerId: a.id }))!;
    await h.ctx.repo.subscriptions.update(sub.id, { recurringToken: 'CARD-TOKEN-SECRET' });
    const comp = (await h.ctx.repo.computers.one({ ownerId: a.id }))!;
    await h.ctx.repo.computers.update(comp.id, { controlKey: 'CONTROL-KEY-SECRET', publicUrl: 'https://private-address.c.test' });
    const v = await operator();
    const team = (await h.ctx.repo.teams.find({}))[0]!;
    const sealed = (await h.ctx.repo.panelOperators.one({ email: OWNER }))!.secret;
    const pages = ['/panel', '/panel/customers', `/panel/customers/${a.id}`, '/panel/teams', `/panel/teams/${team.id}`, '/panel/payments', '/panel/servers', '/panel/audit'];
    for (const p of pages) {
      const r = await v.get(p);
      expect(r.status, p).toBe(200);
      for (const secret of ['CARD-TOKEN-SECRET', 'CONTROL-KEY-SECRET', 'private-address', token, HOST_TOKEN, SECRET, sealed, 'cs_', 'ps_']) expect(r.html, `${p} shows ${secret}`).not.toContain(secret);
      // nothing is loaded from anywhere and no script runs
      expect(r.html).not.toMatch(/<script|src="http|href="http/);
      expect(r.res.headers.get('content-security-policy')).toContain("default-src 'none'");
    }
  });
});

describe('the website’s console', () => {
  it('names every field of a customer, whether their email is confirmed among them, and nothing else of the row', async () => {
    const { h } = await start();
    const PW = 'correct horse battery';
    const signUp = (email: string) => h.call('POST', '/v1/auth/password/sign-up', { body: { email, password: PW, device: { name: 'Mac', platform: 'macos' } } });
    await signUp(OWNER);
    await h.ctx.repo.accounts.update((await h.ctx.repo.accounts.one({ email: OWNER }))!.id, { emailVerified: true });
    await signUp('typed@example.com');
    const panel = h.services.panel;
    const LINE = ['createdAt', 'deleted', 'email', 'emailVerified', 'id', 'name', 'plan', 'status', 'suspended'];
    const { rows } = await panel.customers();
    for (const r of rows) expect(Object.keys(r).filter((k) => r[k as keyof typeof r] !== undefined || k === 'status').sort()).toEqual(LINE);
    expect(Object.fromEntries(rows.map((r) => [r.email, r.emailVerified]))).toMatchObject({ [OWNER]: true, 'typed@example.com': false });
    const d = (await panel.customer(rows.find((r) => r.email === 'typed@example.com')!.id))!;
    expect([d.emailVerified, d.line.emailVerified]).toEqual([false, false]);
    expect(Object.keys(d).sort()).toEqual(['computer', 'devices', 'emailVerified', 'history', 'isOperator', 'line', 'locale', 'payments', 'phone', 'teams', 'timeZone']);
  });
});

describe('suspending a customer', () => {
  it('takes the customer’s email and a reason, stops their sessions, and is written down', async () => {
    const { h, operator } = await start();
    const { token } = await subscribe(h, 'a@example.com');
    const a = (await h.ctx.repo.accounts.one({ email: 'a@example.com' }))!;
    const v = await operator();
    const csrf = await v.csrf();
    const at = `/panel/customers/${a.id}`;
    // each missing piece is refused, in the operator's language, and changes nothing
    expect((await v.post(`${at}/suspend`, { csrf, reason: 'abuse report 12', confirm: 'wrong@example.com' })).status).toBe(400);
    expect((await v.post(`${at}/suspend`, { csrf, reason: '', confirm: 'a@example.com' })).status).toBe(400);
    expect((await v.post(`${at}/suspend`, { csrf: 'forged', reason: 'abuse report 12', confirm: 'a@example.com' })).status).toBe(403);
    expect((await v.post(`${at}/unsuspend`, { csrf, reason: 'not suspended', confirm: 'a@example.com' })).status).toBe(409);
    expect((await h.ctx.repo.accounts.get(a.id))!.suspended).toBe(false);
    expect((await h.call('GET', '/v1/account', { token })).status).toBe(200);

    const done = await v.post(`${at}/suspend`, { csrf, reason: 'abuse report 12', confirm: 'A@Example.com' });
    expect(done.status).toBe(303);
    expect(done.res.headers.get('location')).toBe(at);
    expect((await h.ctx.repo.accounts.get(a.id))!.suspended).toBe(true);
    expect((await h.call('GET', '/v1/account', { token })).json.error.code).toBe('suspended');
    const page = (await v.get(`${at}?lang=ar`)).html;
    expect(page).toContain('موقوف');
    expect(page).toContain('abuse report 12');
    expect(page).toContain('ارفع الإيقاف');
    const row = (await h.ctx.repo.panelAudit.find({ action: 'customer.suspend' }))[0]!;
    expect(row).toMatchObject({ operator: OWNER, targetKind: 'account', targetId: a.id, detail: { reason: 'abuse report 12' } });
    expect((await v.get('/panel/audit?lang=en')).html).toContain('Suspended an account');

    expect((await v.post(`${at}/unsuspend`, { csrf, reason: 'cleared after review', confirm: 'a@example.com' })).status).toBe(303);
    expect((await h.call('GET', '/v1/account', { token })).status).toBe(200);
    expect((await h.ctx.repo.panelAudit.count({ action: 'customer.unsuspend', targetId: a.id }))).toBe(1);
  });

  it('is the owner’s to do: a viewer reads only, and an operator’s own account can’t be locked out', async () => {
    const { h, operator } = await start();
    await subscribe(h, 'a@example.com');
    const a = (await h.ctx.repo.accounts.one({ email: 'a@example.com' }))!;
    const staff = await operator(VIEWER);
    const page = (await staff.get(`/panel/customers/${a.id}`)).html;
    expect(page).toContain('a@example.com');
    expect(page).not.toContain('/suspend"');
    expect((await staff.post(`/panel/customers/${a.id}/suspend`, { csrf: await staff.csrf(), reason: 'trying anyway', confirm: 'a@example.com' })).status).toBe(403);
    expect((await h.ctx.repo.accounts.get(a.id))!.suspended).toBe(false);
    const owner = await operator(OWNER);
    const viewer = (await h.ctx.repo.accounts.one({ email: VIEWER }))!;
    expect((await owner.post(`/panel/customers/${viewer.id}/suspend`, { csrf: await owner.csrf(), reason: 'locking the door', confirm: VIEWER })).status).toBe(409);
    expect((await h.ctx.repo.accounts.get(viewer.id))!.suspended).toBe(false);
    expect(await h.ctx.repo.panelAudit.count({ action: 'customer.suspend' })).toBe(0);
  });
});

/** the same panel on Postgres (its three tables made at start): skipped without DATABASE_URL, like test/pg.e2e.test.ts */
const pgUrl = await pgSchemaUrl();
describe.skipIf(!pgUrl)('the panel on Postgres', () => {
  it('signs an operator in, reads every page and suspends a customer', async () => {
    const { h, operator } = await start({}, pgUrl!);
    const { token } = await subscribe(h, 'a@example.com');
    await subscribe(h, 'lead@example.com', { plan: 'team', interval: 'monthly', members: 3, teamName: 'Acme' });
    const a = (await h.ctx.repo.accounts.one({ email: 'a@example.com' }))!;
    const team = (await h.ctx.repo.teams.find({}))[0]!;
    const v = await operator();
    expect(await h.services.panel.overview()).toMatchObject({ customers: 3, payingCustomers: 2, teams: 1, monthlyHalalas: 8_900 + 19_900 + 2 * 7_500 });
    for (const p of ['/panel', '/panel/customers?q=example', `/panel/customers/${a.id}`, '/panel/teams', `/panel/teams/${team.id}`, '/panel/payments', '/panel/servers', '/panel/audit']) expect((await v.get(p)).status, p).toBe(200);
    expect((await v.post(`/panel/customers/${a.id}/suspend`, { csrf: await v.csrf(), reason: 'abuse report 12', confirm: 'a@example.com' })).status).toBe(303);
    expect((await h.call('GET', '/v1/account', { token })).json.error.code).toBe('suspended');
    expect((await h.ctx.repo.panelAudit.find({ targetId: a.id }))[0]).toMatchObject({ operator: OWNER, action: 'customer.suspend', detail: { reason: 'abuse report 12' } });
    expect((await h.services.panel.overview()).suspended).toBe(1);
  });
});

// The panel's records and what an owner does for a customer (src/ops): complaints, costs, notices, codes, refunds, a new
// email, staff and reports.
import { beforeEach, describe, expect, it } from 'vitest';
import { DevKeptMailer } from '../src/adapters/messaging';
import { BackedMailer, Mailer, MailError, type Mail } from '../src/adapters/messaging/mailer';
import { KINDS } from '../src/ops/kinds';
import { nextDue } from '../src/ops/service';
import { DAY } from '../src/util';
import { ADMIN_PW, admin, harness, subscribe, withPassword, type Admin, type Harness } from './helpers';

const OWNER = 'owner@labib.test', VIEWER = 'viewer@labib.test';
let h: Harness, a: Admin, box: DevKeptMailer;
/** the authenticator's next code: each works once, so the clock goes on by one */
const code = (): string => { h.advance(30_000); return a.code(); };
const add = async (kind: string, body: Record<string, unknown>, by: Admin = a) => by.call('POST', `/v1/admin/ops/kind/${kind}`, body);
const ticket = { title: 'It stopped', data: { category: 'problem', priority: 'normal', channel: 'email' } };
const cost = (over: Record<string, unknown> = {}, data: Record<string, unknown> = {}) => ({ title: 'Server', amount: 2000, dueAt: h.now() + 40 * DAY, ...over, data: { category: 'server', currency: 'USD', every: 'month', ...data } });

beforeEach(async () => {
  box = new DevKeptMailer();
  h = await harness({ PANEL_OPERATORS: `${OWNER},${VIEWER}=viewer` }, undefined, { keptMailer: box });
  a = await admin(h, OWNER);
});
const staffMember = async (email: string, role: string): Promise<Admin> => {
  await withPassword(h, email);
  const r = await a.call('POST', '/v1/admin/staff', { email, role, code: code() });
  expect(r.status).toBe(200);
  const { totpAt, TOTP_STEP_MS } = await import('../src/panel/totp');
  const m: Admin = {
    token: '', panelToken: '', code: (o = 0) => totpAt(r.json.secret, Math.floor(h.now() / TOTP_STEP_MS) + o),
    async signIn() {
      const x = await h.call('POST', '/v1/admin/login', { body: { email, password: ADMIN_PW, code: m.code() } });
      if (x.status !== 200) throw new Error(JSON.stringify(x.json));
      m.token = x.json.token; m.panelToken = x.json.panelToken;
    },
    call: (method, path, body) => h.call(method, path, { token: m.token, headers: { 'x-panel-token': m.panelToken }, body }),
  };
  await m.signIn();
  return m;
};

describe('records', () => {
  it('every kind has its own letter, and a status it begins with', () => {
    const all = Object.values(KINDS);
    expect(new Set(all.map((k) => k.letter)).size).toBe(all.length);
    for (const k of all) for (const s of k.over) expect(k.statuses as readonly string[]).toContain(s);
  });
  it('numbers them, keeps only a kind’s own fields, and tells what changed', async () => {
    const one = await add('ticket', ticket), two = await add('ticket', ticket);
    expect([one.json.record.ref, two.json.record.ref]).toEqual(['T-0001', 'T-0002']);
    expect(one.json.record.dueAt).toBeGreaterThan(h.now());
    expect((await add('ticket', { ...ticket, data: { ...ticket.data, secret: 'x' } })).json.error.code).toBe('badField');
    expect((await add('ticket', { title: 'x', data: { category: 'nope', priority: 'normal', channel: 'email' } })).json.error.code).toBe('badField');
    expect((await add('nothing', ticket)).json.error.code).toBe('noRecord');
    const id = one.json.record.id;
    const done = await a.call('POST', `/v1/admin/ops/record/${id}`, { status: 'solved' });
    expect(done.json.record.closedAt).toBeGreaterThan(0);
    expect(done.json.events.at(-1)).toMatchObject({ kind: 'change', by: OWNER, data: { status: ['open', 'solved'] } });
    expect((await a.call('GET', '/v1/admin/ops/kind/ticket')).json.rows.map((r: { ref: string }) => r.ref)).toEqual(['T-0002']);
    expect((await a.call('GET', '/v1/admin/ops/kind/ticket?show=all&q=t-0001')).json.rows).toHaveLength(1);
  });
  it('a link is a web address and nothing else', async () => {
    for (const url of ['javascript:alert(1)', 'http://x.test/a', 'https://x.test/"onclick']) expect((await add('cost', cost({}, { url }))).json.error.code).toBe('badField');
    expect((await add('cost', cost({}, { url: 'https://x.test/bill' }))).status).toBe(200);
  });
  it('viewers read everything and change nothing; staff have their own part', async () => {
    await add('cost', cost()); await add('ticket', ticket);
    const v = await admin(h, VIEWER);
    expect((await v.call('GET', '/v1/admin/ops/kind/cost')).json.rows).toHaveLength(1);
    expect((await add('ticket', ticket, v)).status).toBe(403);
    const s = await staffMember('helper@labib.test', 'support');
    expect((await add('ticket', ticket, s)).status).toBe(200);
    for (const path of ['/v1/admin/ops/kind/cost', '/v1/admin/payments', '/v1/admin/reports', '/v1/admin/audit', '/v1/admin/invoices/missing', '/v1/admin/payments/suspects']) expect((await s.call('GET', path)).status).toBe(403);
    expect((await s.call('GET', '/v1/admin/overview')).json.overview.monthlyHalalas).toBeNull();
    const f = await staffMember('money@labib.test', 'finance');
    expect((await f.call('GET', '/v1/admin/reports')).status).toBe(200);
    expect((await add('cost', cost(), f)).status).toBe(200);
    // discount codes and notices are the owner's to write
    expect((await add('code', { title: 'x', amount: 4400, data: { code: 'eid', months: 3 } }, f)).status).toBe(403);
    expect((await f.call('GET', '/v1/admin/me')).json).toMatchObject({ role: 'finance', can: ['view', 'money'] });
  });
  it('one file for each customer, made on first use', async () => {
    const { token } = await subscribe(h);
    const accountId = (await h.call('GET', '/v1/account', { token })).json.id;
    const one = await add('profile', { title: 'file', accountId, data: { tags: ['vip', 'vip', ' school '] } });
    const two = await add('profile', { title: 'file', accountId, dueAt: h.now() + DAY, data: { about: 'Likes calls' } });
    expect(two.json.record).toMatchObject({ id: one.json.record.id, data: { tags: ['vip', 'school'], about: 'Likes calls' } });
  });
  it('tells the operators what is due, by number alone', async () => {
    const r = await add('cost', cost({ title: 'Hetzner for Sara', dueAt: h.now() + 2 * DAY }));
    await add('cost', cost({ dueAt: h.now() + 20 * DAY }));
    await h.services.ops.sweep();
    const row = (await h.ctx.repo.alerts.get('ops:due'))!;
    expect(JSON.stringify(row)).toContain(r.json.record.ref);
    expect(JSON.stringify(row)).not.toContain('Sara');
    expect((await a.call('GET', '/v1/admin/ops')).json.due).toHaveLength(1);
    const next = await a.call('POST', `/v1/admin/ops/record/${r.json.record.id}/renewed`);
    expect(next.json.record.dueAt).toBe(nextDue(r.json.record.dueAt, 'month'));
  });
  it('the next month of the 31st is that month’s last day', () => {
    expect(new Date(nextDue(Date.parse('2027-01-31T09:00:00Z'), 'month')).toISOString()).toBe('2027-02-28T09:00:00.000Z');
    expect(new Date(nextDue(Date.parse('2028-02-29T09:00:00Z'), 'year')).toISOString()).toBe('2029-02-28T09:00:00.000Z');
  });
  it('adds the drafts of the policies once', async () => {
    expect((await a.call('POST', '/v1/admin/ops/policies', { lang: 'ar' })).json.added).toBe(5);
    expect((await a.call('POST', '/v1/admin/ops/policies', { lang: 'en' })).json.added).toBe(0);
  });
});

describe('what a person sends', () => {
  it('is a ticket; the answer goes to them by email, and a note never does', async () => {
    const token = await h.signIn('sara@example.com');
    const sent = await h.call('POST', '/v1/support/reports', { token, body: { category: 'problem', text: 'The agent stopped\nand said nothing', app: 'Labib 1.2 on Windows' } });
    expect(sent.json.ref).toBe('T-0001');
    expect(box.sent.at(-1)!.subject).toContain('T-0001');
    const id = sent.json.id;
    await a.call('POST', `/v1/admin/ops/record/${id}/note`, { kind: 'note', text: 'A known bug' });
    const r = await a.call('POST', `/v1/admin/ops/record/${id}/reply`, { text: 'It works again. Try it now.' });
    expect(r.json.record.status).toBe('waiting');
    expect(box.sent.at(-1)).toMatchObject({ to: 'sara@example.com' });
    expect(box.sent.at(-1)!.text).toContain('It works again');
    const mine = (await h.call('GET', '/v1/support/reports', { token })).json.items[0];
    expect(mine.messages.map((m: { text: string }) => m.text)).toEqual(['The agent stopped\nand said nothing', 'It works again. Try it now.']);
    expect(JSON.stringify(mine)).not.toContain('A known bug');
    expect(JSON.stringify(mine)).not.toContain(OWNER);
    await h.call('POST', `/v1/support/reports/${id}/reply`, { token, body: { text: 'It still doesn’t' } });
    expect((await a.call('GET', `/v1/admin/ops/record/${id}`)).json.record.status).toBe('open');
    // nobody else's
    const other = await h.signIn('omar@example.com');
    expect((await h.call('GET', '/v1/support/reports', { token: other })).json.items).toEqual([]);
    expect((await h.call('POST', `/v1/support/reports/${id}/reply`, { token: other, body: { text: 'x' } })).status).toBe(404);
  });
  it('stops after ten in a day', async () => {
    const token = await h.signIn('sara@example.com');
    for (let i = 0; i < 10; i++) expect((await h.call('POST', '/v1/support/reports', { token, body: { category: 'problem', text: `no ${i}` } })).status).toBe(200);
    expect((await h.call('POST', '/v1/support/reports', { token, body: { category: 'problem', text: 'x' } })).status).toBe(429);
  });
  it('goes when their account does; an invoice stays without them', async () => {
    const { token } = await subscribe(h, 'sara@example.com');
    const id = (await h.call('GET', '/v1/account', { token })).json.id;
    await h.call('POST', '/v1/support/reports', { token, body: { category: 'problem', text: 'x' } });
    await add('lead', { title: 'Sara', data: { source: 'website', email: 'sara@example.com' } });
    const inv = await add('invoice', { title: 'Sara’s invoice', status: 'issued', accountId: id, amount: 8900, data: { what: 'invoice', number: '7' } });
    await h.services.deletion.ask(id, 'sara@example.com');
    h.advance(31 * DAY);
    await h.services.deletion.sweep(); await h.work();
    const left = await h.ctx.repo.opsRecords.find({});
    expect(left.map((r) => r.id)).toEqual([inv.json.record.id]);
    expect(JSON.stringify(left)).not.toMatch(/sara/i);
  });
});

describe('what everybody reads', () => {
  it('shows only the incidents and pages marked as shown', async () => {
    await add('incident', { title: 'secret cause', data: { part: 'app', shown: true, sayAr: 'بطء', sayEn: 'Slow', cause: 'disk on host1' } });
    await add('incident', { title: 'hidden', data: { part: 'app' } });
    await add('article', { title: 'كيف أبدأ', status: 'shown', data: { slug: 'start', bodyAr: 'افتح لبيب' } });
    await add('article', { title: 'draft', data: { slug: 'later', bodyAr: 'x' } });
    const s = (await h.call('GET', '/v1/public/status')).json;
    expect(s.items).toHaveLength(1);
    expect(JSON.stringify(s)).not.toMatch(/secret|host1/);
    expect((await h.call('GET', '/v1/public/help')).json.items.map((x: { slug: string }) => x.slug)).toEqual(['start']);
  });
});

describe('money', () => {
  it('refunds with a reason, the order’s number and a fresh code, and the plan ends', async () => {
    const { orderId, token } = await subscribe(h);
    const url = `/v1/admin/payments/${orderId}/refund`;
    expect((await a.call('GET', url)).json).toMatchObject({ can: 'all', mayRefund: true });
    expect((await a.call('POST', url, { reason: 'asked', confirm: 'no', code: code() })).json.error.code).toBe('confirmMismatch');
    expect((await a.call('POST', url, { reason: 'asked', confirm: orderId, code: '000000' })).json.error.code).toBe('badCode');
    const v = await admin(h, VIEWER);
    expect((await v.call('POST', url, { reason: 'asked', confirm: orderId, code: v.code(1) })).status).toBe(403);
    const r = await a.call('POST', url, { reason: 'asked', confirm: orderId, code: code() });
    expect(r.json).toMatchObject({ ended: true });
    expect((await a.call('POST', url, { reason: 'asked', confirm: orderId, code: code() })).json.error.code).toBe('refundNot');
    expect((await h.call('GET', '/v1/billing/payments', { token })).json.items[0].refundedHalalas).toBe(r.json.amountHalalas);
    const log = (await a.call('GET', '/v1/admin/audit')).json.items;
    expect(log.find((x: { action: string }) => x.action === 'payment.refund')).toMatchObject({ targetId: orderId, operator: OWNER });
  });
  it('a code works once', async () => {
    const one = await subscribe(h), two = await subscribe(h, 'two@example.com');
    const c = code();
    expect((await a.call('POST', `/v1/admin/payments/${one.orderId}/refund`, { reason: 'asked', confirm: one.orderId, code: c })).status).toBe(200);
    expect((await a.call('POST', `/v1/admin/payments/${two.orderId}/refund`, { reason: 'asked', confirm: two.orderId, code: c })).json.error.code).toBe('badCode');
  });
  it('adds days to a paid plan, and the renewal comes that much later', async () => {
    const { token } = await subscribe(h);
    const { id } = (await h.call('GET', '/v1/account', { token })).json;
    const was = (await h.ctx.repo.subscriptions.one({ ownerId: id }))!.periodEnd;
    const r = await a.call('POST', `/v1/admin/customers/${id}/days`, { days: 10, reason: 'It was down', confirm: 'you@example.com', code: code() });
    expect(r.json.periodEnd).toBe(was + 10 * DAY);
    expect((await a.call('POST', `/v1/admin/customers/${id}/days`, { days: 91, reason: 'It was down', confirm: 'you@example.com', code: code() })).json.error.code).toBe('badDays');
    h.advance(was - h.now() + DAY);
    await h.services.billing.runRenewals();
    expect(await h.ctx.repo.payments.count({ purpose: 'renewal' })).toBe(0);
    h.advance(10 * DAY);
    await h.services.billing.runRenewals();
    expect(await h.ctx.repo.payments.count({ purpose: 'renewal', status: 'approved' })).toBe(1);
  });
  it('lists what has no invoice, and shows the customer the one that was issued', async () => {
    const { orderId, token } = await subscribe(h);
    const { id } = (await h.call('GET', '/v1/account', { token })).json;
    expect((await a.call('GET', '/v1/admin/invoices/missing')).json.items).toMatchObject([{ orderId, what: 'invoice' }]);
    await add('invoice', { title: 'Invoice 7', status: 'issued', accountId: id, amount: 8900, data: { what: 'invoice', orderId, number: 'INV-7', url: 'https://bills.test/7' } });
    expect((await a.call('GET', '/v1/admin/invoices/missing')).json.items).toEqual([]);
    expect((await h.call('GET', '/v1/billing/payments', { token })).json.items[0].invoice).toEqual({ number: 'INV-7', url: 'https://bills.test/7' });
    const other = await h.signIn('omar@example.com');
    expect((await h.call('GET', '/v1/billing/payments', { token: other })).json.items).toEqual([]);
  });
  it('counts a month: paid, given back, costs in riyals, and what is left', async () => {
    await subscribe(h);
    await add('cost', cost()); // 20 USD a month
    await add('cost', cost({ amount: 12_000 }, { currency: 'SAR', every: 'year' }));
    const m = (await a.call('GET', '/v1/admin/reports')).json.months.at(-1);
    expect(m.costs).toBe(7500 + 1000);
    expect(m.paid).toBeGreaterThan(0);
    expect(m.vat + m.net).toBe(m.paid);
    expect(m.left).toBe(m.net - m.costs);
  });
  it('a card refused six times in a day pays nothing more until tomorrow', async () => {
    const token = await h.signIn('try@example.com');
    const buy = () => h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } });
    for (let i = 0; i < 6; i++) { const o = await buy(); expect(o.status).toBe(200); await h.pay(o.json.sessionId, { status: 'Declined' }); }
    expect((await buy()).status).toBe(429);
    expect((await a.call('GET', '/v1/admin/payments/suspects')).json.items).toMatchObject([{ email: 'try@example.com', declined: 6, blocked: true }]);
    h.advance(DAY + 1000);
    expect((await buy()).status).toBe(200);
  });
  it('a discount code gives its price for its months, once for each person', async () => {
    await add('code', { title: 'Eid', amount: 4400, dueAt: h.now() + 90 * DAY, data: { code: 'EID', months: 2, uses: 1 } });
    expect((await add('code', { title: 'Again', amount: 100, data: { code: 'eid', months: 1 } })).json.error.code).toBe('codeTaken');
    const token = await h.signIn('sara@example.com');
    expect((await h.call('POST', '/v1/billing/code', { token, body: { code: 'nope' } })).status).toBe(400);
    expect((await h.call('POST', '/v1/billing/code', { token, body: { code: ' Eid ' } })).json).toEqual({ priceHalalas: 4400, months: 2 });
    const o = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } });
    expect((await h.ctx.repo.payments.get(o.json.sessionId))!.amount).toBe(4400);
    await h.pay(o.json.sessionId); await h.work();
    const sub = (await h.ctx.repo.subscriptions.find({}))[0]!;
    expect((await h.ctx.repo.subscriptionOffers.get(sub.id))).toMatchObject({ priceHalalas: 4400, monthsLeft: 1 });
    expect((await h.call('POST', '/v1/billing/code', { token, body: { code: 'eid' } })).status).toBe(400);
    // its one place is taken
    const other = await h.signIn('omar@example.com');
    expect((await h.call('POST', '/v1/billing/code', { token: other, body: { code: 'eid' } })).status).toBe(400);
  });
  it('writes the evidence for a disputed payment', async () => {
    const { orderId } = await subscribe(h);
    const d = await add('dispute', { title: 'Bank', amount: 8900, data: { orderId } });
    const e = (await a.call('GET', `/v1/admin/ops/record/${d.json.record.id}/evidence`)).json;
    expect(e.en).toContain(orderId); expect(e.en).toContain('you@example.com'); expect(e.ar).toContain('الكمبيوتر السحابي');
  });
});

describe('notices', () => {
  const draft = (over: Record<string, unknown> = {}) => ({ title: 'New price', data: { about: 'price', to: 'paying', from: h.now() + 40 * DAY, subjectAr: 'سعر جديد', bodyAr: 'يتغير السعر.', ...over } });
  it('go to whom they are for, once each, and stay as they were sent', async () => {
    await subscribe(h); await h.signIn('free@example.com');
    box.sent.length = 0;
    const early = await add('notice', draft({ from: h.now() + 5 * DAY }));
    expect((await a.call('POST', `/v1/admin/ops/record/${early.json.record.id}/send`, { confirm: early.json.record.ref, code: code() })).json.error.code).toBe('noticeEarly');
    const n = await add('notice', draft()), id = n.json.record.id;
    expect((await a.call('GET', `/v1/admin/ops/record/${id}/readers`)).json.count).toBe(1);
    expect((await a.call('POST', `/v1/admin/ops/record/${id}`, { status: 'sent' })).json.error.code).toBe('noticeSent');
    expect((await a.call('POST', `/v1/admin/ops/record/${id}/send`, { confirm: n.json.record.ref, code: code() })).json.count).toBe(1);
    await h.work(); await h.services.ops.runNotice(id);
    expect(box.sent.filter((m) => m.key.startsWith('notice-')).map((m) => m.to)).toEqual(['you@example.com']);
    const r = (await a.call('GET', `/v1/admin/ops/record/${id}`)).json;
    expect(r.record).toMatchObject({ status: 'sent', data: { sent: 1, failed: 0 } });
    expect(r.events.filter((e: { kind: string }) => e.kind === 'out')).toHaveLength(1);
    expect((await a.call('POST', `/v1/admin/ops/record/${id}`, { data: { bodyAr: 'غيره' } })).json.error.code).toBe('noticeSent');
  });
});

describe('another email', () => {
  const link = (to: string): string => /\/change-email\?t=([^\s]+)/.exec(box.sent.filter((m) => m.to === to).at(-1)!.text)![1]!;
  const press = (t: string) => h.app.request('/change-email', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://api.test', 'sec-fetch-site': 'same-origin' }, body: `t=${t}` });
  it('a person moves their account with a code to the old one and the link in the new one', async () => {
    const token = await h.signIn('old@example.com');
    const { id } = (await h.call('GET', '/v1/account', { token })).json;
    h.advance(60_000);
    await h.call('POST', '/v1/account/email/code', { token });
    expect((await h.call('POST', '/v1/account/email', { token, body: { email: 'new@example.com', code: '000000' } })).status).toBe(400);
    expect((await h.call('POST', '/v1/account/email', { token, body: { email: 'new@example.com', code: h.mail.lastCode('old@example.com') } })).json).toEqual({ sent: true });
    expect(box.sent.map((m) => m.to)).toEqual(['new@example.com', 'old@example.com']);
    expect(box.sent[1]!.text).not.toContain('new@example.com');
    const t = link('new@example.com');
    // opening the link changes nothing
    expect((await h.app.request(`/change-email?t=${t}`)).status).toBe(200);
    expect((await h.ctx.repo.accounts.get(id))!.email).toBe('old@example.com');
    expect((await press(t)).status).toBe(200);
    expect((await h.ctx.repo.accounts.get(id))!).toMatchObject({ email: 'new@example.com', emailVerified: true });
    expect((await h.call('GET', '/v1/account', { token })).status).toBe(401);
    expect((await h.call('GET', '/v1/account', { token: await h.signIn('new@example.com') })).json.id).toBe(id);
    // used once, and the old address is a stranger's now
    expect((await press(t)).status).toBe(400);
    expect((await h.call('GET', '/v1/account', { token: await h.signIn('old@example.com') })).json.id).not.toBe(id);
  });
  it('an owner starts it for someone who lost theirs; not for an operator, nor to an address in use', async () => {
    await h.signIn('old@example.com'); await h.signIn('taken@example.com');
    const { id } = (await h.ctx.repo.accounts.one({ email: 'old@example.com' }))!;
    const ask = (email: string, who = id, confirm = 'old@example.com') => a.call('POST', `/v1/admin/customers/${who}/email`, { email, reason: 'Checked by phone', confirm, code: code() });
    expect((await ask('taken@example.com')).json.error.code).toBe('emailTaken');
    const me = (await h.ctx.repo.accounts.one({ email: OWNER }))!;
    expect((await ask('x@example.com', me.id, OWNER)).json.error.code).toBe('operatorEmail');
    expect((await ask('new@example.com')).status).toBe(200);
    // somebody took the address meanwhile
    const t = link('new@example.com');
    await h.signIn('new@example.com');
    expect((await press(t)).status).toBe(400);
    expect((await h.ctx.repo.accounts.get(id))!.email).toBe('old@example.com');
  });
});

describe('staff', () => {
  it('an owner lets someone in, changes their role, and takes them out at once', async () => {
    expect((await a.call('POST', '/v1/admin/staff', { email: 'nobody@labib.test', role: 'support', code: code() })).json.error.code).toBe('staffNoAccount');
    expect((await a.call('POST', '/v1/admin/staff', { email: 'x@labib.test', role: 'owner', code: code() })).status).toBe(400);
    expect((await a.call('POST', '/v1/admin/staff', { email: VIEWER, role: 'support', code: code() })).json.error.code).toBe('staffListed');
    const s = await staffMember('helper@labib.test', 'support');
    expect((await s.call('POST', '/v1/admin/staff', { email: 'y@labib.test', role: 'support', code: s.code(1) })).status).toBe(403);
    // theirs is an operator's account: not suspended from the panel
    const { id } = (await h.ctx.repo.accounts.one({ email: 'helper@labib.test' }))!;
    expect((await a.call('POST', `/v1/admin/customers/${id}/suspend`, { reason: 'try', confirm: 'helper@labib.test' })).json.error.code).toBe('isOperator');
    expect((await a.call('POST', '/v1/admin/staff', { email: 'helper@labib.test', role: 'tech', code: code() })).json).toEqual({ email: 'helper@labib.test', role: 'tech' });
    expect((await s.call('GET', '/v1/admin/me')).json.role).toBe('tech');
    const t = await add('ticket', { ...ticket, assignee: 'helper@labib.test' });
    expect((await a.call('POST', '/v1/admin/staff/helper@labib.test/remove', { code: code() })).status).toBe(200);
    expect((await s.call('GET', '/v1/admin/me')).status).toBe(404);
    expect((await a.call('GET', `/v1/admin/ops/record/${t.json.record.id}`)).json.record.assignee).toBeNull();
    expect((await h.call('POST', '/v1/admin/login', { body: { email: 'helper@labib.test', password: ADMIN_PW, code: s.code() } })).status).toBe(401);
  });
  it('no server list, no panel: staff alone don’t open it', async () => {
    await staffMember('helper@labib.test', 'support');
    h.ctx.config.panelOperators.length = 0;
    expect((await h.call('POST', '/v1/admin/login', { body: { email: 'helper@labib.test', password: ADMIN_PW, code: '1' } })).status).toBe(404);
  });
});

describe('a team whose admin is gone', () => {
  it('gets another of its members as its admin', async () => {
    const { token } = await subscribe(h, 'boss@example.com', { plan: 'business', interval: 'monthly', members: 3, teamName: 'Nakheel' }).catch(() => subscribe(h, 'boss@example.com', { plan: 'teams', interval: 'monthly', members: 3, teamName: 'Nakheel' }));
    const team = (await h.ctx.repo.teams.find({}))[0]!;
    await h.signIn('sara@example.com');
    const sara = (await h.ctx.repo.accounts.one({ email: 'sara@example.com' }))!, boss = (await h.call('GET', '/v1/account', { token })).json;
    await h.ctx.repo.teamMembers.insert({ id: `${team.id}:${sara.id}`, teamId: team.id, accountId: sara.id, role: 'member', since: h.now() });
    const go = (body: Record<string, unknown>) => a.call('POST', `/v1/admin/teams/${team.id}/admin`, { reason: 'Court ruling', confirm: 'Nakheel', code: code(), ...body });
    expect((await go({ memberId: 'acc_none' })).json.error.code).toBe('noMember');
    expect((await go({ memberId: sara.id, instead: boss.id })).status).toBe(200);
    const roles = Object.fromEntries((await h.ctx.repo.teamMembers.find({ teamId: team.id })).map((m) => [m.accountId, m.role]));
    expect(roles).toEqual({ [sara.id]: 'admin', [boss.id]: 'member' });
  });
});

describe('two email services', () => {
  class Box extends Mailer { sent: Mail[] = []; constructor(private no?: MailError) { super(); } protected async send(m: Mail): Promise<void> { if (this.no) throw this.no; this.sent.push(m); } }
  it('the second sends what the first can’t, but not to an address that sent mail back', async () => {
    const logs: string[] = [], second = new Box();
    await new BackedMailer({}, new Box(new MailError('ALERT: used up', true)), second, (l) => logs.push(l)).sendCode('a@example.com', '123456', 10, 'en');
    expect(second.sent).toHaveLength(1);
    expect(logs[0]).toMatch(/^ALERT: the first.*used up/);
    await expect(new BackedMailer({}, new Box(new MailError('no', true, true)), second, () => undefined).sendCode('b@example.com', '1', 10, 'en')).rejects.toThrow('no');
    await expect(new BackedMailer({}, new Box(new MailError('first')), new Box(new MailError('second')), () => undefined).sendCode('b@example.com', '1', 10, 'en')).rejects.toThrow('first');
  });
});

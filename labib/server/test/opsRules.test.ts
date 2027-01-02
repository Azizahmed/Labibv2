// What the panel refuses and what its first page says can't wait (src/ops): one refund per payment, "paid, not delivered"
// done by hand, and the rules of an invoice, a bank dispute, a cost and of who a record is given to.
import { beforeEach, describe, expect, it } from 'vitest';
import { DevKeptMailer } from '../src/adapters/messaging';
import { KINDS } from '../src/ops/kinds';
import { sealSecret, totpAt, TOTP_STEP_MS } from '../src/panel/totp';
import { Watch } from '../src/services/watch';
import { DAY, MINUTE } from '../src/util';
import { ADMIN_PW, admin, harness, SECRET, subscribe, withPassword, type Admin, type Harness } from './helpers';

const OWNER = 'owner@labib.test', VIEWER = 'viewer@labib.test';
let h: Harness, a: Admin, box: DevKeptMailer;
/** every request to a server or the relay, and whether servers answer */
let asked: string[], answers: boolean;
const hostFetch = (async (url: string | URL | Request) => {
  asked.push(String(url));
  if (!answers) throw new Error('connect ECONNREFUSED');
  return new Response(JSON.stringify({ computers: 0, maxComputers: 10 }), { headers: { 'content-type': 'application/json' } });
}) as typeof fetch;

const code = (): string => { h.advance(30_000); return a.code(); };
const add = (kind: string, body: Record<string, unknown>, by: Admin = a) => by.call('POST', `/v1/admin/ops/kind/${kind}`, body);
const change = (id: string, body: Record<string, unknown>, by: Admin = a) => by.call('POST', `/v1/admin/ops/record/${id}`, body);
const refusal = (r: { json: any }): string | undefined => r.json?.error?.code;
const invoice = (data: Record<string, unknown> = {}, over: Record<string, unknown> = {}) => ({ title: 'Invoice', status: 'issued', amount: 8900, ...over, data: { what: 'invoice', number: 'INV-1', ...data } });
const cost = (over: Record<string, unknown> = {}, data: Record<string, unknown> = {}) => ({ title: 'Server', amount: 2000, ...over, data: { category: 'server', currency: 'USD', every: 'month', ...data } });
const ticket = (over: Record<string, unknown> = {}) => ({ title: 'It stopped', ...over, data: { category: 'problem', priority: 'normal', channel: 'email' } });
const first = async (): Promise<any> => (await a.call('GET', '/v1/admin/ops')).json;
const now = async (by: Admin = a): Promise<any[]> => (await by.call('GET', '/v1/admin/ops')).json.now;
const accountOf = async (token: string): Promise<string> => (await h.call('GET', '/v1/account', { token })).json.id;
/** a record as one kept before a rule was made: written past the panel */
async function old(kind: keyof typeof KINDS, status: string, data: Record<string, unknown>, over: Record<string, unknown> = {}): Promise<string> {
  const n = await h.ctx.repo.opsRecords.count({ kind }), id = `ops_old_${kind}_${n}`;
  await h.ctx.repo.opsRecords.insert({ id, ref: `${KINDS[kind].letter}-${String(900 + n).padStart(4, '0')}`, kind, status, title: 'Old', accountId: null, assignee: null, dueAt: null, amount: null, data, createdBy: OWNER, createdAt: h.now(), updatedAt: h.now(), closedAt: null, ...over });
  return id;
}
async function server(name: string, state: 'active' | 'draining' | 'removed' = 'active'): Promise<void> {
  await h.ctx.repo.computeHosts.insert({ id: name, url: `https://${name}.test`, token: sealSecret(SECRET, 't'.repeat(40)), state, region: 'riyadh-1', provider: 'vps', computerDomain: `${name}.c.test`, createdAt: h.now(), createdBy: OWNER });
}
/** one look of the server watch, a minute after the last */
async function watch(): Promise<void> { h.advance(MINUTE); await new Watch(h.services).tick(); await h.ctx.alerts.settled(); }
const staffMember = async (email: string, role: string): Promise<Admin> => {
  await withPassword(h, email);
  const r = await a.call('POST', '/v1/admin/staff', { email, role, code: code() });
  expect(r.status).toBe(200);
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
/** what `ComputerService` writes on a payment whose computer was never set up */
async function notDelivered(orderId: string): Promise<void> {
  await h.ctx.repo.changePayment(orderId, (p) => ({ meta: { ...p.meta, notApplied: { what: 'create', computerId: 'cmp_1', at: h.now(), why: 'failed' } }, updatedAt: h.now() }));
}

beforeEach(async () => {
  box = new DevKeptMailer();
  asked = []; answers = true;
  h = await harness({ PANEL_OPERATORS: `${OWNER},${VIEWER}=viewer` }, undefined, { keptMailer: box, hostFetch });
  a = await admin(h, OWNER);
});

describe('the one refund of a payment', () => {
  it('a part is given back only by whoever says they know the rest stays, and it is asked before the code is used', async () => {
    const { orderId } = await subscribe(h);
    const url = `/v1/admin/payments/${orderId}/refund`;
    expect((await a.call('GET', `${url}?amount=1000`)).json).toMatchObject({ can: 'part', refunded: null });
    const c = code(), body = { halalas: 1000, reason: 'Half a month lost', confirm: orderId, code: c };
    expect(refusal(await a.call('POST', url, body))).toBe('refundOnce');
    expect(refusal(await a.call('POST', url, { ...body, once: false, code: '000000' }))).toBe('refundOnce');
    expect(h.payments.refunds).toHaveLength(0);
    // the same code still works
    const r = await a.call('POST', url, { ...body, once: true });
    expect(r.json).toMatchObject({ amountHalalas: 1000, ended: false });
    expect((await a.call('GET', url)).json).toMatchObject({ can: 'none', refunded: { halalas: 1000, at: expect.any(Number) } });
    expect(refusal(await a.call('POST', url, { ...body, once: true, code: code() }))).toBe('refundNot');
    expect(h.payments.refunds).toHaveLength(1);
  });
  it('all of it needs no such word, also when the amount is typed', async () => {
    const { orderId } = await subscribe(h);
    const amount = (await h.ctx.repo.payments.get(orderId))!.amount;
    expect((await a.call('POST', `/v1/admin/payments/${orderId}/refund`, { halalas: amount, reason: 'asked', confirm: orderId, code: code() })).status).toBe(200);
  });
});

describe('paid, not delivered, done by hand', () => {
  it('is marked once by an owner, keeps what failed, is written in the log, and tells the customer nothing', async () => {
    const { orderId, token } = await subscribe(h);
    const url = `/v1/admin/payments/${orderId}/settled`, reason = { reason: 'Made the computer by hand' };
    expect(refusal(await a.call('POST', url, reason))).toBe('nothingToSettle');
    await notDelivered(orderId);
    for (const other of [await admin(h, VIEWER), await staffMember('money@labib.test', 'finance')]) expect((await other.call('POST', url, reason)).status).toBe(403);
    expect(refusal(await a.call('POST', url, { reason: ' x ' }))).toBe('reasonNeeded');
    expect((await a.call('POST', '/v1/admin/payments/ord_none/settled', reason)).status).toBe(404);
    const before = { kept: box.sent.length, mine: (await h.call('GET', '/v1/billing/payments', { token })).json };
    expect((await a.call('POST', url, reason)).json).toEqual({ ok: true });
    expect((await h.ctx.repo.payments.get(orderId))!.meta.notApplied).toMatchObject({ what: 'create', why: 'failed', handled: { at: expect.any(Number), by: OWNER } });
    const log = (await a.call('GET', '/v1/admin/audit')).json.items.find((x: { action: string }) => x.action === 'payment.settled');
    expect(log).toMatchObject({ targetId: orderId, operator: OWNER });
    expect(refusal(await a.call('POST', url, reason))).toBe('nothingToSettle');
    await h.work();
    expect({ kept: box.sent.length, mine: (await h.call('GET', '/v1/billing/payments', { token })).json }).toEqual(before);
  });
  it('waits for nobody once the money went back', async () => {
    const { orderId } = await subscribe(h);
    await notDelivered(orderId);
    await a.call('POST', `/v1/admin/payments/${orderId}/refund`, { reason: 'Never set up', confirm: orderId, code: code() });
    expect(refusal(await a.call('POST', `/v1/admin/payments/${orderId}/settled`, { reason: 'Done by hand' }))).toBe('nothingToSettle');
    expect((await now()).map((x) => x.key)).not.toContain('notDelivered');
  });
});

describe('an invoice', () => {
  it('is issued only with its number and an amount, and today is its day when none is given', async () => {
    expect(refusal(await add('invoice', invoice({ number: '  ' })))).toBe('invoiceNumber');
    for (const amount of [null, 0]) expect(refusal(await add('invoice', invoice({}, { amount })))).toBe('invoiceNumber');
    const waiting = await add('invoice', invoice({ number: null }, { status: 'needed', amount: null }));
    expect(waiting.status).toBe(200);
    expect(waiting.json.record.data.issuedAt).toBeUndefined();
    expect(refusal(await change(waiting.json.record.id, { status: 'issued' }))).toBe('invoiceNumber');
    const done = await change(waiting.json.record.id, { status: 'issued', amount: 8900, data: { number: 'INV-9' } });
    const riyadhDay = new Date(h.now() + 3 * 3_600_000).toISOString().slice(0, 10);
    expect(done.json.record.data.issuedAt).toBe(Date.parse(`${riyadhDay}T00:00:00+03:00`));
    const dated = await add('invoice', invoice({ number: 'INV-10', issuedAt: Date.parse('2026-12-01T00:00:00+03:00') }));
    expect(dated.json.record.data.issuedAt).toBe(Date.parse('2026-12-01T00:00:00+03:00'));
    expect(refusal(await change(dated.json.record.id, { amount: 0 }))).toBe('invoiceNumber');
    expect(refusal(await change(dated.json.record.id, { data: { number: null } }))).toBe('invoiceNumber');
    // emptied: it is today again, not none
    expect((await change(dated.json.record.id, { data: { issuedAt: null } })).json.record.data.issuedAt).toBe(done.json.record.data.issuedAt);
  });
  it('has a number no other live one of its kind has, also when two save at the same moment', async () => {
    const one = (await add('invoice', invoice({ number: 'INV-7' }))).json.record.id;
    expect(refusal(await add('invoice', invoice({ number: ' inv-7 ' })))).toBe('invoiceTwice');
    expect((await add('invoice', invoice({ what: 'credit_note', number: 'INV-7' }))).status).toBe(200);
    // its own, saved again
    expect((await change(one, { data: { number: 'inv-7' } })).status).toBe(200);
    const two = (await add('invoice', invoice({ number: 'INV-8' }))).json.record.id;
    expect(refusal(await change(two, { data: { number: 'INV-7' } }))).toBe('invoiceTwice');
    // a cancelled one holds no number, and can't come back onto a taken one
    await change(one, { status: 'cancelled' });
    expect((await change(two, { data: { number: 'INV-7' } })).status).toBe(200);
    expect(refusal(await change(one, { status: 'issued' }))).toBe('invoiceTwice');
    const both = await Promise.all([add('invoice', invoice({ number: 'INV-20' })), add('invoice', invoice({ number: 'INV-20' }))]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await h.ctx.repo.opsRecords.find({ kind: 'invoice' })).filter((r) => r.data.number === 'INV-20')).toHaveLength(1);
  });
  it('names an order that exists', async () => {
    expect(refusal(await add('invoice', invoice({ orderId: 'ord_none' })))).toBe('noPayment');
    const { orderId } = await subscribe(h);
    expect((await add('invoice', invoice({ orderId }))).status).toBe(200);
  });
  it('one issued before the number was asked counts as missing, and is still noted and closed', async () => {
    const { orderId, token } = await subscribe(h);
    const id = await old('invoice', 'issued', { what: 'invoice', orderId, url: 'https://bills.test/old' });
    expect((await a.call('GET', '/v1/admin/invoices/missing')).json.items).toMatchObject([{ orderId, what: 'invoice' }]);
    expect((await h.call('GET', '/v1/billing/payments', { token })).json.items[0].invoice).toBeNull();
    expect((await change(id, { title: 'Looked at', data: { url: 'https://bills.test/new' } })).status).toBe(200);
    expect((await a.call('POST', `/v1/admin/ops/record/${id}/note`, { kind: 'note', text: 'No number was given' })).status).toBe(200);
    // one part put right while the other is still missing
    expect((await change(id, { amount: 8900 })).status).toBe(200);
    expect((await change(id, { data: { number: 'INV-3' } })).status).toBe(200);
    expect((await a.call('GET', '/v1/admin/invoices/missing')).json.items).toEqual([]);
    expect((await h.call('GET', '/v1/billing/payments', { token })).json.items[0].invoice).toMatchObject({ number: 'INV-3' });
    expect((await change(await old('invoice', 'issued', { what: 'invoice', orderId: 'ord_gone' }), { status: 'cancelled' })).status).toBe(200);
  });
});

describe('a bank dispute', () => {
  it('is about a real paid order, and takes its customer and amount from it', async () => {
    const dispute = (orderId: string, over: Record<string, unknown> = {}) => add('dispute', { title: 'Bank', ...over, data: { orderId } });
    expect(refusal(await dispute('ord_none'))).toBe('noPayment');
    const token = await h.signIn('try@example.com');
    const co = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } });
    await h.pay(co.json.sessionId, { status: 'Declined' });
    expect(refusal(await dispute(co.json.sessionId))).toBe('noPayment');
    const paid = await subscribe(h);
    const accountId = await accountOf(paid.token), amount = (await h.ctx.repo.payments.get(paid.orderId))!.amount;
    const d = await dispute(paid.orderId, { accountId: null, amount: null });
    expect(d.json.record).toMatchObject({ accountId, amount, email: 'you@example.com' });
    expect((await dispute(paid.orderId, { amount: 500 })).json.record).toMatchObject({ accountId, amount: 500 });
    expect(refusal(await change(d.json.record.id, { data: { orderId: 'ord_none' } }))).toBe('noPayment');
  });
  it('an old one about no real order can still be closed', async () => {
    const id = await old('dispute', 'open', { orderId: 'ord_typo' });
    expect((await change(id, { status: 'lost', data: { about: 'The order was mistyped' } })).status).toBe(200);
  });
});

describe('a cost', () => {
  it('that is paid for says what it costs', async () => {
    for (const amount of [null, 0]) expect(refusal(await add('cost', cost({ amount })))).toBe('costAmount');
    const over = (await add('cost', cost({ status: 'ended', amount: null }))).json.record.id;
    expect(refusal(await change(over, { status: 'active' }))).toBe('costAmount');
    const id = (await add('cost', cost())).json.record.id;
    expect(refusal(await change(id, { amount: null }))).toBe('costAmount');
    const was = await old('cost', 'active', { category: 'server', currency: 'USD', every: 'month' });
    expect((await change(was, { dueAt: h.now() + DAY, data: { holder: 'the owner' } })).status).toBe(200);
    expect((await change(was, { status: 'ended' })).status).toBe(200);
  });
  it('ticks the launch list once every server in use has one with an amount', async () => {
    const costs = async (): Promise<boolean> => (await first()).ready.find((x: { key: string }) => x.key === 'costs').ok;
    expect(await costs()).toBe(false);
    await add('cost', cost());
    expect(await costs()).toBe(true);
    await server('host1'); await server('host2', 'draining'); await server('host3', 'removed');
    expect(await costs()).toBe(false);
    await old('cost', 'active', { category: 'server', currency: 'USD', every: 'month', server: 'host1' });
    const ended = await add('cost', cost({ status: 'ended' }, { server: 'host1' }));
    expect(ended.status).toBe(200);
    expect(await costs()).toBe(false);
    expect((await add('cost', cost({}, { server: ' Host1 ' }))).status).toBe(200);
    // host2 is being emptied and holds nothing
    expect(await costs()).toBe(true);
    const { token } = await subscribe(h);
    const computer = (await h.ctx.repo.computers.one({ ownerId: await accountOf(token) }))!;
    await h.ctx.repo.computers.update(computer.id, { providerId: 'host2:box' });
    expect(await costs()).toBe(false);
  });
});

describe('who a record is given to', () => {
  it('is someone whose role can change that kind', async () => {
    await staffMember('money@labib.test', 'finance');
    await staffMember('helper@labib.test', 'support');
    for (const assignee of ['money@labib.test', VIEWER]) expect(refusal(await add('ticket', ticket({ assignee })))).toBe('assigneeCannot');
    expect(refusal(await add('cost', cost({ assignee: 'helper@labib.test' })))).toBe('assigneeCannot');
    expect(refusal(await add('ticket', ticket({ assignee: 'nobody@labib.test' })))).toBe('badField');
    expect((await add('cost', cost({ assignee: 'money@labib.test' }))).status).toBe(200);
    expect((await add('ticket', ticket({ assignee: 'helper@labib.test' }))).status).toBe(200);
    expect((await add('authority', { title: 'Letter', assignee: OWNER, data: { body: 'Court' } })).status).toBe(200);
  });
  it('one given before can stay while the rest is changed', async () => {
    const id = await old('ticket', 'open', { category: 'problem', priority: 'normal', channel: 'email' }, { assignee: VIEWER });
    expect((await change(id, { assignee: VIEWER, status: 'solved' })).json.record).toMatchObject({ assignee: VIEWER, status: 'solved' });
    expect((await change(id, { assignee: null })).json.record.assignee).toBeNull();
    expect(refusal(await change(id, { assignee: VIEWER }))).toBe('assigneeCannot');
  });
});

describe('the automatic answer', () => {
  it('says the message arrived, and only a person’s answer says the team wrote', async () => {
    const token = await h.signIn('sara@example.com');
    await h.ctx.repo.accounts.update(await accountOf(token), { locale: 'en' });
    const sent = await h.call('POST', '/v1/support/reports', { token, body: { category: 'problem', text: 'It stopped' } });
    expect(box.sent.at(-1)!.subject).toBe('[T-0001] We got your message');
    await h.ctx.repo.accounts.update(await accountOf(token), { locale: 'ar' });
    await h.call('POST', '/v1/support/reports', { token, body: { category: 'problem', text: 'وقف العمل' } });
    expect(box.sent.at(-1)!.subject).toBe('[T-0002] وصلتنا رسالتك');
    await a.call('POST', `/v1/admin/ops/record/${sent.json.id}/reply`, { text: 'Try it now.' });
    expect(box.sent.at(-1)!.subject).toBe('[T-0001] رد من فريق لبيب');
  });
});

describe('what can’t wait', () => {
  it('is empty when nothing waits', async () => {
    expect(await now()).toEqual([]);
  });
  it('says each thing once with how many and since when, the worst first, and to each role its own', async () => {
    const began = h.now() - 5 * 3_600_000;
    const incident = (await add('incident', { title: 'Slow', data: { part: 'app', startedAt: began } })).json.record.id;
    await add('incident', { title: 'Past', status: 'over', data: { part: 'app' } });
    await server('host1'); await server('host2', 'draining');
    answers = false; await watch();
    const paid = await subscribe(h), accountId = await accountOf(paid.token);
    await notDelivered(paid.orderId);
    const two = await subscribe(h, 'two@example.com');
    await h.ctx.repo.changePayment(two.orderId, (p) => ({ refundDue: h.now(), meta: { ...p.meta, refunding: { at: h.now() - 10 * MINUTE, amountHalalas: p.amount } } }));
    const token = await h.signIn('try@example.com');
    for (let i = 0; i < 3; i++) await h.pay((await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } })).json.sessionId, { status: 'Declined' });
    const t = (await add('ticket', ticket())).json.record;

    const before = asked.length;
    const list = await now();
    expect(asked.length).toBe(before); // no server was asked for the page
    expect(list.map((x) => [x.key, x.count, x.tab])).toEqual([
      ['incident', 1, 'incident'], ['serverDown', 1, 'servers'], ['notDelivered', 1, 'payments'], ['refundStuck', 1, 'payments'],
      ['declines', 1, 'payments'], ['ticket', 1, 'ticket'], ['noInvoice', 2, 'invoice'],
    ]);
    const by = Object.fromEntries(list.map((x) => [x.key, x]));
    expect(by.incident).toMatchObject({ id: incident, since: began });
    expect(by.serverDown).toMatchObject({ since: expect.any(Number) });
    expect(by.serverDown).not.toHaveProperty('id');
    expect(by.notDelivered.id).toBe(accountId);
    expect(by.refundStuck.id).toBe(await accountOf(two.token));
    expect(by.ticket).toMatchObject({ id: t.id, since: t.createdAt });
    expect(by.noInvoice).not.toHaveProperty('id');
    expect(by.noInvoice.since).toBe((await h.ctx.repo.payments.get(paid.orderId))!.createdAt);

    const keys = async (x: Admin): Promise<string[]> => (await now(x)).map((l) => l.key);
    expect(await keys(await admin(h, VIEWER))).toEqual(list.map((x) => x.key));
    expect(await keys(await staffMember('helper@labib.test', 'support'))).toEqual(['incident', 'ticket']);
    expect(await keys(await staffMember('money@labib.test', 'finance'))).toEqual(['notDelivered', 'refundStuck', 'declines', 'ticket', 'noInvoice']);
    expect(await keys(await staffMember('tech@labib.test', 'tech'))).toEqual(['incident', 'serverDown', 'ticket']);
  });
  it('a server counts while it takes computers or holds one, until it answers again', async () => {
    const keys = async (): Promise<string[]> => (await now()).map((x) => x.key);
    await server('host1'); await server('host2', 'draining');
    answers = false; await watch();
    expect((await now()).find((x) => x.key === 'serverDown')).toMatchObject({ count: 1 });
    answers = true; await watch();
    expect(await keys()).toEqual([]);
  });
  it('says when no server takes new computers', async () => {
    const line = async (): Promise<unknown> => (await now()).find((x) => x.key === 'noServer');
    expect(await line()).toBeUndefined(); // no servers at all, and computers don't come from them here
    await server('host1', 'draining');
    expect(await line()).toEqual({ key: 'noServer', count: 1, since: null, tab: 'servers' });
    await server('host2');
    expect(await line()).toBeUndefined();
  });
  it('a ticket waits since the first word that has no answer', async () => {
    const token = await h.signIn('sara@example.com');
    const sent = await h.call('POST', '/v1/support/reports', { token, body: { category: 'problem', text: 'It stopped' } });
    await a.call('POST', `/v1/admin/ops/record/${sent.json.id}/reply`, { text: 'Try it now.' });
    expect(await now()).toEqual([]); // it waits for them
    h.advance(5 * MINUTE);
    await h.call('POST', `/v1/support/reports/${sent.json.id}/reply`, { token, body: { text: 'Still stopped' } });
    const wrote = (await h.ctx.repo.opsEvents.find({ recordId: sent.json.id, kind: 'in' }))[0]!.at;
    h.advance(5 * MINUTE);
    await h.call('POST', `/v1/support/reports/${sent.json.id}/reply`, { token, body: { text: 'Hello?' } });
    expect(await now()).toEqual([{ key: 'ticket', count: 1, since: wrote, tab: 'ticket', id: sent.json.id }]);
    await add('ticket', ticket());
    expect((await now())[0]).toMatchObject({ count: 2, since: wrote });
    expect((await now())[0]).not.toHaveProperty('id');
  });
  it('a refund just asked for isn’t stuck yet; one the service refused is', async () => {
    const { orderId } = await subscribe(h);
    const refunds = async (): Promise<unknown> => (await now()).find((x) => x.key === 'refundStuck');
    await h.ctx.repo.changePayment(orderId, (p) => ({ refundDue: h.now(), meta: { ...p.meta, refunding: { at: h.now(), amountHalalas: p.amount } } }));
    expect(await refunds()).toBeUndefined();
    await h.ctx.repo.changePayment(orderId, (p) => ({ meta: { ...p.meta, refunding: { ...p.meta.refunding!, refused: true } } }));
    expect(await refunds()).toMatchObject({ count: 1 });
  });
});

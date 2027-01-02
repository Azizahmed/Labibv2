// What the panel says about customers, to whom (src/panel/service.ts): the lists and search, Labib's own people left out
// of the figures, amounts only for the roles that work with money, deleting an account, and names in the log.
import { afterEach, describe, expect, it } from 'vitest';
import type { SubscriptionRow } from '../src/db/tables';
import { DAY } from '../src/util';
import { admin, harness, subscribe, withPassword, type Admin, type Harness } from './helpers';

const OWNER = 'owner@labib.test', TECH = 'tech@labib.test', SUPPORT = 'support@labib.test', FINANCE = 'finance@labib.test', VIEWER = 'viewer@labib.test';

let h: Harness;
afterEach(async () => { await h.close(); });
const start = async (): Promise<Harness> => (h = await harness({ PANEL_OPERATORS: `${OWNER},${TECH}=tech,${SUPPORT}=support,${FINANCE}=finance,${VIEWER}=viewer` }));
/** the next code of this operator's authenticator: each works once, so the clock goes on by one */
const code = (a: Admin): string => { h.advance(30_000); return a.code(); };
const said = (r: { status: number; json: any }): [number, string | undefined] => [r.status, r.json.error?.code];
const idOf = async (email: string): Promise<string> => (await h.ctx.repo.accounts.one({ email }))!.id;
const person = async (email: string): Promise<string> => (await h.services.auth.makeAccount(email)).id;
const plan = (ownerId: string, over: Partial<SubscriptionRow> = {}): Promise<SubscriptionRow> => h.ctx.repo.subscriptions.insert({
  id: `sub_${ownerId}`, ownerKind: 'account', ownerId, plan: 'starter', interval: 'monthly', status: 'active', periodStart: h.now(), periodEnd: h.now() + 30 * DAY, seats: null, cancelAtPeriodEnd: false,
  scheduledChange: null, trialEndsAt: null, pastDueEndsAt: null, recurringToken: null, region: 'sa', endedAt: null, createdAt: h.now(), updatedAt: h.now(), free: null, ...over,
});
const list = async (a: Admin, query = '') => (await a.call('GET', `/v1/admin/customers${query}`)).json;
const emails = async (a: Admin, query: string): Promise<string[]> => (await list(a, query)).rows.map((r: { email: string }) => r.email).sort();
/** every amount an answer holds, wherever it is */
const amounts = (x: unknown, key = ''): string[] => {
  if (x !== null && typeof x === 'object') return Object.entries(x).flatMap(([k, v]) => amounts(v, k));
  return /halalas|amount|^offer$/i.test(key) && x !== null ? [key] : [];
};

describe('amounts', () => {
  it('reach the roles that work with money, and no other, on any page', async () => {
    await start();
    const { orderId } = await subscribe(h, 'a@example.com');
    await subscribe(h, 'lead@example.com', { plan: 'team', interval: 'monthly', members: 3, teamName: 'Acme' });
    const id = await idOf('a@example.com');
    const team = (await h.ctx.repo.teams.find({}))[0]!;
    const pages = ['/v1/admin/overview', '/v1/admin/customers', `/v1/admin/customers?q=${orderId}`, `/v1/admin/customers/${id}`, '/v1/admin/teams', `/v1/admin/teams/${team.id}`, '/v1/admin/servers', '/v1/admin/moves'];
    for (const email of [SUPPORT, TECH]) {
      const a = await admin(h, email);
      for (const p of pages) {
        const r = await a.call('GET', p);
        expect([r.status, amounts(r.json)], `${email} ${p}`).toEqual([200, []]);
      }
      // the plan itself they still see: its name, where it stands and its date
      const d = (await a.call('GET', `/v1/admin/customers/${id}`)).json;
      expect([d.payments, d.line.plan]).toEqual([null, expect.objectContaining({ plan: 'starter', status: 'active', periodEnd: expect.any(Number), monthlyHalalas: null, offer: null })]);
      for (const p of ['/v1/admin/payments', '/v1/admin/audit']) expect(said(await a.call('GET', p)), `${email} ${p}`).toEqual([403, 'readOnly']);
    }
    for (const email of [OWNER, FINANCE, VIEWER]) {
      const a = await admin(h, email);
      expect((await a.call('GET', '/v1/admin/overview')).json.overview.monthlyHalalas, email).toBeGreaterThan(0);
      expect((await list(a, '?q=a@example.com')).rows[0].plan.monthlyHalalas, email).toBe(8_900);
      expect((await a.call('GET', `/v1/admin/customers/${id}`)).json.payments, email).toMatchObject([{ id: orderId, amount: 8_900, notApplied: false, handled: false }]);
      expect((await a.call('GET', `/v1/admin/teams/${team.id}`)).json.team.plan.monthlyHalalas, email).toBeGreaterThan(0);
      expect((await a.call('GET', '/v1/admin/teams')).json.items[0].plan.monthlyHalalas, email).toBeGreaterThan(0);
    }
  });

  it('a payment that paid for nothing asks for someone until it is done by hand or given back', async () => {
    await start();
    const { orderId } = await subscribe(h, 'a@example.com');
    const owner = await admin(h, OWNER);
    const line = async () => (await owner.call('GET', '/v1/admin/payments')).json.rows[0];
    const p = (await h.ctx.repo.payments.get(orderId))!;
    const notApplied = { what: 'resize' as const, computerId: 'x', at: h.now(), why: 'failed' as const };
    await h.ctx.repo.payments.update(orderId, { meta: { ...p.meta, notApplied } });
    expect(await line()).toMatchObject({ notApplied: true, handled: false });
    await h.ctx.repo.payments.update(orderId, { meta: { ...p.meta, notApplied: { ...notApplied, handled: { at: h.now(), by: OWNER } } } });
    expect(await line()).toMatchObject({ notApplied: false, handled: true });
    await h.ctx.repo.payments.update(orderId, { meta: { ...p.meta, notApplied, refund: { id: 'r', amountHalalas: 8_900, at: h.now() } } });
    expect(await line()).toMatchObject({ notApplied: false, handled: false });
  });
});

describe('the customers', () => {
  it('are cut into lists, each counted', async () => {
    await start();
    const owner = await admin(h, OWNER);
    const of = async (email: string, over?: Partial<SubscriptionRow>, account: { suspended?: boolean; deletedAt?: number } = {}) => {
      const id = await person(email);
      if (over) await plan(id, over);
      await h.ctx.repo.accounts.update(id, account);
    };
    await of('pays@x.test', {});
    await of('leaving@x.test', { cancelAtPeriodEnd: true });
    await of('gift@x.test', { free: { by: OWNER, at: h.now(), until: h.now() + DAY }, cancelAtPeriodEnd: true });
    await of('trial@x.test', { trialEndsAt: h.now() + DAY });
    await of('owes@x.test', { status: 'past_due' });
    await of('held@x.test', { status: 'on_hold' });
    await of('ended@x.test', { status: 'expired' });
    await of('never@x.test');
    await of('stopped@x.test', {}, { suspended: true });
    await of('closed@x.test', { status: 'expired' }, { deletedAt: h.now() });
    const onList = (show: string) => emails(owner, `?q=@x.test&show=${show}`);
    expect(await onList('paying')).toEqual(['leaving@x.test', 'pays@x.test', 'stopped@x.test']);
    expect(await onList('free')).toEqual(['gift@x.test']);
    expect(await onList('trial')).toEqual(['trial@x.test']);
    expect(await onList('late')).toEqual(['held@x.test', 'owes@x.test']);
    expect(await onList('cancelling')).toEqual(['leaving@x.test']);
    expect(await onList('none')).toEqual(['ended@x.test', 'never@x.test']);
    expect(await onList('suspended')).toEqual(['stopped@x.test']);
    expect((await list(owner, '?q=@x.test&show=late')).counts).toEqual({ all: 10, paying: 3, free: 1, trial: 1, late: 2, cancelling: 1, none: 2, suspended: 1 });
    expect(await onList('nonsense')).toHaveLength(10);
  });

  it('come a page at a time, nobody skipped or twice though all were made in one millisecond', async () => {
    await start();
    const owner = await admin(h, OWNER);
    const at = h.now();
    for (let i = 0; i < 230; i += 1) await h.ctx.repo.accounts.insert({ id: `acc_${String(i).padStart(3, '0')}`, email: `p${i}@many.test`, phone: null, name: null, createdAt: at, emailVerified: true, timeZone: null, locale: null, suspended: false, deletedAt: null });
    const seen: string[] = [];
    let before = '', pages = 0;
    do {
      const r = await list(owner, `?q=many.test${before}`);
      seen.push(...r.rows.map((x: { id: string }) => x.id));
      expect([r.more, r.counts.all]).toEqual([r.next !== null, 230]);
      before = r.next ? `&before=${encodeURIComponent(r.next)}` : '';
      pages += 1;
    } while (before);
    expect([pages, seen.length, new Set(seen).size]).toEqual([3, 230, 230]);
  });

  it('are found by an order, a computer or a team, and the row says which', async () => {
    await start();
    const { orderId } = await subscribe(h, 'a@example.com');
    await subscribe(h, 'lead@example.com', { plan: 'team', interval: 'monthly', members: 3, teamName: 'Nakheel Studio' });
    const team = (await h.ctx.repo.teams.find({}))[0]!;
    await h.ctx.repo.teamMembers.insert({ id: `${team.id}:m`, teamId: team.id, accountId: await person('sara@example.com'), role: 'member', since: h.now() });
    const own = (await h.ctx.repo.computers.one({ ownerKind: 'account', ownerId: await idOf('a@example.com') }))!;
    const owner = await admin(h, OWNER);
    const found = async (q: string) => (await list(owner, `?q=${encodeURIComponent(q)}`)).rows.map((r: { email: string; via?: unknown }) => [r.email, r.via]).sort();
    expect(await found(orderId)).toEqual([['a@example.com', { kind: 'order', text: orderId }]]);
    expect(await found(own.id)).toEqual([['a@example.com', { kind: 'computer', text: own.id }]]);
    const both = [['lead@example.com', { kind: 'team', text: 'Nakheel Studio' }], ['sara@example.com', { kind: 'team', text: 'Nakheel Studio' }]];
    expect(await found('nakheel')).toEqual(both);
    expect(await found(team.id)).toEqual(both);
    const shared = (await h.ctx.repo.computers.one({ ownerKind: 'team', ownerId: team.id }))!;
    expect((await found(shared.id)).map((r: unknown[]) => r[0])).toEqual(['lead@example.com', 'sara@example.com']);
    // their own email says enough
    expect(await found('SARA@')).toEqual([['sara@example.com', undefined]]);
    expect(await found('ord_nobody')).toEqual([]);
  });

  it('leave Labib’s own people out of the figures, and say who they are', async () => {
    await start();
    const owner = await admin(h, OWNER);
    await subscribe(h, 'a@example.com');
    // one of the server's list, who bought a plan to try it, and one an owner added from the panel
    await subscribe(h, SUPPORT);
    await withPassword(h, 'helper@labib.test');
    expect((await owner.call('POST', '/v1/admin/staff', { email: 'Helper@labib.test', role: 'support', code: code(owner) })).status).toBe(200);
    await plan(await idOf('helper@labib.test'), { status: 'past_due' });
    const { overview } = (await owner.call('GET', '/v1/admin/overview')).json;
    expect(overview).toMatchObject({ customers: 1, newCustomers30: 1, staffAccounts: 3, payingCustomers: 1, pastDue: 0, trials: 0, freePlans: 0, monthlyHalalas: 8_900, received30Halalas: 2 * 8_900 });
    expect(Object.fromEntries((await list(owner)).rows.map((r: { email: string; staff: boolean }) => [r.email, r.staff]))).toEqual({ 'a@example.com': false, [OWNER]: true, [SUPPORT]: true, 'helper@labib.test': true });
    expect((await owner.call('GET', `/v1/admin/customers/${await idOf('helper@labib.test')}`)).json).toMatchObject({ staff: true, line: { staff: true } });
    expect((await owner.call('GET', `/v1/admin/customers/${await idOf('a@example.com')}`)).json).toMatchObject({ staff: false });
  });
});

describe('deleting an account from the panel', () => {
  const reason = 'They wrote to support';
  const remove = (a: Admin, id: string, over: Record<string, unknown>) => a.call('POST', `/v1/admin/customers/${id}/delete`, { reason, confirm: 'a@example.com', ...over });
  const page = async (a: Admin, id: string) => (await a.call('GET', `/v1/admin/customers/${id}`)).json;

  it('is the owner’s, with a code that is taken only once everything else is right', async () => {
    await start();
    await subscribe(h, 'a@example.com');
    const id = await idOf('a@example.com');
    for (const email of [SUPPORT, TECH, FINANCE, VIEWER]) {
      const a = await admin(h, email);
      expect((await page(a, id)).canDelete, email).toBe(false);
      expect(said(await remove(a, id, { code: code(a) })), email).toEqual([403, 'readOnly']);
      expect(said(await a.call('POST', `/v1/admin/customers/${id}/delete/undo`, { reason })), email).toEqual([403, 'readOnly']);
    }
    const owner = await admin(h, OWNER);
    expect(await page(owner, id)).toMatchObject({ canDelete: true, deletion: null });
    const c = code(owner);
    expect(said(await remove(owner, id, { reason: ' x ', code: c }))).toEqual([400, 'reasonNeeded']);
    expect(said(await remove(owner, id, { confirm: 'b@example.com', code: c }))).toEqual([400, 'confirmMismatch']);
    expect(said(await remove(owner, 'acc_nobody', { code: c }))).toEqual([404, 'noCustomer']);
    expect(said(await remove(owner, id, {}))).toEqual([401, 'badCode']);
    expect(await h.ctx.repo.accountDeletions.count({})).toBe(0);
    expect((await remove(owner, id, { code: c })).json.deletion).toMatchObject({ by: 'operator', started: false });
    expect(await page(owner, id)).toMatchObject({ canDelete: true, deletion: { by: 'operator' } });
    expect(said(await owner.call('POST', `/v1/admin/customers/${id}/delete/undo`, { reason: '' }))).toEqual([400, 'reasonNeeded']);
    expect((await owner.call('POST', `/v1/admin/customers/${id}/delete/undo`, { reason })).status).toBe(200);
    expect((await page(owner, id)).deletion).toBeNull();
  });

  it('never takes an account that runs the panel, nor the only admin of a team others are on', async () => {
    await start();
    const owner = await admin(h, OWNER);
    await admin(h, VIEWER);
    await subscribe(h, 'a@example.com', { plan: 'team', interval: 'monthly', members: 3, teamName: 'Acme' });
    const team = (await h.ctx.repo.teams.find({}))[0]!;
    await h.ctx.repo.teamMembers.insert({ id: `${team.id}:m`, teamId: team.id, accountId: await person('sara@example.com'), role: 'member', since: h.now() });
    const c = code(owner);
    for (const email of [OWNER, VIEWER]) {
      const id = await idOf(email);
      expect((await page(owner, id)).canDelete, email).toBe(false);
      expect(said(await remove(owner, id, { confirm: email, code: c })), email).toEqual([409, 'conflict']);
    }
    expect(said(await remove(owner, await idOf('a@example.com'), { code: c }))).toEqual([409, 'last_admin']);
    // and the code is still good
    expect((await remove(owner, await idOf('sara@example.com'), { confirm: 'sara@example.com', code: c })).status).toBe(200);
  });
});

describe('the log', () => {
  it('names what was acted on: an email, a team, a server, a record, a computer’s person', async () => {
    await start();
    const owner = await admin(h, OWNER);
    await subscribe(h, 'a@example.com');
    await subscribe(h, 'lead@example.com', { plan: 'team', interval: 'monthly', members: 3, teamName: 'Acme' });
    const id = await idOf('a@example.com');
    const team = (await h.ctx.repo.teams.find({}))[0]!;
    const computer = (await h.ctx.repo.computers.one({ ownerKind: 'account', ownerId: id }))!;
    const record = (await owner.call('POST', '/v1/admin/ops/kind/ticket', { title: 'Help', data: { category: 'problem', priority: 'normal', channel: 'email' } })).json.record;
    const audit = h.services.panel.audit.bind(h.services.panel);
    await audit(OWNER, 'customer.reset_link', { targetKind: 'account', targetId: id });
    await audit(OWNER, 'team.admin', { targetKind: 'team', targetId: team.id });
    await audit(OWNER, 'computer.move', { targetKind: 'computer', targetId: computer.id });
    await audit(OWNER, 'server.draining', { targetKind: 'operator', targetId: 'host1' });
    await audit(OWNER, 'payment.refund', { targetKind: 'payment', targetId: 'ord_1' });
    await audit(OWNER, 'customer.suspend', { targetKind: 'account', targetId: 'acc_gone' });
    const items = (await owner.call('GET', '/v1/admin/audit')).json.items as { action: string; targetId: string; targetName: string | null }[];
    const name = (action: string, targetId: string) => items.find((x) => x.action === action && x.targetId === targetId)!.targetName;
    expect([
      name('customer.reset_link', id), name('team.admin', team.id), name('computer.move', computer.id), name('server.draining', 'host1'), name('record.add', record.id), name('payment.refund', 'ord_1'), name('customer.suspend', 'acc_gone'),
    ]).toEqual(['a@example.com', 'Acme', 'a@example.com', 'host1', record.ref, null, null]);
    expect((await owner.call('GET', `/v1/admin/customers/${id}`)).json.history).toMatchObject([{ action: 'customer.reset_link', targetName: 'a@example.com' }]);
  });
});

describe('staff', () => {
  it('each is listed with what their role can change, and a new role leaves them only that', async () => {
    await start();
    const owner = await admin(h, OWNER);
    await withPassword(h, 'helper@labib.test');
    const join = (role: string) => owner.call('POST', '/v1/admin/staff', { email: 'helper@labib.test', role, code: code(owner) });
    expect((await join('support')).status).toBe(200);
    const writes = async (email: string): Promise<string[]> => (await owner.call('GET', '/v1/admin/staff')).json.items.find((x: { email: string }) => x.email === email).writes;
    expect(await writes(VIEWER)).toEqual([]);
    expect(await writes(FINANCE)).toEqual(expect.arrayContaining(['invoice', 'cost', 'lead']));
    expect(await writes(FINANCE)).not.toContain('ticket');
    expect(await writes('helper@labib.test')).toEqual(expect.arrayContaining(['ticket', 'lead']));
    const ticket = async (status = 'open') => {
      const r = (await owner.call('POST', '/v1/admin/ops/kind/ticket', { title: 'Help', assignee: 'helper@labib.test', data: { category: 'problem', priority: 'normal', channel: 'email' } })).json.record;
      if (status !== 'open') await owner.call('POST', `/v1/admin/ops/record/${r.id}`, { status });
      return r.id as string;
    };
    const lead = (await owner.call('POST', '/v1/admin/ops/kind/lead', { title: 'A school', assignee: 'helper@labib.test', data: { source: 'event' } })).json.record.id;
    const open = await ticket(), solved = await ticket('solved');
    // finance works on leads and not on complaints; what is over stays as it was
    expect((await join('finance')).status).toBe(200);
    const who = async (id: string) => (await h.ctx.repo.opsRecords.get(id))!.assignee;
    expect([await who(open), await who(solved), await who(lead)]).toEqual([null, 'helper@labib.test', 'helper@labib.test']);
  });
});

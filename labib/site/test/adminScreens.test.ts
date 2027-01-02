// The operators' panel as it is drawn: who is offered what on the servers, what a role without the money sees, and what a
// line of the payments and of the audit log says.
import { createElement as h, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { AuditTable, CustomerPage, Customers, CustomersTable, customersPath, PaymentsTable, TeamPage, type CustomerDetail, type PaymentRow } from '../components/AdminRecords';
import { Header } from '../components/Chrome';
import { Servers, type ServerItem } from '../components/Servers';
import { ADMIN, fill, REFUSALS } from '../lib/adminWords';
import { ApiClientError, sessionEnded } from '../lib/api';

afterEach(() => vi.unstubAllGlobals());
const c = ADMIN.en;
const none = () => undefined;
const call = async <T,>(): Promise<T> => ({}) as T;

const server = (name: string, over: Partial<ServerItem> = {}): ServerItem => ({
  name, url: `https://${name}.labib.bot`, state: 'active', region: 'riyadh-1', provider: 'vps', computerDomain: `${name}.c.labib.bot`,
  reachable: true, computers: 0, running: 0, maxComputers: 8, memAvailableMb: 4096, image: 'img', imagePresent: true, placed: 0, ...over,
});
const servers = (list: ServerItem[], may: { canRun: boolean; canHost: boolean }) => renderToStaticMarkup(h(Servers, { lang: 'en', servers: list, call, ...may, onChanged: async () => {}, onRead: none }));
const owner = { canRun: true, canHost: true }, tech = { canRun: true, canHost: false }, viewer = { canRun: false, canHost: false };
/** the Remove button of a server */
const removes = (html: string, name: string) => html.includes(`id="srv-remove-${name}"`);

test('each server says its state, whether it answers and its room', () => {
  const html = servers([server('host1', { computers: 3 }), server('host2', { state: 'draining', reachable: false, computers: null, maxComputers: null })], owner);
  for (const words of [c.active, c.draining, c.reachable, c.unreachable, fill(c.room, { n: 3, max: 8 }), c.roomUnknown]) assert.ok(html.includes(words), words);
});

test('only an owner is offered adding and removing; technical staff are told why', () => {
  const list = [server('host1'), server('host2')];
  const forOwner = servers(list, owner);
  assert.ok(forOwner.includes(c.addServerTitle) && removes(forOwner, 'host1'));
  const forTech = servers(list, tech);
  assert.ok(!forTech.includes(c.addServerTitle) && !removes(forTech, 'host1'));
  assert.ok(forTech.includes(c.drainBtn) && forTech.includes(c.testBtn));
  assert.ok(forTech.includes(REFUSALS.hostOwner!.en));
  const forViewer = servers(list, viewer);
  assert.ok(!forViewer.includes(c.drainBtn) && !forViewer.includes(c.testBtn) && !forViewer.includes(REFUSALS.hostOwner!.en) && !removes(forViewer, 'host1'));
});

test('there is no Remove button while it can’t work, and the reason stands in its place', () => {
  const busy = servers([server('host1', { placed: 2 }), server('host2')], owner);
  assert.ok(!removes(busy, 'host1') && removes(busy, 'host2'));
  assert.ok(busy.includes(fill(c.removeBusy, { n: 2 })));
  // the only one that takes new computers stays; an idle one beside it may go
  const last = servers([server('host1'), server('host2', { state: 'draining' })], owner);
  assert.ok(!removes(last, 'host1') && removes(last, 'host2'));
  assert.ok(last.includes(c.removeLast));
  // nothing is removed or stopped by the press itself
  assert.ok(!busy.includes('confirm-box'));
});

const detail = (over: Partial<CustomerDetail> = {}): CustomerDetail => ({
  line: { id: 'acc_1', email: 'sara@example.com', name: 'Sara', createdAt: 1, suspended: false, deleted: false, status: 'active', plan: { plan: 'pro', interval: 'monthly', status: 'active', monthlyHalalas: 22900, periodEnd: 2 } },
  phone: null, locale: null, timeZone: null, devices: 1, emailVerified: true, isOperator: false, canSuspend: false, computer: null, teams: [], payments: [], ...over,
});
const customer = (d: CustomerDetail) => renderToStaticMarkup(h(CustomerPage, { lang: 'en', d, busy: false, onBack: none, openTeam: none, onSuspend: async () => true }));

test('a role without the money sees the plan, not the price or the payments, and is told who does', () => {
  const full = customer(detail());
  assert.ok(full.includes('229 SAR') && !full.includes(c.paymentsHidden));
  const d = detail({ payments: null });
  d.line.plan = { ...d.line.plan!, monthlyHalalas: null, offer: null };
  const bare = customer(d);
  assert.ok(!bare.includes('SAR') && !bare.includes(`>${c.tabPayments}<`));
  assert.ok(bare.includes(c.paymentsHidden) && bare.includes('Pro') && bare.includes(c.renews));

  const team = { team: { id: 't_1', name: 'Acme', createdAt: 1, members: 0, archived: false, plan: { plan: 'team', status: 'active', monthlyHalalas: null } }, logins: 'own', computer: null, openInvites: 0, members: [] };
  assert.ok(renderToStaticMarkup(h(TeamPage, { lang: 'en', d: team, onBack: none, openCustomer: none })).includes(c.paymentsHidden));
});

test('Labib’s own people are marked, and a row found by something else says by what', () => {
  const row = { ...detail().line, staff: true, via: { kind: 'order' as const, text: 'ord_9' } };
  const html = renderToStaticMarkup(h(CustomersTable, { lang: 'en', rows: [row], empty: c.none, open: none }));
  assert.ok(html.includes(c.staff) && html.includes('Found by order \u2068ord_9\u2069'));
  assert.ok(customer(detail({ staff: true, line: row })).includes(c.staff));
});

test('the customers are asked for by search, chip and page, and read as loading until they arrive', () => {
  assert.equal(customersPath('', 'all'), '/v1/admin/customers');
  assert.equal(customersPath('a b&c', 'late', '5.acc_1'), '/v1/admin/customers?q=a+b%26c&show=late&before=5.acc_1');
  const html = renderToStaticMarkup(h(Customers, { lang: 'en', call, q: '', typed: '', show: 'late', version: 0, onTyped: none, onSearch: none, onShow: none, open: none }));
  assert.ok(html.includes(c.loading) && html.includes(c.searchHint));
  assert.match(html, new RegExp(`aria-pressed="true">${c.shows.late}<`));
});

const payment: PaymentRow = { id: 'ord_1', at: 1, email: 'sara@example.com', accountId: 'acc_1', purpose: 'upgrade', amount: 100, status: 'approved', refundedHalalas: 0, plan: null };
const payments = (p: PaymentRow) => renderToStaticMarkup(h(PaymentsTable, { lang: 'en', rows: [p], refund: none, settle: none }));

test('a payment that wasn’t delivered can be marked as done, and then says so', () => {
  assert.ok(payments({ ...payment, notApplied: true }).includes(c.markDone));
  const done = payments({ ...payment, handled: true });
  assert.ok(done.includes(c.handled) && !done.includes(c.markDone));
  assert.ok(!payments(payment).includes(c.markDone));
});

test('the audit log names what was acted on, with its number below', () => {
  const line = { id: 'aud_1', at: 1, operator: 'me@labib.bot', action: 'customer.suspend', targetKind: 'account', targetId: 'acc_1', targetName: 'sara@example.com', ip: null };
  const html = renderToStaticMarkup(h(AuditTable, { lang: 'en', rows: [line], open: none }));
  assert.match(html, /<bdi>sara@example\.com<\/bdi><\/button><span class="sub mono"><bdi dir="ltr">acc_1<\/bdi>/);
  // nothing to call it by: the number alone, once
  const bare = renderToStaticMarkup(h(AuditTable, { lang: 'en', rows: [{ ...line, targetName: null }], open: none }));
  assert.equal(bare.split('acc_1').length - 1, 1);
});

/** every element of a tree */
const all = (node: ReactNode): ReactElement<Record<string, unknown>>[] => {
  if (Array.isArray(node)) return node.flatMap(all);
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [node, ...all(node.props.children as ReactNode)];
};

test('the panel’s language link opens at the same place, and other pages’ links are left alone', () => {
  vi.stubGlobal('window', { location: { hash: '#ticket/ops_1' } });
  const links = (keepPlace: boolean) => all(Header({ lang: 'ar', path: '/admin/', keepPlace })).filter((e) => e.props.hrefLang === 'en');
  assert.equal(links(true).length, 2);
  for (const a of links(true)) {
    const pressed = { hash: '' };
    (a.props.onClick as (e: unknown) => void)({ currentTarget: pressed });
    assert.equal(pressed.hash, '#ticket/ops_1');
  }
  assert.ok(links(false).every((a) => a.props.onClick === undefined));
});

test('a wrong authenticator code ends no session, though the server answers it with 401', () => {
  assert.ok(sessionEnded(new ApiClientError(401, 'unauthorized', '')));
  assert.ok(!sessionEnded(new ApiClientError(401, 'badCode', '')));
  assert.ok(!sessionEnded(new ApiClientError(403, 'readOnly', '')));
});

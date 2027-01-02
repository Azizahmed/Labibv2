import { afterAll, describe, expect, it } from 'vitest';
import { FakeGoogle } from '../src/adapters/google';
import { memoryRepo, pgRepo, type Repo } from '../src/db/repo';
import * as T from '../src/db/tables';
import { DELETE_WAIT_DAYS, GONE_MEMBER } from '../src/services/deletion';
import { hashPassword } from '../src/services/passwords';
import { totpAt, TOTP_STEP_MS } from '../src/panel/totp';
import { panelEnrolCommand } from '../src/admin/panelEnrol';
import { DAY, MINUTE } from '../src/util';
import { harness, OtherMailer, pgSchemaUrl, subscribe, type Harness } from './helpers';

/** step 14: an account is deleted, wholly and only it (services/deletion.ts, leaving.ts) */
const HOUR = 60 * MINUTE;
const ALICE = 'alice@x.test';
const PW = 'a long enough password 9';
const DEVICE = { name: 'Alice’s Mac', platform: 'macos' };

const idOf = async (h: Harness, email: string) => (await h.ctx.repo.accounts.one({ email }))!.id;
/** (codes are limited, so time passes between sign-ins) */
const signIn = async (h: Harness, email: string, device?: { name: string; platform: string }) => { h.advance(4 * MINUTE); return h.signIn(email, device); };
const subscribed = async (h: Harness, email: string) => { h.advance(4 * MINUTE); return subscribe(h, email); };
/** a code to an address, half a minute after the last one */
const codeFor = async (h: Harness, email: string): Promise<string> => { h.advance(31_000); expect((await h.call('POST', '/v1/auth/otp/request', { body: { identifier: email } })).status).toBe(200); return h.mail.lastCode(email)!; };
/** ask as the app does, with a code sent to the email */
const ask = async (h: Harness, token: string, o: { confirm?: string; code?: string; password?: string } = {}) => h.call('POST', '/v1/account/deletion', { token, body: { confirm: ALICE, ...(o.code || o.password ? {} : { code: await codeFor(h, ALICE) }), ...o } });
/** the hour's jobs, and what they queue */
async function hour(h: Harness) {
  await h.services.deletion.sweep();
  for (let i = 0; i < 4; i++) { await h.work(); h.advance(20 * MINUTE); }
  await h.work();
  await h.ctx.alerts.settled();
}
async function team(h: Harness, email: string, name: string, members = 3) {
  const token = await signIn(h, email);
  const co = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'team', interval: 'monthly', members, teamName: name } });
  expect(co.status, JSON.stringify(co.json)).toBe(200);
  await h.pay(co.json.sessionId);
  await h.work();
  const id = (await h.call('GET', '/v1/account', { token })).json.teams.find((t: { name: string }) => t.name === name).id as string;
  return { token, id };
}
async function join(h: Harness, admin: string, id: string, email: string, role: 'admin' | 'member' = 'member') {
  expect((await h.call('POST', `/v1/teams/${id}/invites`, { token: admin, body: { email, role } })).status).toBe(200);
  const t = new URL(h.mail.invites.at(-1)!.link).searchParams.get('token');
  const token = await signIn(h, email);
  expect((await h.call('POST', '/v1/invites/accept', { token, body: { token: t } })).status).toBe(200);
  return token;
}
const hash = hashPassword(PW);
const setPassword = async (h: Harness, email: string) => h.ctx.repo.passwords.insert({ id: await idOf(h, email), hash: await hash, updatedAt: h.now() });

/**
 * Alice with everything an account can have, and other people around her: her own plan and computer, a team of her own
 * with nobody on it, Bob's team where she is a member and paired a device, and Dana, whose address contains hers.
 */
async function world(h: Harness) {
  const bob = await team(h, 'bob@x.test', 'Bobs');
  await join(h, bob.token, bob.id, ALICE);
  const dana = await subscribed(h, `dana-${ALICE}`);
  await subscribed(h, ALICE);
  await setPassword(h, ALICE);
  const alice = await signIn(h, ALICE, DEVICE);
  const own = await team(h, ALICE, 'Alices');
  const id = await idOf(h, ALICE);
  const r = h.ctx.repo;
  const now = h.now();
  await h.services.auth.updateProfile(id, { name: 'Alice', phone: '+966512345678' });
  await h.services.computers.noteLocale((await r.accounts.get(id))!, { timeZone: 'Asia/Riyadh', locale: 'en' });
  const bobs = (await r.computers.one({ ownerKind: 'team', ownerId: bob.id }))!;
  const mine = (await r.computers.one({ ownerKind: 'account', ownerId: id }))!;
  const danaId = await idOf(h, `dana-${ALICE}`);
  for (const [n, computerId, accountId, memberId] of [['1', bobs.id, id, id], ['2', bobs.id, await idOf(h, 'bob@x.test'), await idOf(h, 'bob@x.test')], ['3', mine.id, id, null]] as const) {
    await r.pairings.insert({ id: `p${n}`, computerId, accountId, deviceId: `d${n}`, name: 'Phone', platform: 'ios', role: 'full', memberId, pairedAt: now, lastSeenAt: now });
  }
  await r.accessLog.insert({ id: 'l1', computerId: bobs.id, at: now, action: 'control.pairing', actor: 'user', reason: ALICE });
  await r.accessLog.insert({ id: 'l2', computerId: bobs.id, at: now, action: 'control.pairing', actor: 'user', reason: `dana-${ALICE}` });
  await r.identities.insert({ id: 'google:g-alice', accountId: id, provider: 'google', subject: 'g-alice', email: ALICE, createdAt: now });
  for (const a of [id, danaId]) {
    await r.sealed.insert({ id: a, rev: 1, data: 'x', updatedAt: now });
    await r.voiceUsage.insert({ id: a, freeUsedMs: 5, planUsedMs: 0, planWindowStart: null, boughtUsedMs: 0, updatedAt: now });
    await r.voicePurchases.insert({ id: `v-${a}`, accountId: a, seconds: 3600, amount: 1000, currency: 'SAR', paidAt: now });
    await r.photoUsage.insert({ id: a, freeUsed: 5, planUsed: 0, planWindowStart: null, boughtUsed: 0, updatedAt: now });
    await r.photoPurchases.insert({ id: `p-${a}`, accountId: a, photos: 100, amount: 1000, currency: 'SAR', paidAt: now });
    await r.runners.insert({ id: a, holder: null, holderName: null, epoch: 1, expiresAt: null, coveredTo: 0, fromAt: 0, nextDueAt: null, working: false, cloudSince: null, cloudSeenAt: null, updatedAt: now });
  }
  await r.teamInvites.insert({ id: 'i1', teamId: bob.id, email: 'carol@x.test', role: 'member', tokenHash: 'h1', invitedBy: ALICE, since: now, expiresAt: now + 100 * DAY, status: 'open' });
  await r.teamInvites.insert({ id: 'i2', teamId: bob.id, email: ALICE, role: 'member', tokenHash: 'h2', invitedBy: 'bob@x.test', since: now, expiresAt: now + 100 * DAY, status: 'revoked' });
  await h.work();
  return { alice, id, bob, dana, own, danaId, mine, bobs };
}

/** every row of every table */
async function dump(repo: Repo): Promise<Record<string, Record<string, unknown>[]>> {
  const out: Record<string, Record<string, unknown>[]> = {};
  for (const [k, def] of Object.entries(T)) if (typeof def === 'object' && def && 'cols' in def && k in repo) out[k] = (await (repo as unknown as Record<string, { find(): Promise<Record<string, unknown>[]> }>)[k]!.find()).sort((a, b) => String(a.id).localeCompare(String(b.id)));
  return out;
}

/** nothing of Alice is left but what the law wants, and everybody else is as they were */
async function gone(h: Harness, w: Awaited<ReturnType<typeof world>>, before: Awaited<ReturnType<typeof dump>>) {
  const after = await dump(h.ctx.repo);
  const text = JSON.stringify(after).replaceAll(`dana-${ALICE}`, '');
  expect(text).not.toContain(ALICE);
  expect(text).not.toContain('512345678');
  for (const t of ['sessions', 'passwords', 'identities', 'grants', 'voiceUsage', 'voicePurchases', 'photoUsage', 'photoPurchases', 'runners', 'sealed', 'teamMembers', 'computers', 'relayRooms']) {
    expect(JSON.stringify(after[t]), t).not.toContain(w.id);
  }
  expect(after.accounts!.find((a) => a.id === w.id)).toMatchObject({ name: null, phone: null, timeZone: null, locale: null, deletedAt: expect.any(Number) });
  expect(after.payments!.filter((p) => p.accountId === w.id)).toHaveLength(before.payments!.filter((p) => p.accountId === w.id).length);
  expect(after.subscriptions!.filter((s) => s.ownerId === w.id || s.ownerId === w.own.id).map((s) => [s.status, s.recurringToken])).toEqual([['expired', null], ['expired', null]]);
  expect([...h.compute.boxes.keys()].sort()).toEqual(after.computers!.map((c) => c.providerId).sort());
  expect(after.accountDeletions).toEqual([expect.objectContaining({ id: w.id, status: 'done' })]);
  expect(after.accessLog!.find((l) => l.id === 'l1')!.reason).toBe(GONE_MEMBER);
  // the others: every row that isn't hers and wasn't about her is the same, to the letter
  const hers = new Set([w.id, w.own.id, w.mine.id, 'l1', 'i1', 'i2', 'p1', 'p3']);
  const ownComputer = before.computers!.find((c) => c.ownerId === w.own.id)!.id as string;
  hers.add(ownComputer);
  const about = (r: Record<string, unknown>) => hers.has(String(r.id)) || [...hers].some((x) => Object.values(r).includes(x)) || String(r.id).includes(w.id) || r.identifier === ALICE || r.email === ALICE;
  for (const [t, rows] of Object.entries(before)) {
    if (['jobs', 'pulses', 'alerts'].includes(t)) continue;
    const now = new Map(after[t]!.map((r) => [r.id, r]));
    for (const r of rows.filter((x) => !about(x))) expect(now.get(r.id), `${t} ${String(r.id)}`).toEqual(r);
  }
}

const pgUrl = await pgSchemaUrl();
const repos: Repo[] = [];
afterAll(async () => { for (const r of repos) await r.close(); });

for (const [name, repo] of [['memory', async () => memoryRepo()], ...(pgUrl ? [['postgres', async () => { const r = await pgRepo(pgUrl); repos.push(r); return r; }] as const] : [])] as [string, () => Promise<Repo>][]) {
  describe(`deleting an account (${name})`, () => {
    it('waits, then takes everything of the person and nothing of anybody else', async () => {
      const mailer = new OtherMailer();
      const h = await harness({}, await repo(), { keptMailer: mailer });
      const w = await world(h);
      expect((await h.call('GET', '/v1/account/deletion', { token: w.alice })).json).toMatchObject({
        deletion: null, waitDays: DELETE_WAIT_DAYS, ways: ['code'], blockedBy: [], teamsDeleted: [{ id: w.own.id, name: 'Alices' }], teamsUnpaid: [], paidUntil: expect.any(Number),
      });
      const r = await ask(h, w.alice);
      expect(r.status, JSON.stringify(r.json)).toBe(200);
      expect(r.json.deletion.deleteAt - r.json.deletion.askedAt).toBe(DELETE_WAIT_DAYS * DAY);
      expect(mailer.sent.map((m) => [m.to, m.subject.slice(0, 34)])).toEqual([[ALICE, 'Your Labib account will be deleted']]);
      h.advance((DELETE_WAIT_DAYS - 1) * DAY);
      await h.services.deletion.sweep(); await h.work();
      expect((await h.call('GET', '/v1/account', { token: w.alice })).status).toBe(200);
      h.advance(2 * DAY);
      const before = await dump(h.ctx.repo);
      await hour(h);
      await gone(h, w, before);
      expect(mailer.sent.at(-1)!.subject).toBe('Your Labib account is deleted');
      // every way in is shut, and the address is free: a new account, with nothing of the old one
      expect((await h.call('GET', '/v1/account', { token: w.alice })).status).toBe(401);
      expect((await h.call('POST', '/v1/auth/password/sign-in', { body: { email: ALICE, password: PW, device: DEVICE } })).status).toBe(401);
      h.advance(MINUTE);
      const again = await signIn(h, ALICE);
      const acc = (await h.call('GET', '/v1/account', { token: again })).json;
      expect(acc.id).not.toBe(w.id);
      expect([acc.teams, acc.invites, acc.plan]).toEqual([[], [], undefined]);
      // Bob's team works on, and running it again changes nothing
      const settled = await dump(h.ctx.repo);
      expect(await h.services.deletion.run(w.id)).toBeNull();
      expect(await dump(h.ctx.repo)).toEqual(settled);
    });
  });
}

describe('a crash halfway', () => {
  it('at any write: run again, it ends the same', async () => {
    const writes = async (crashAt: number) => {
      const h = await harness();
      const w = await world(h);
      await h.services.deletion.ask(w.id, ALICE);
      h.advance((DELETE_WAIT_DAYS + 1) * DAY);
      const before = await dump(h.ctx.repo);
      let n = 0;
      let live = true;
      const tick = () => { n += 1; if (live && n === crashAt) throw new Error('the process died'); };
      const real: [Record<string, unknown>, string, unknown][] = [];
      for (const target of [...Object.values(h.ctx.repo), h.ctx.repo, h.compute] as Record<string, unknown>[]) {
        for (const m of ['insert', 'update', 'delete', 'deleteWhere', 'changeDeletion']) {
          const f = target?.[m];
          if (typeof f !== 'function') continue;
          real.push([target, m, f]);
          target[m] = (...a: unknown[]) => { tick(); return (f as (...x: unknown[]) => unknown).apply(target, a); };
        }
      }
      const crashed = await h.services.deletion.run(w.id).then(() => false, () => true);
      live = false;
      for (const [t, m, f] of real) t[m] = f;
      if (crashed) await hour(h); else await h.work();
      await gone(h, w, before);
      return { n, crashed };
    };
    const all = await writes(-1);
    expect(all.crashed).toBe(false);
    expect(all.n).toBeGreaterThan(40);
    let died = 0;
    for (let i = 1; i <= all.n; i++) if ((await writes(i)).crashed) died += 1;
    // (a write whose failure is caught on purpose, like a late alert's, isn't a crash)
    expect(died).toBeGreaterThan(all.n - 5);
  }, 60_000);

  it('a server that is down: the person’s details go at once, the computer when it answers, and the owner hears after two days', async () => {
    const h = await harness();
    const w = await world(h);
    await ask(h, w.alice);
    h.advance((DELETE_WAIT_DAYS + 1) * DAY);
    const before = await dump(h.ctx.repo);
    const del = h.compute.delete.bind(h.compute);
    h.compute.delete = async () => { throw new Error('host down'); };
    for (let i = 0; i < 3; i++) { await hour(h); h.advance(DAY); }
    expect((await h.ctx.repo.accounts.get(w.id))!.email).not.toBe(ALICE);
    expect((await h.ctx.repo.accountDeletions.get(w.id))!.status).toBe('running');
    await h.services.deletion.sweep(); await h.ctx.alerts.settled();
    expect(h.logs.some((l) => l.startsWith('ALERT [deletion:late]'))).toBe(true);
    await expect(h.services.deletion.undo(w.id)).rejects.toThrow(/can’t be called off/);
    h.compute.delete = del;
    await hour(h);
    await gone(h, w, before);
  });

  it('a computer another job is working on is let finish first', async () => {
    const h = await harness();
    const w = await world(h);
    await ask(h, w.alice);
    h.advance((DELETE_WAIT_DAYS + 1) * DAY);
    await h.ctx.repo.jobs.insert({ id: 'busy', key: null, kind: 'computer.backup', payload: { computerId: w.mine.id }, runAt: h.now(), attempts: 1, status: 'running', lastError: null, createdAt: h.now(), lockedUntil: h.now() + 10 * MINUTE });
    expect(await h.services.deletion.run(w.id)).toBeGreaterThan(h.now() + MINUTE);
    expect(await h.ctx.repo.computers.get(w.mine.id)).toBeDefined();
    await h.ctx.repo.jobs.delete('busy');
    expect(await h.services.deletion.run(w.id)).toBeNull();
    expect(await h.ctx.repo.computers.get(w.mine.id)).toBeUndefined();
  });
});

describe('no charge once it was asked for', () => {
  const renew = async (h: Harness) => { await h.ctx.repo.jobs.deleteWhere({}); await h.services.billing.runRenewals(); await h.work(); };

  it('the plan doesn’t renew, before or after; called off, it does', async () => {
    const h = await harness();
    const { token: t } = await subscribed(h, ALICE);
    await setPassword(h, ALICE);
    h.advance(20 * DAY);
    await ask(h, t);
    const id = await idOf(h, ALICE);
    expect((await h.ctx.repo.subscriptions.one({ ownerId: id }))!.cancelAtPeriodEnd).toBe(true);
    await h.call('POST', '/v1/account/deletion/undo', { token: t });
    expect((await h.ctx.repo.subscriptions.one({ ownerId: id }))!.cancelAtPeriodEnd).toBe(false);
    expect(await h.ctx.repo.accountDeletions.get(id)).toBeUndefined();
    await ask(h, t);
    h.advance(11 * DAY);
    await renew(h);
    expect(h.payments.charges).toHaveLength(0);
    h.advance(4 * DAY); await hour(h);
    for (let i = 0; i < 6; i++) { h.advance(20 * DAY); await renew(h); }
    expect(h.payments.charges).toHaveLength(0);
  });

  it('a payment that failed before isn’t tried again', async () => {
    const h = await harness();
    await subscribed(h, ALICE); await setPassword(h, ALICE);
    h.advance(31 * DAY);
    h.payments.declineCharges = true;
    await renew(h);
    expect(h.payments.charges).toHaveLength(1);
    h.payments.declineCharges = false;
    expect((await ask(h, await signIn(h, ALICE))).status).toBe(200);
    h.advance(DAY); await renew(h);
    h.advance(DAY); await renew(h);
    expect(h.payments.charges).toHaveLength(1);
  });

  it('a team she paid for and stays with others isn’t charged to her card; another admin’s card is', async () => {
    const h = await harness();
    const a = await team(h, ALICE, 'Shared');
    await join(h, a.token, a.id, 'bob@x.test', 'admin');
    await setPassword(h, ALICE);
    const info = await ask(h, a.token);
    expect(info.json.teamsUnpaid).toEqual([{ id: a.id, name: 'Shared' }]);
    h.advance(31 * DAY); await renew(h);
    expect(h.payments.charges).toHaveLength(0);
    // Bob may not spend her card either
    const bob = await signIn(h, 'bob@x.test');
    await h.ctx.repo.subscriptions.update((await h.ctx.repo.subscriptions.one({ ownerId: a.id }))!.id, { status: 'active', periodStart: h.now(), periodEnd: h.now() + 30 * DAY, pastDueEndsAt: null });
    expect((await h.call('POST', '/v1/billing/change', { token: bob, body: { team: a.id, plan: 'team', interval: 'monthly', seats: 5 } })).status).not.toBe(200);
    expect(h.payments.charges).toHaveLength(0);
    await hour(h);
    const sub = (await h.ctx.repo.subscriptions.one({ ownerId: a.id }))!;
    expect([sub.recurringToken, sub.status]).toEqual([null, 'active']);
    expect((await h.call('GET', '/v1/account', { token: bob })).json.teams).toHaveLength(1);
    // Bob pays with his own card: it renews as ever
    await h.ctx.repo.payments.insert({ id: 'ord_bob', subscriptionId: sub.id, ownerKind: 'team', ownerId: a.id, accountId: await idOf(h, 'bob@x.test'), purpose: 'checkout', amount: 1, currency: 'SAR', status: 'approved', providerTxnId: 'x', meta: {}, createdAt: h.now(), updatedAt: h.now() });
    await h.ctx.repo.subscriptions.update(sub.id, { recurringToken: 'tok_bob' });
    h.advance(31 * DAY); await renew(h);
    expect(h.payments.charges.map((c) => c.recurringToken)).toEqual(['tok_bob']);
  });

  it('nothing new is bought, and a payment page paid too late is given back, while it waits and after', async () => {
    const h = await harness();
    const t = await signIn(h, ALICE); await setPassword(h, ALICE);
    const token = t;
    const page = async () => (await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } })).json.sessionId as string;
    const [first, second] = [await page(), await page()];
    expect((await ask(h, token)).status).toBe(200);
    expect((await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } })).json.error.code).toBe('conflict');
    expect((await h.call('POST', '/v1/voice/checkout', { token })).status).not.toBe(200);
    expect((await h.pay(first)).status).toBe(200);
    h.advance((DELETE_WAIT_DAYS + 1) * DAY); await hour(h);
    expect((await h.pay(second)).status).toBe(200);
    await h.work();
    expect(h.payments.refunds).toHaveLength(2);
    expect(await h.ctx.repo.computers.count({})).toBe(0);
    expect(await h.ctx.repo.subscriptions.count({})).toBe(0);
    expect((await h.ctx.repo.payments.get(second))!.meta.refund).toBeDefined();
    // a refund the payment service refuses is told in the next round, with what to do
    h.payments.refundFails = 'refused';
    const row = (await h.ctx.repo.payments.get(first))!;
    await h.ctx.repo.payments.insert({ ...row, id: 'ord_3', status: 'pending', providerTxnId: null, meta: { plan: 'starter', interval: 'monthly' } });
    const w = h.payments.webhookForOrder({ orderId: 'ord_3', amountHalalas: row.amount, saveCard: true });
    await h.app.request('/v1/webhooks/edfapay', { method: 'POST', headers: w.headers, body: w.body });
    await h.services.billing.runRenewals(); await h.ctx.alerts.settled();
    expect(h.logs.some((l) => l.startsWith('ALERT [billing.refund]') && l.includes('refund ord_3'))).toBe(true);
  });
});

describe('teams', () => {
  it('the only admin of a team with others is refused until there is another; a member just leaves', async () => {
    const h = await harness();
    const a = await team(h, ALICE, 'Shared');
    await join(h, a.token, a.id, 'bob@x.test');
    await setPassword(h, ALICE);
    const no = await ask(h, a.token);
    expect([no.status, no.json.error.code]).toEqual([409, 'last_admin']);
    expect((await h.call('GET', '/v1/account/deletion', { token: a.token })).json.blockedBy).toEqual([{ id: a.id, name: 'Shared' }]);
    expect(await h.ctx.repo.accountDeletions.count({})).toBe(0);
    await h.call('POST', `/v1/teams/${a.id}/members/${await idOf(h, 'bob@x.test')}/role`, { token: a.token, body: { role: 'admin' } });
    await h.services.teams.setMemberRole((await h.ctx.repo.accounts.one({ email: ALICE }))!, a.id, await idOf(h, 'bob@x.test'), 'admin');
    expect((await ask(h, a.token)).status).toBe(200);
  });

  it('left as the only admin while it waited, the longest-standing member takes over', async () => {
    const h = await harness();
    const a = await team(h, ALICE, 'Shared', 4);
    await join(h, a.token, a.id, 'bob@x.test', 'admin');
    await join(h, a.token, a.id, 'carol@x.test');
    await setPassword(h, ALICE);
    await ask(h, a.token);
    await h.services.teams.leave((await h.ctx.repo.accounts.one({ email: 'bob@x.test' }))!, a.id);
    h.advance((DELETE_WAIT_DAYS + 1) * DAY); await hour(h);
    expect((await h.ctx.repo.teamMembers.find({ teamId: a.id })).map((m) => [m.accountId, m.role])).toEqual([[await idOf(h, 'carol@x.test'), 'admin']]);
    expect((await h.ctx.repo.teams.get(a.id))!.deletedAt).toBeNull();
    expect(h.logs.some((l) => l.startsWith('ALERT [deletion:team]'))).toBe(true);
  });

  it('a team she deleted already goes with her, though others were on it', async () => {
    const h = await harness();
    const a = await team(h, ALICE, 'Old');
    await join(h, a.token, a.id, 'bob@x.test');
    await setPassword(h, ALICE);
    await h.call('POST', `/v1/teams/${a.id}/archive`, { token: a.token });
    expect((await h.call('GET', '/v1/account/deletion', { token: a.token })).json.teamsDeleted).toEqual([{ id: a.id, name: 'Old' }]);
    expect((await ask(h, a.token)).status).toBe(200);
    h.advance((DELETE_WAIT_DAYS + 1) * DAY); await hour(h);
    expect(h.compute.boxes.size).toBe(0);
    expect(await h.ctx.repo.teamMembers.count({})).toBe(0);
    expect((await h.ctx.repo.teams.get(a.id))!.deletedAt).not.toBeNull();
    expect((await h.ctx.repo.accounts.one({ email: 'bob@x.test' }))!.deletedAt).toBeNull();
  });
});

describe('who may ask', () => {
  it('a session alone isn’t enough, nor the password of an account that still has one, a wrong code or email', async () => {
    const h = await harness();
    const t = await signIn(h, ALICE);
    await setPassword(h, ALICE);
    const token = t;
    expect((await h.call('POST', '/v1/account/deletion', { body: { confirm: ALICE, code: '000000' } })).status).toBe(401);
    expect((await h.call('POST', '/v1/account/deletion', { token, body: { confirm: ALICE } })).status).toBe(400);
    expect((await ask(h, token, { password: PW })).status).toBe(400);
    expect((await ask(h, token, { confirm: 'bob@x.test', code: '000000' })).status).toBe(400);
    expect((await ask(h, token, { code: '000000' })).status).toBe(400);
    expect(await h.ctx.repo.accountDeletions.count({})).toBe(0);
    h.advance(MINUTE);
    await h.call('POST', '/v1/auth/otp/request', { body: { identifier: ALICE } });
    expect((await ask(h, token, { code: h.mail.lastCode(ALICE)! })).status).toBe(200);
    for (let i = 0; i < 12; i++) await ask(h, token, { code: '000000' });
    expect((await ask(h, token, { code: '000000' })).status).toBe(429);
  });

  /** a browser with its cookies */
  const browser = (h: Harness) => {
    const jar = new Map<string, string>();
    const go = async (method: string, path: string, form?: Record<string, string>) => {
      const res = await h.app.request(path, {
        method, headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), 'accept-language': 'en', ...(form ? { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://api.test', 'sec-fetch-site': 'same-origin' } : {}) },
        ...(form ? { body: new URLSearchParams(form).toString() } : {}),
      });
      for (const c of res.headers.getSetCookie()) { const m = /^([^=]+)=([^;]*)/.exec(c)!; if (/max-age=0/i.test(c)) jar.delete(m[1]!); else jar.set(m[1]!, m[2]!); }
      return { status: res.status, to: res.headers.get('location'), html: await res.text() };
    };
    return { go, jar };
  };

  it('on the account page: linked, asked for with a code (Arabic digits too), and called off', async () => {
    const h = await harness();
    await subscribed(h, ALICE); await setPassword(h, ALICE);
    const b = browser(h);
    expect((await b.go('GET', '/account/delete')).to).toMatch(/^\/sign-in\?next=%2Faccount%2Fdelete/);
    b.jar.set('__Host-labib_web', (await h.services.auth.createSession((await h.ctx.repo.accounts.one({ email: ALICE }))!, { name: 'Web', platform: 'web' })).token);
    expect((await b.go('GET', '/account')).html).toContain('href="/account/delete"');
    const first = (await b.go('GET', '/account/delete')).html;
    expect(first).toContain('action="/account/delete/code"');
    expect(first).not.toMatch(/type="password"|name="confirm"/);
    h.advance(31_000);
    expect((await b.go('POST', '/account/delete/code', {})).html).toMatch(/name="code"[\s\S]*name="confirm"/);
    const code = h.mail.lastCode(ALICE)!;
    // the button again at once: the code that went still works, and the page says so
    expect((await b.go('POST', '/account/delete/code', {})).html).toContain('it still works');
    expect((await b.go('POST', '/account/delete', { password: PW, confirm: ALICE })).status).toBe(400);
    expect((await b.go('POST', '/account/delete', { code: code === '000000' ? '111111' : '000000', confirm: ALICE })).status).toBe(400);
    expect((await b.go('POST', '/account/delete', { code, confirm: 'x' })).status).toBe(400);
    const arabic = code.replace(/\d/g, (d) => String.fromCharCode(0x660 + Number(d)));
    expect((await b.go('POST', '/account/delete', { code: arabic, confirm: ALICE })).to).toBe('/account/delete');
    expect((await b.go('GET', '/account/delete')).html).toMatch(/will be deleted on .*Keep my account/s);
    expect((await b.go('GET', '/account/delete?lang=ar')).html).toContain('إلغاء الحذف');
    expect((await b.go('POST', '/account/delete/undo', {})).to).toBe('/account');
    expect(await h.ctx.repo.accountDeletions.count({})).toBe(0);
    // a form from elsewhere does nothing
    const foreign = await h.app.request('/account/delete', { method: 'POST', headers: { cookie: `__Host-labib_web=${b.jar.get('__Host-labib_web')}`, origin: 'https://evil.test', 'content-type': 'application/x-www-form-urlencoded' }, body: `code=123456&confirm=${ALICE}` });
    expect(foreign.status).toBe(403);
  });

  /** an account made with a password and an address nobody proved */
  const unproved = async (o: { google?: FakeGoogle } = {}) => {
    const h = await harness({}, undefined, o.google ? { google: o.google } : {});
    const a = await h.services.auth.signUpPassword(ALICE, PW);
    expect(a.emailVerified).toBe(false);
    return { h, a, token: (await h.services.auth.createSession(a, { name: 'Mac', platform: 'macos' })).token };
  };

  it('an address never proved is confirmed first; and what waits for that address stays for its owner', async () => {
    const { h, a, token } = await unproved();
    const bob = await team(h, 'bob@x.test', 'Bobs');
    await h.call('POST', `/v1/teams/${bob.id}/invites`, { token: bob.token, body: { email: ALICE, role: 'member' } });
    expect((await h.call('GET', '/v1/account/deletion', { token })).json.ways).toEqual([]);
    expect((await ask(h, token)).json.error.code).toBe('email_unverified');
    expect((await ask(h, token, { password: PW })).status).toBe(400);
    const b = browser(h);
    b.jar.set('__Host-labib_web', token);
    const page = (await b.go('GET', '/account/delete')).html;
    expect(page).toContain('href="/account#verify"');
    expect(page).not.toMatch(/<form/);
    // (asked for all the same, by an older app, say)
    await h.services.deletion.ask(a.id, ALICE);
    // (an invite lives two weeks: it is renewed on the way)
    h.advance((DELETE_WAIT_DAYS - 1) * DAY);
    const inv = (await h.ctx.repo.teamInvites.find({ email: ALICE }))[0]!;
    await h.call('POST', `/v1/teams/${bob.id}/invites/${inv.id}/resend`, { token: await signIn(h, 'bob@x.test') });
    h.advance(DAY + 1);
    await hour(h);
    expect((await h.ctx.repo.accounts.get(a.id))!.email).not.toBe(ALICE);
    expect(await h.ctx.repo.teamInvites.count({ email: ALICE, status: 'open' })).toBe(1);
  });

  it('nothing of what a sign-up and its email leave behind stays: codes, invites it sent, sessions', async () => {
    const mailer = new OtherMailer();
    const h = await harness({}, undefined, { keptMailer: mailer });
    const r = h.ctx.repo;
    // the sign-up sends a code by itself; it confirms the email; then a team, an invite whose email failed, one more code
    const up = await h.call('POST', '/v1/auth/password/sign-up', { body: { email: ALICE, password: PW, name: 'Alice', device: DEVICE } });
    const token = up.json.token as string;
    expect(await r.otps.count({ identifier: ALICE })).toBe(1);
    expect((await h.call('POST', '/v1/account/verify-email', { token, body: { code: h.mail.lastCode(ALICE), password: PW } })).json.emailVerified).toBe(true);
    const id = up.json.session.account.id as string;
    const co = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'team', interval: 'monthly', members: 3, teamName: 'Alices' } });
    await h.pay(co.json.sessionId); await h.work();
    const bob = await team(h, 'bob@x.test', 'Bobs');
    const aliceInBobs = await join(h, bob.token, bob.id, ALICE, 'admin');
    h.mail.sendInvite = async () => { throw new Error('422'); };
    await h.call('POST', `/v1/teams/${bob.id}/invites`, { token: aliceInBobs, body: { email: 'eve@x.test', role: 'member' } });
    expect((await r.teamInvites.one({ email: 'eve@x.test' }))!).toMatchObject({ invitedBy: ALICE, mail: 'failed' });
    expect((await ask(h, aliceInBobs)).status).toBe(200);
    h.advance(DELETE_WAIT_DAYS * DAY - MINUTE);
    await h.call('POST', '/v1/auth/otp/request', { body: { identifier: ALICE } });
    h.advance(2 * MINUTE);
    await hour(h);
    expect((await r.accountDeletions.get(id))!.status).toBe('done');
    // every table, whole: no email, no name
    for (const t of T.ALL_TABLES) {
      const key = (Object.keys(r) as (keyof Repo)[]).find((k) => (T as unknown as Record<string, unknown>)[k as string] === t);
      expect(key, t.name).toBeTruthy();
      const rows = JSON.stringify(await (r[key!] as { find(): Promise<unknown[]> }).find());
      expect(rows, t.name).not.toContain(ALICE);
      expect(rows, t.name).not.toContain('"Alice"');
    }
    // the invite she sent stands, without her
    expect((await r.teamInvites.one({ email: 'eve@x.test' }))!.invitedBy).toBe('');
    // and the address starts over: a new account, with a code of its own
    const again = await h.call('POST', '/v1/auth/password/sign-up', { body: { email: ALICE, password: PW, device: DEVICE } });
    expect(again.json.session.account.id).not.toBe(id);
    expect(again.json.session.account.emailVerified).toBe(false);
    expect(await r.otps.count({ identifier: ALICE })).toBe(1);
  });

  it('a sign-up never confirmed leaves no code either; an operator’s address somebody else typed doesn’t protect the account', async () => {
    const h = await harness({ PANEL_OPERATORS: ALICE });
    const a = await h.services.auth.signUpPassword(ALICE, PW);
    const token = (await h.services.auth.createSession(a, { name: 'Mac', platform: 'macos' })).token;
    await h.services.deletion.ask(a.id, ALICE);
    h.advance(DELETE_WAIT_DAYS * DAY);
    await h.call('POST', '/v1/account/verify-email/request', { token });
    expect(await h.ctx.repo.otps.count({ identifier: ALICE })).toBeGreaterThan(0);
    h.advance(1);
    await hour(h);
    expect((await h.ctx.repo.accountDeletions.get(a.id))!.status).toBe('done');
    expect(await h.ctx.repo.otps.count({ identifier: ALICE })).toBe(0);
  });

  it('asking and calling off in turn sends four emails a day, no more; the last one always goes', async () => {
    const mailer = new OtherMailer();
    const h = await harness({}, undefined, { keptMailer: mailer });
    await signIn(h, ALICE);
    const id = await idOf(h, ALICE);
    for (let i = 0; i < 5; i++) { await h.services.deletion.ask(id, ALICE); await h.services.deletion.undo(id); }
    expect(mailer.sent).toHaveLength(4);
    await h.services.deletion.ask(id, ALICE);
    h.advance(DELETE_WAIT_DAYS * DAY + 1);
    await hour(h);
    expect(mailer.sent).toHaveLength(5);
  });

  it('asked for by someone who only claimed the address: void once its owner has the account; confirming one’s own doesn’t void it', async () => {
    const google = new FakeGoogle();
    const { h, a } = await unproved({ google });
    await h.services.deletion.ask(a.id, ALICE);
    // the owner arrives, just before the day, and the worker's hour finds it first in either order
    h.advance(DELETE_WAIT_DAYS * DAY - MINUTE);
    const owner = await h.services.auth.googleSignIn({ sub: 'g-alice', email: ALICE, emailVerified: true, name: 'Alice' });
    expect(owner.id).toBe(a.id);
    h.advance(2 * MINUTE);
    expect(await h.services.deletion.run(a.id)).toBeNull();
    expect((await h.ctx.repo.accounts.get(a.id))!.deletedAt).toBeNull();
    expect(await h.ctx.repo.accountDeletions.count({})).toBe(0);

    const two = await unproved();
    await two.h.services.deletion.ask(two.a.id, ALICE);
    // the code the sign-up sent has run out: another confirms it, with the password, which stays
    two.h.advance(HOUR);
    await two.h.call('POST', '/v1/account/verify-email/request', { token: two.token });
    expect((await two.h.call('POST', '/v1/account/verify-email', { token: two.token, body: { code: two.h.mail.lastCode(ALICE), password: PW } })).json.emailVerified).toBe(true);
    two.h.advance(DELETE_WAIT_DAYS * DAY + MINUTE);
    await hour(two.h);
    expect((await two.h.ctx.repo.accountDeletions.get(two.a.id))!.status).toBe('done');

    // the owner may also come by a code at sign-in, or by one that sets a password (the admin console's reset)
    for (const by of ['code', 'reset'] as const) {
      const x = await unproved();
      await x.h.services.deletion.ask(x.a.id, ALICE);
      x.h.advance(HOUR);
      if (by === 'code') await x.h.signIn(ALICE);
      else {
        await x.h.call('POST', '/v1/auth/otp/request', { body: { identifier: ALICE } });
        expect((await x.h.call('POST', '/v1/auth/otp/reset-password', { body: { email: ALICE, code: x.h.mail.lastCode(ALICE), newPassword: 'another long password 7' } })).status).toBe(200);
      }
      await x.h.services.deletion.sweep();
      expect(await x.h.ctx.repo.accountDeletions.count({}), by).toBe(0);
    }
  });

  it('someone who only has Google proves it there; another Google account doesn’t', async () => {
    const google = new FakeGoogle();
    const h = await harness({ OTP_SENDER: 'none' }, undefined, { google });
    google.next = { sub: 'g-alice', email: ALICE, emailVerified: true, name: 'Alice' };
    const a = await h.services.auth.googleSignIn(google.next);
    const b = browser(h);
    b.jar.set('__Host-labib_web', (await h.services.auth.createSession(a, { name: 'Web', platform: 'web' })).token);
    const page = await b.go('GET', '/account/delete');
    expect(page.html).toContain('/account/delete/google');
    expect(page.html).not.toContain('name="confirm"');
    const round = async () => { const s = await b.go('GET', '/account/delete/google'); return b.go('GET', `/auth/google/callback?code=good-code&state=${encodeURIComponent(new URL(s.to!).searchParams.get('state')!)}`); };
    google.next = { sub: 'g-bob', email: 'bob@x.test', emailVerified: true, name: 'Bob' };
    expect((await round()).status).toBe(400);
    expect(await h.ctx.repo.accounts.count({})).toBe(1); // and nobody was signed up by it
    expect((await b.go('POST', '/account/delete', { confirm: ALICE })).status).toBe(400);
    google.next = { sub: 'g-alice', email: ALICE, emailVerified: true, name: 'Alice' };
    expect((await round()).status).toBe(200);
    expect((await b.go('GET', '/account/delete')).html).toContain('name="confirm"');
    expect((await b.go('POST', '/account/delete', { confirm: ALICE })).status).toBe(303);
    expect((await h.ctx.repo.accountDeletions.get(a.id))!.status).toBe('waiting');
  });

  it('an operator does it for someone who wrote, with their email typed and a reason, and it is in the audit', async () => {
    const h = await harness({ PANEL_OPERATORS: 'op@x.test,view@x.test=viewer' });
    await subscribed(h, ALICE);
    const id = await idOf(h, ALICE);
    const admin = async (email: string) => {
      await signIn(h, email); await setPassword(h, email);
      const secret = /secret: ([A-Z2-7]+)/.exec(await panelEnrolCommand(h.services, [email]))![1]!;
      const r = await h.call('POST', '/v1/admin/login', { body: { email, password: PW, code: totpAt(secret, Math.floor(h.now() / TOTP_STEP_MS)) } });
      // each code works once, so the clock goes on by one before the next
      return (path: string, body: object) => { h.advance(30_000); return h.call('POST', path, { token: r.json.token, headers: { 'x-panel-token': r.json.panelToken }, body: { code: totpAt(secret, Math.floor(h.now() / TOTP_STEP_MS)), ...body } }); };
    };
    const op = await admin('op@x.test');
    const viewer = await admin('view@x.test');
    const path = `/v1/admin/customers/${id}/delete`;
    expect((await viewer(path, { reason: 'asked by email', confirm: ALICE })).status).toBe(403);
    expect((await op(path, { reason: 'asked by email', confirm: 'nope@x.test' })).status).toBe(400);
    expect((await op(path, { confirm: ALICE })).status).toBe(400);
    expect((await op(`/v1/admin/customers/${await idOf(h, 'op@x.test')}/delete`, { reason: 'my own', confirm: 'op@x.test' })).status).toBe(409);
    expect(await h.ctx.repo.accountDeletions.count({})).toBe(0);
    const ok = await op(path, { reason: 'asked by email', confirm: ALICE });
    expect(ok.json.deletion).toMatchObject({ by: 'operator', started: false });
    expect((await op(`${path}/undo`, { reason: 'changed their mind' })).status).toBe(200);
    expect((await op(path, { reason: 'asked again', confirm: ALICE })).status).toBe(200);
    h.advance((DELETE_WAIT_DAYS + 1) * DAY); await hour(h);
    const audit = await h.ctx.repo.panelAudit.find({ targetId: id }, { orderBy: ['at', 'asc'] });
    expect(audit.map((a) => a.action)).toEqual(['customer.delete', 'customer.delete_undo', 'customer.delete']);
    expect(JSON.stringify(audit)).not.toContain(ALICE);
    expect((await h.ctx.repo.accounts.get(id))!.deletedAt).not.toBeNull();
  });

  it('calling it off and starting it at the same moment: one wins', async () => {
    const h = await harness();
    await subscribed(h, ALICE);
    const id = await idOf(h, ALICE);
    await h.services.deletion.ask(id, ALICE);
    h.advance((DELETE_WAIT_DAYS + 1) * DAY);
    const [undone] = await Promise.all([h.services.deletion.undo(id).then(() => true, () => false), h.services.deletion.run(id)]);
    expect(!!(await h.ctx.repo.accounts.get(id))!.deletedAt).toBe(!undone);
  });
});

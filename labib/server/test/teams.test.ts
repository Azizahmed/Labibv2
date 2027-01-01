import { describe, expect, it } from 'vitest';
import { CloudAccountSchema, CloudComputerSchema, CloudOverviewSchema, CloudPairResponseSchema, CloudPlanChangeResponseSchema, CloudTeamSchema } from '@appubot/protocol';
import { backendTokenFor } from '../src/context';
import { harness, type Harness } from './helpers';

const MAC = { name: 'Mac', platform: 'macos' };

/** Alice buys "team" for `seats` people (and names it Acme); returns her token and the team's id */
async function acme(h: Harness, seats = 3, plan = 'team') {
  const alice = await h.signIn('alice@acme.test');
  const co = await h.call('POST', '/v1/billing/checkout', { token: alice, body: { plan, interval: 'monthly', members: seats, teamName: 'Acme' } });
  expect(co.status).toBe(200);
  await h.pay(co.json.sessionId);
  await h.work();
  const acc = CloudAccountSchema.parse((await h.call('GET', '/v1/account', { token: alice })).json);
  return { alice, id: acc.teams![0]!.id };
}
const team = async (h: Harness, token: string, id: string) => CloudTeamSchema.parse((await h.call('GET', `/v1/teams/${id}`, { token })).json);

/** invite `email` and accept as them with the link's token; returns their token */
async function join(h: Harness, alice: string, id: string, email: string, role?: 'admin' | 'member') {
  const inv = await h.call('POST', `/v1/teams/${id}/invites`, { token: alice, body: { email, ...(role ? { role } : {}) } });
  expect(inv.status).toBe(200);
  const link = new URL(h.mail.invites.at(-1)!.link);
  const token = await h.signIn(email);
  const ok = await h.call('POST', '/v1/invites/accept', { token, body: { token: link.searchParams.get('token') } });
  expect(ok.status).toBe(200);
  return token;
}

describe('buying a Work plan', () => {
  it('makes a team with the buyer as its admin, its seats and its shared computer', async () => {
    const h = await harness();
    const { alice, id } = await acme(h, 3);
    const acc = CloudAccountSchema.parse((await h.call('GET', '/v1/account', { token: alice })).json);
    // the buyer has no personal plan, and Acme is listed
    expect(acc.plan).toBeUndefined();
    expect(acc.trialDays).toBe(0);
    expect(acc.teams).toEqual([expect.objectContaining({ id, name: 'Acme', role: 'admin', plan: 'team', interval: 'monthly', seats: 3, members: 1, status: 'active' })]);
    const t = await team(h, alice, id);
    expect(t).toMatchObject({ canManage: true, used: 1, minMembers: 2, maxMembers: 5, subscription: { plan: 'team', seats: 3 }, accountUrl: `https://api.test/account/teams/${id}` });
    expect(t.people).toEqual([expect.objectContaining({ email: 'alice@acme.test', role: 'admin', status: 'active', you: true })]);
    const c = CloudComputerSchema.parse((await h.call('GET', `/v1/teams/${id}/computer`, { token: alice })).json);
    expect(c).toMatchObject({ state: 'running', team: { id, name: 'Acme' }, plan: { id: 'team', seats: 3, kind: 'work', price: { amount: 19_900 + 2 * 7_500 } }, computer: { hostName: 'Acme' } });
    // her own computer: none
    expect(CloudComputerSchema.parse((await h.call('GET', '/v1/computer', { token: alice })).json).state).toBe('none');
    // one request for all of it
    const o = CloudOverviewSchema.parse((await h.call('GET', '/v1/overview', { token: alice })).json);
    expect(o.teams).toHaveLength(1);
    expect(o.teams[0]).toMatchObject({ team: { id, canManage: true }, computer: { state: 'running', team: { id } } });
    expect(o.computer.state).toBe('none');
  });
});

describe('company plans not sold yet (COMPANY_PLANS=soon)', () => {
  const plan = { plan: 'team', interval: 'monthly', members: 3, teamName: 'Acme' };
  it('are in the catalog marked soon, and nobody can start one', async () => {
    const h = await harness({ COMPANY_PLANS: 'soon' });
    const cat = (await h.call('GET', '/v1/billing/catalog?v=2')).json;
    expect(cat.work).toMatchObject({ soon: true });
    expect(cat.work.plans).toHaveLength(3);
    const alice = await h.signIn('alice@acme.test');
    const no = await h.call('POST', '/v1/billing/checkout', { token: alice, body: plan });
    expect([no.status, no.json.error.code]).toEqual([409, 'conflict']);
    expect((await h.call('POST', '/v1/billing/checkout', { token: alice, body: { plan: 'starter', interval: 'monthly' } })).status).toBe(200);
  });

  it('are sold once open, with no mark, and a team there already is untouched either way', async () => {
    const h = await harness();
    expect((await h.call('GET', '/v1/billing/catalog?v=2')).json.work.soon).toBeUndefined();
    const { alice, id } = await acme(h, 3);
    (h.ctx.config as { COMPANY_PLANS: string }).COMPANY_PLANS = 'soon';
    const more = await h.call('POST', '/v1/billing/preview-change', { token: alice, body: { plan: 'team', interval: 'monthly', team: id, seats: 4 } });
    expect(more.json?.error?.message ?? '').not.toMatch(/open yet/);
    expect((await team(h, alice, id)).seats).toBe(3);
  });
});

describe('a payment whose activation fails halfway', () => {
  it('is redone by the gateway’s retry: one team, one plan, one computer, and the order is paid once', async () => {
    const h = await harness();
    const alice = await h.signIn('alice@acme.test');
    const co = await h.call('POST', '/v1/billing/checkout', { token: alice, body: { plan: 'team', interval: 'monthly', members: 3, teamName: 'Acme' } });
    const real = h.ctx.repo.computers.insert.bind(h.ctx.repo.computers);
    let failed = false;
    h.ctx.repo.computers.insert = async (row) => { if (!failed) { failed = true; throw new Error('database blip'); } return real(row); };
    const w = h.payments.webhookFor(co.json.sessionId, { transactionId: 'tx-retry' });
    const send = async () => h.app.request('/v1/webhooks/edfapay', { method: 'POST', headers: w.headers, body: w.body });
    expect((await send()).status).toBe(500);
    expect((await h.ctx.repo.payments.get(co.json.sessionId))!.status).toBe('pending');
    expect((await (await send()).json())).toEqual({ status: 'ok' });
    expect((await (await send()).json())).toEqual({ status: 'duplicate' });
    await h.work();
    expect(await h.ctx.repo.teams.count()).toBe(1);
    expect(await h.ctx.repo.teamMembers.count()).toBe(1);
    expect(await h.ctx.repo.subscriptions.count()).toBe(1);
    expect(await h.ctx.repo.computers.count()).toBe(1);
    expect((await h.ctx.repo.payments.get(co.json.sessionId))!.status).toBe('approved');
    expect(CloudAccountSchema.parse((await h.call('GET', '/v1/account', { token: alice })).json).teams).toHaveLength(1);
  });
});

describe('invites and members', () => {
  it('keeps the rules: a free seat to invite, one open invite per address, and the link works for the invited email only', async () => {
    const h = await harness();
    const { alice, id } = await acme(h, 2);
    expect((await h.call('POST', `/v1/teams/${id}/invites`, { token: alice, body: { email: 'not-an-email' } })).json.error.code).toBe('invalid_request');
    const inv = await h.call('POST', `/v1/teams/${id}/invites`, { token: alice, body: { email: 'Bob@acme.test' } });
    expect(CloudTeamSchema.parse(inv.json).people.find((p) => p.status === 'invited')).toMatchObject({ email: 'bob@acme.test', role: 'member', invitedBy: 'alice@acme.test' });
    expect(h.mail.invites.at(-1)).toMatchObject({ to: 'bob@acme.test', teamName: 'Acme', link: expect.stringMatching(/^https:\/\/api\.test\/invite\?token=invtok_/) });
    expect((await h.call('POST', `/v1/teams/${id}/invites`, { token: alice, body: { email: 'bob@acme.test' } })).json.error.code).toBe('conflict');
    expect((await h.call('POST', `/v1/teams/${id}/invites`, { token: alice, body: { email: 'carol@acme.test' } })).json.error.code).toBe('seat_limit');
    // someone else's email can't take it
    const link = new URL(h.mail.invites.at(-1)!.link).searchParams.get('token')!;
    // the page behind the link says who, to what and for which email, and goes on in the browser or the app
    const page = await h.call('GET', `/invite?token=${link}&lang=en`);
    for (const said of ['alice@acme.test', 'Acme', 'bob@acme.test', 'a member', 'href="/app/"', `labib://cloud/invite?token=${link}`]) expect(page.json).toContain(said);
    const mallory = await h.signIn('mallory@evil.test');
    expect((await h.call('POST', '/v1/invites/accept', { token: mallory, body: { token: link } })).json.error.code).toBe('invite_invalid');
    // Bob sees it on his account, and accepts it by id
    const bob = await h.signIn('bob@acme.test');
    const acc = CloudAccountSchema.parse((await h.call('GET', '/v1/account', { token: bob })).json);
    expect(acc.invites).toEqual([expect.objectContaining({ teamName: 'Acme', teamId: id, role: 'member', invitedBy: 'alice@acme.test' })]);
    const t = CloudTeamSchema.parse((await h.call('POST', '/v1/invites/accept', { token: bob, body: { inviteId: acc.invites![0]!.id } })).json);
    expect(t).toMatchObject({ role: 'member', canManage: false, used: 2 });
    expect(CloudAccountSchema.parse((await h.call('GET', '/v1/account', { token: bob })).json).invites).toEqual([]);
    expect((await h.call('POST', '/v1/invites/accept', { token: bob, body: { inviteId: acc.invites![0]!.id } })).json.error.code).toBe('invite_invalid');
  });

  it('lapses an invite after 14 days, resends it fresh, revokes it and lets an invitee decline', async () => {
    const h = await harness();
    const { alice, id } = await acme(h, 4);
    const t0 = await h.call('POST', `/v1/teams/${id}/invites`, { token: alice, body: { email: 'bob@acme.test' } });
    const inviteId = CloudTeamSchema.parse(t0.json).people.find((p) => p.status === 'invited')!.id;
    const old = new URL(h.mail.invites.at(-1)!.link).searchParams.get('token')!;
    h.advance(15 * 86_400_000);
    const bob = await h.signIn('bob@acme.test');
    expect((await h.call('POST', '/v1/invites/accept', { token: bob, body: { token: old } })).json.error.code).toBe('invite_invalid');
    expect((await team(h, alice, id)).people.some((p) => p.status === 'invited')).toBe(false);
    // a fresh invitation after the old one lapsed, then resent: the old link no longer works
    const t1 = await h.call('POST', `/v1/teams/${id}/invites`, { token: alice, body: { email: 'bob@acme.test' } });
    const id2 = CloudTeamSchema.parse(t1.json).people.find((p) => p.status === 'invited')!.id;
    const first = new URL(h.mail.invites.at(-1)!.link).searchParams.get('token')!;
    await h.call('POST', `/v1/teams/${id}/invites/${id2}/resend`, { token: alice, body: {} });
    const second = new URL(h.mail.invites.at(-1)!.link).searchParams.get('token')!;
    expect(second).not.toBe(first);
    expect((await h.call('POST', '/v1/invites/accept', { token: bob, body: { token: first } })).json.error.code).toBe('invite_invalid');
    // declined
    expect((await h.call('POST', '/v1/invites/decline', { token: bob, body: { inviteId: id2 } })).json).toEqual({ ok: true });
    expect((await team(h, alice, id)).people.some((p) => p.status === 'invited')).toBe(false);
    // revoking an invite that's gone is the same answer
    expect((await h.call('POST', `/v1/teams/${id}/invites/${id2}/revoke`, { token: alice, body: {} })).status).toBe(200);
    expect(inviteId).toBeTruthy();
  });

  it('lets only admins manage, never leaves a team without an admin, and treats a non-member as if the team did not exist', async () => {
    const h = await harness();
    const { alice, id } = await acme(h, 3);
    const bob = await join(h, alice, id, 'bob@acme.test');
    const bobId = (await team(h, alice, id)).people.find((p) => p.email === 'bob@acme.test')!.id;
    const aliceId = (await team(h, alice, id)).people.find((p) => p.you)!.id;
    expect((await h.call('POST', `/v1/teams/${id}/invites`, { token: bob, body: { email: 'x@acme.test' } })).json.error.code).toBe('not_admin');
    expect((await h.call('POST', `/v1/teams/${id}/rename`, { token: bob, body: { name: 'Mine' } })).json.error.code).toBe('not_admin');
    expect((await h.call('POST', `/v1/teams/${id}/billing/portal`, { token: bob, body: {} })).json.error.code).toBe('not_admin');
    expect((await h.call('POST', `/v1/teams/${id}/billing/change-plan`, { token: bob, body: { plan: 'business', interval: 'monthly' } })).json.error.code).toBe('not_admin');
    expect((await h.call('GET', `/v1/teams/${id}/computer/backups`, { token: bob })).json.error.code).toBe('not_admin');
    expect((await h.call('POST', `/v1/teams/${id}/computer/repair`, { token: bob, body: { kind: 'update' } })).json.error.code).toBe('not_admin');
    // the one screen of the company's computer: whoever holds it acts there as the computer itself
    expect((await h.call('POST', `/v1/teams/${id}/computer/desktop`, { token: bob, body: {} })).json.error.code).toBe('not_admin');
    expect((await h.call('POST', `/v1/teams/${id}/computer/desktop`, { token: alice, body: {} })).status).toBe(200);
    // a member sees the list, read only
    expect(await team(h, bob, id)).toMatchObject({ role: 'member', canManage: false });
    const stranger = await h.signIn('stranger@else.test');
    expect((await h.call('GET', `/v1/teams/${id}`, { token: stranger })).status).toBe(404);
    expect((await h.call('GET', `/v1/teams/${id}/computer`, { token: stranger })).status).toBe(404);
    expect((await h.call('POST', `/v1/teams/${id}/computer/start`, { token: stranger, body: {} })).status).toBe(404);
    // the last admin stays
    expect((await h.call('POST', `/v1/teams/${id}/members/${aliceId}/role`, { token: alice, body: { role: 'member' } })).json.error.code).toBe('last_admin');
    expect((await h.call('POST', `/v1/teams/${id}/members/${aliceId}/remove`, { token: alice, body: {} })).json.error.code).toBe('last_admin');
    expect((await h.call('POST', `/v1/teams/${id}/leave`, { token: alice, body: {} })).json.error.code).toBe('last_admin');
    // make Bob an admin: then Alice may go
    expect(CloudTeamSchema.parse((await h.call('POST', `/v1/teams/${id}/members/${bobId}/role`, { token: alice, body: { role: 'admin' } })).json).people.find((p) => p.id === bobId)!.role).toBe('admin');
    expect((await h.call('POST', `/v1/teams/${id}/rename`, { token: bob, body: { name: 'Acme Co' } })).status).toBe(200);
    expect((await h.call('POST', `/v1/teams/${id}/leave`, { token: alice, body: {} })).json).toEqual({ ok: true });
    expect((await h.call('GET', `/v1/teams/${id}`, { token: alice })).status).toBe(404);
    expect((await team(h, bob, id)).name).toBe('Acme Co');
  });

  it('pairs a team’s computer as owner for an admin and full for a member, naming the member; removing a member revokes their devices at once', async () => {
    const h = await harness();
    const { alice, id } = await acme(h, 3);
    const bob = await join(h, alice, id, 'bob@acme.test');
    const a = CloudPairResponseSchema.parse((await h.call('POST', `/v1/teams/${id}/computer/pair`, { token: alice, body: { device: MAC, identity: 'dev_alice' } })).json);
    const b = CloudPairResponseSchema.parse((await h.call('POST', `/v1/teams/${id}/computer/pair`, { token: bob, body: { device: MAC, identity: 'dev_bob' } })).json);
    expect([a.role, b.role]).toEqual(['owner', 'full']);
    const pairCalls = h.control.calls.filter((c) => c.call === 'pairing');
    expect(pairCalls.map((c) => (c.arg as { role: string; member: { email: string } }).member.email)).toEqual(['alice@acme.test', 'bob@acme.test']);
    // each sees only their own devices
    expect((await h.call('GET', `/v1/teams/${id}/computer/devices`, { token: bob })).json.devices.map((d: { id: string }) => d.id)).toEqual(['dev_bob']);
    expect((await h.call('GET', `/v1/teams/${id}/computer/devices`, { token: alice })).json.devices.map((d: { id: string }) => d.id)).toEqual(['dev_alice']);
    const bobId = (await team(h, alice, id)).people.find((p) => p.email === 'bob@acme.test')!.id;
    h.control.calls.length = 0;
    await h.call('POST', `/v1/teams/${id}/members/${bobId}/remove`, { token: alice, body: {} });
    await h.work();
    expect(h.control.calls).toEqual([expect.objectContaining({ call: 'revokeMember', arg: bobId })]);
    expect((await h.call('GET', `/v1/teams/${id}/computer`, { token: bob })).status).toBe(404);
    expect(await h.ctx.repo.pairings.count({ memberId: bobId })).toBe(0);
    // removing again changes nothing
    expect((await h.call('POST', `/v1/teams/${id}/members/${bobId}/remove`, { token: alice, body: {} })).status).toBe(200);
  });

  it('tells a computer that is asleep about a removed member when it next runs', async () => {
    const h = await harness({ IDLE_MINUTES: '5' });
    const { alice, id } = await acme(h, 3);
    const bob = await join(h, alice, id, 'bob@acme.test');
    const bobId = (await team(h, alice, id)).people.find((p) => p.email === 'bob@acme.test')!.id;
    await h.call('POST', `/v1/teams/${id}/computer/pair`, { token: bob, body: { device: MAC, identity: 'dev_bob' } });
    h.advance(10 * 60_000);
    await h.worker.schedule(); await h.work();
    expect((await h.ctx.repo.computers.find())[0]!.state).toBe('asleep');
    h.control.calls.length = 0;
    await h.call('POST', `/v1/teams/${id}/members/${bobId}/remove`, { token: alice, body: {} });
    await h.work();
    expect(h.control.calls).toEqual([]);
    // it wakes (anyone asks), and the pending revoke goes through
    await h.call('POST', `/v1/teams/${id}/computer/start`, { token: alice, body: {} });
    await h.work();
    h.advance(11 * 60_000);
    await h.work();
    expect(h.control.calls.some((c) => c.call === 'revokeMember' && c.arg === bobId)).toBe(true);
  });
});

describe('seats and the plan', () => {
  it('moves seats and plan: more now with proration, fewer at the renewal, within the plan and never below the people', async () => {
    const h = await harness();
    const { alice, id } = await acme(h, 3);
    await join(h, alice, id, 'bob@acme.test');
    const call = (path: string, body: object) => h.call('POST', `/v1/teams/${id}/billing/${path}`, { token: alice, body });
    expect((await call('change-plan/preview', { plan: 'team', interval: 'monthly', seats: 6 })).json.error.code).toBe('plan_limit');
    expect((await call('change-plan', { plan: 'team', interval: 'monthly', seats: 1 })).json.error.code).toBe('invalid_request');
    expect((await call('change-plan', { plan: 'pro', interval: 'monthly' })).json.error.code).toBe('invalid_request');
    expect((await call('change-plan', { plan: 'team', interval: 'monthly', seats: 3 })).json.error.code).toBe('conflict');
    // two people on the team: 2 seats would be fine, 1 is not allowed (min 2)
    const up = CloudPlanChangeResponseSchema.parse((await call('change-plan', { plan: 'team', interval: 'monthly', seats: 4 })).json);
    expect(up).toMatchObject({ kind: 'upgrade', when: 'immediate', seats: 4, recurring: { amount: 19_900 + 3 * 7_500 }, subscription: { seats: 4 } });
    expect(up.chargeNow!.amount).toBeGreaterThan(0);
    expect(up.chargeNow!.amount).toBeLessThanOrEqual(7_500);
    expect(h.payments.charges.at(-1)!.amountHalalas).toBe(up.chargeNow!.amount);
    const down = CloudPlanChangeResponseSchema.parse((await call('change-plan', { plan: 'team', interval: 'monthly', seats: 2 })).json);
    expect(down).toMatchObject({ kind: 'downgrade', when: 'scheduled', seats: 2, subscription: { seats: 4, scheduledChange: { seats: 2 } } });
    expect(await team(h, alice, id)).toMatchObject({ scheduledSeats: 2 });
    // two people are on the team, so 2 seats is the least it can go to (asking again for what is scheduled is fine)
    expect((await call('change-plan', { plan: 'team', interval: 'monthly', seats: 2 })).status).toBe(200);
    // a bigger plan now
    const big = CloudPlanChangeResponseSchema.parse((await call('change-plan', { plan: 'business', interval: 'monthly', seats: 4 })).json);
    expect(big).toMatchObject({ kind: 'upgrade', shape: { memory: 16 }, subscription: { plan: 'business' } });
    await h.work();
    expect((await h.call('GET', `/v1/teams/${id}/computer`, { token: alice })).json.computer.shape).toMatchObject({ memory: 16 });
    // the upgrade replaced the waiting downgrade, so there is nothing left to call off
    expect((await call('change-plan/cancel', {})).json.error.code).toBe('conflict');
  });

  it('drops a seat with a removal at the renewal, refusing when that goes below the least or the people left', async () => {
    const h = await harness();
    const { alice, id } = await acme(h, 3);
    const bob = await join(h, alice, id, 'bob@acme.test');
    await join(h, alice, id, 'carol@acme.test');
    expect(bob).toBeTruthy();
    const people = (await team(h, alice, id)).people;
    const carol = people.find((p) => p.email === 'carol@acme.test')!.id;
    const bobId = people.find((p) => p.email === 'bob@acme.test')!.id;
    // 3 seats, 3 people: taking one seat away leaves 2 seats for the 2 who stay: fine
    const r = await h.call('POST', `/v1/teams/${id}/members/${carol}/remove`, { token: alice, body: { dropSeat: true } });
    expect(CloudTeamSchema.parse(r.json)).toMatchObject({ scheduledSeats: 2, used: 2 });
    // another seat can't go: a team keeps two
    const refused = await h.call('POST', `/v1/teams/${id}/members/${bobId}/remove`, { token: alice, body: { dropSeat: true } });
    expect(refused.json.error.code).toBe('seat_limit');
    expect((await team(h, alice, id)).used).toBe(2);
    // and the seats go down when the period renews
    h.advance(30 * 86_400_000 + 1000);
    await h.worker.schedule(); await h.work();
    expect(await team(h, alice, id)).toMatchObject({ subscription: { seats: 2 } });
    expect(h.payments.charges.at(-1)!.amountHalalas).toBe(19_900 + 7_500);
  });

  it('keeps every team on each person’s own logins: shared is refused, and a team saved as shared reads as own', async () => {
    const h = await harness();
    const { alice, id } = await acme(h, 3);
    expect(await team(h, alice, id)).toMatchObject({ logins: 'own' });
    h.control.calls.length = 0;
    const refused = await h.call('POST', `/v1/teams/${id}/logins`, { token: alice, body: { logins: 'shared' } });
    expect(refused.status).toBe(400);
    expect(refused.json.error.code).toBe('invalid_request');
    expect(h.control.calls).toEqual([]);
    expect((await h.call('POST', `/v1/teams/${id}/logins`, { token: alice, body: { logins: 'nonsense' } })).status).toBe(400);
    // a team set to shared before it was retired
    await h.ctx.repo.teams.update(id, { logins: 'shared' });
    expect(await team(h, alice, id)).toMatchObject({ logins: 'own' });
    const t = CloudTeamSchema.parse((await h.call('POST', `/v1/teams/${id}/logins`, { token: alice, body: { logins: 'own' } })).json);
    expect(t.logins).toBe('own');
  });
});

describe('the members panel (Business and Scale)', () => {
  const idOf = async (h: Harness, token: string, id: string, email: string) => (await team(h, token, id)).people.find((p) => p.email === email)!.id;
  const suspend = (h: Harness, token: string, id: string, memberId: string, suspended: boolean) => h.call('POST', `/v1/teams/${id}/members/${memberId}/suspend`, { token, body: { suspended } });

  it('suspends a member without removing them: their devices go at once, nothing pairs for them, and they come back when let in', async () => {
    const h = await harness();
    const { alice, id } = await acme(h, 3, 'business');
    const bob = await join(h, alice, id, 'bob@acme.test');
    await h.call('POST', `/v1/teams/${id}/computer/pair`, { token: bob, body: { device: MAC, identity: 'dev_bob' } });
    const bobId = await idOf(h, alice, id, 'bob@acme.test');
    h.control.calls.length = 0;
    const r = await suspend(h, alice, id, bobId, true);
    expect(r.status).toBe(200);
    await h.work();
    // the computer is told by the member's id, and their pairings are gone
    expect(h.control.calls).toEqual([expect.objectContaining({ call: 'suspendMember', arg: { memberId: bobId, suspended: true } })]);
    expect(await h.ctx.repo.pairings.count({ memberId: bobId })).toBe(0);
    // still on the team, in their seat, with their role
    const t = CloudTeamSchema.parse(r.json);
    expect(t.people.find((p) => p.id === bobId)).toMatchObject({ role: 'member', status: 'active', suspendedAt: expect.any(Number), lastActiveAt: expect.any(Number) });
    expect([t.members, t.used]).toEqual([2, 2]);
    // Bob reads the team (and that he is suspended), never its computer
    expect(await team(h, bob, id)).toMatchObject({ suspended: true, canManage: false });
    for (const [m, p] of [['GET', 'computer'], ['POST', 'computer/pair'], ['POST', 'computer/start'], ['GET', 'computer/devices']] as const) {
      const x = await h.call(m, `/v1/teams/${id}/${p}`, { token: bob, body: m === 'POST' ? { device: MAC, identity: 'dev_bob' } : undefined });
      expect([p, x.status, x.json.error.code]).toEqual([p, 403, 'member_suspended']);
    }
    const o = CloudOverviewSchema.parse((await h.call('GET', '/v1/overview', { token: bob })).json);
    expect(o.teams[0]).toMatchObject({ team: { suspended: true } });
    expect(o.teams[0]!.computer).toBeUndefined();
    expect(h.control.calls.filter((c) => c.call === 'pairing')).toEqual([]);
    // suspending again changes nothing
    h.control.calls.length = 0;
    expect((await suspend(h, alice, id, bobId, true)).status).toBe(200);
    await h.work();
    expect(h.control.calls).toEqual([]);
    // let back in: the computer is told, and his device pairs again
    expect(CloudTeamSchema.parse((await suspend(h, alice, id, bobId, false)).json).people.find((p) => p.id === bobId)!.suspendedAt).toBeUndefined();
    await h.work();
    expect(h.control.calls).toEqual([expect.objectContaining({ call: 'suspendMember', arg: { memberId: bobId, suspended: false } })]);
    expect((await h.call('POST', `/v1/teams/${id}/computer/pair`, { token: bob, body: { device: MAC, identity: 'dev_bob' } })).status).toBe(200);
    expect((await team(h, bob, id)).suspended).toBeUndefined();
  });

  it('is the admins’ alone, by id: not a member, not a suspended admin, never oneself or the owner; Team keeps the simple list', async () => {
    const h = await harness();
    const { alice, id } = await acme(h, 4, 'scale');
    const bob = await join(h, alice, id, 'bob@acme.test');
    const cara = await join(h, alice, id, 'cara@acme.test', 'admin');
    const [aliceId, bobId, caraId] = await Promise.all(['alice@acme.test', 'bob@acme.test', 'cara@acme.test'].map((e) => idOf(h, alice, id, e)));
    // a member can't; someone outside the team doesn't see it at all
    expect((await suspend(h, bob, id, caraId!, true)).json.error.code).toBe('not_admin');
    expect((await suspend(h, await h.signIn('eve@else.test'), id, bobId!, true)).status).toBe(404);
    // never oneself, never the owner (who pays), never someone who isn't on the team
    expect((await suspend(h, alice, id, aliceId!, true)).status).toBe(400);
    expect((await suspend(h, cara, id, aliceId!, true)).status).toBe(400);
    expect((await suspend(h, alice, id, 'acc_nobody', true)).status).toBe(404);
    // admins read who owns the team and each member's last use; a member reads neither
    expect((await team(h, cara, id)).people.find((p) => p.id === aliceId)!.owner).toBe(true);
    expect((await team(h, bob, id)).people.some((p) => p.owner || p.lastActiveAt !== undefined)).toBe(false);
    // a suspended admin manages nothing, and doesn't count as the admin a team keeps
    expect((await suspend(h, alice, id, caraId!, true)).status).toBe(200);
    expect((await suspend(h, cara, id, bobId!, true)).json.error.code).toBe('not_admin');
    expect((await h.call('POST', `/v1/teams/${id}/rename`, { token: cara, body: { name: 'Hers' } })).json.error.code).toBe('not_admin');
    expect((await h.call('POST', `/v1/teams/${id}/members/${aliceId}/role`, { token: alice, body: { role: 'member' } })).json.error.code).toBe('last_admin');
    // removing a suspended member lifts it on the computer too, so a later invite pairs
    await h.work();
    h.control.calls.length = 0;
    expect((await h.call('POST', `/v1/teams/${id}/members/${caraId}/remove`, { token: alice, body: {} })).status).toBe(200);
    await h.work();
    expect(h.control.calls.map((c) => c.call).sort()).toEqual(['revokeMember', 'suspendMember']);
    expect(h.control.calls.find((c) => c.call === 'suspendMember')!.arg).toEqual({ memberId: caraId, suspended: false });
    expect(await h.ctx.repo.teamMemberStates.count({ teamId: id })).toBe(0);

    // the Team plan: no suspending, no last activity
    const h2 = await harness();
    const t2 = await acme(h2, 3, 'team');
    await join(h2, t2.alice, t2.id, 'bob@acme.test');
    const bob2 = await idOf(h2, t2.alice, t2.id, 'bob@acme.test');
    const no = await suspend(h2, t2.alice, t2.id, bob2, true);
    expect([no.status, no.json.error.code]).toEqual([409, 'plan_feature']);
    expect((await team(h2, t2.alice, t2.id)).people.some((p) => p.suspendedAt !== undefined || p.lastActiveAt !== undefined)).toBe(false);
  });

  it('tells a computer that slept through it what the team says now, in the call and in its heartbeat', async () => {
    const h = await harness({ IDLE_MINUTES: '5' });
    const { alice, id } = await acme(h, 3, 'business');
    const bob = await join(h, alice, id, 'bob@acme.test');
    await h.call('POST', `/v1/teams/${id}/computer/pair`, { token: bob, body: { device: MAC, identity: 'dev_bob' } });
    const bobId = await idOf(h, alice, id, 'bob@acme.test');
    h.advance(10 * 60_000);
    await h.worker.schedule(); await h.work();
    expect((await h.ctx.repo.computers.find())[0]!.state).toBe('asleep');
    h.control.calls.length = 0;
    // suspended, then let back in, while it sleeps: it is told once it runs, and told the last of the two
    await suspend(h, alice, id, bobId, true);
    await h.work();
    expect(h.control.calls).toEqual([]);
    expect(await h.ctx.repo.teamMemberStates.find({ teamId: id })).toEqual([expect.objectContaining({ accountId: bobId, suspendedAt: expect.any(Number) })]);
    // its heartbeat's answer names everyone suspended now, whole
    const bk = backendTokenFor(h.ctx, (await h.ctx.repo.computers.find())[0]!.id);
    const beat = async () => (await h.call('POST', '/v1/computer/heartbeat', { token: bk, body: { busy: false, clients: 0, takeover: false, noticeSeq: 0 } })).json.suspendedMembers;
    expect(await beat()).toEqual([bobId]);
    await suspend(h, alice, id, bobId, false);
    expect(await beat()).toEqual([]);
    await h.call('POST', `/v1/teams/${id}/computer/start`, { token: alice, body: {} });
    await h.work();
    h.advance(11 * 60_000);
    await h.work();
    const told = h.control.calls.filter((c) => c.call === 'suspendMember');
    expect(told.length).toBeGreaterThan(0);
    expect(told.every((c) => (c.arg as { suspended: boolean }).suspended === false)).toBe(true);
  });
});

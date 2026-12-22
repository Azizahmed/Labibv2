import { describe, expect, it } from 'vitest';
import {
  CloudAccountSchema, CloudComputerSchema, CloudJoinCodeSchema, CloudJoinRequestsSchema, CloudJoinResponseSchema, CloudTeamSchema, CloudTeamWorkspaceResponseSchema,
  JOIN_CODE_ALPHABET, parseJoinCode,
} from '@appubot/protocol';
import { newJoinCode, sixMonthsAfter } from '../src/services/workspaces';
import { DAY } from '../src/util';
import { harness, type Harness } from './helpers';

/** Alice buys "team" for `seats` people (Acme); returns her token and the team's id */
async function acme(h: Harness, seats = 3) {
  const alice = await h.signIn('alice@acme.test');
  const co = await h.call('POST', '/v1/billing/checkout', { token: alice, body: { plan: 'team', interval: 'monthly', members: seats, teamName: 'Acme' } });
  expect(co.status).toBe(200);
  await h.pay(co.json.sessionId);
  await h.work();
  const acc = CloudAccountSchema.parse((await h.call('GET', '/v1/account', { token: alice })).json);
  return { alice, id: acc.teams![0]!.id };
}
const team = async (h: Harness, token: string, id: string) => CloudTeamSchema.parse((await h.call('GET', `/v1/teams/${id}`, { token })).json);
const account = async (h: Harness, token: string) => CloudAccountSchema.parse((await h.call('GET', '/v1/account', { token })).json);
const code = async (h: Harness, token: string, id: string, rotate = false) => {
  const r = await h.call('POST', `/v1/teams/${id}/join-code`, { token, body: rotate ? { rotate } : {} });
  expect(r.status).toBe(200);
  return CloudJoinCodeSchema.parse(r.json);
};
const ask = (h: Harness, token: string, c: string) => h.call('POST', '/v1/join', { token, body: { code: c } });
const requests = async (h: Harness, token: string, id: string) => CloudJoinRequestsSchema.parse((await h.call('GET', `/v1/teams/${id}/join-requests`, { token })).json).requests;
const answer = (h: Harness, token: string, id: string, rid: string, approve: boolean) => h.call('POST', `/v1/teams/${id}/join-requests/${rid}`, { token, body: { approve } });

describe('join codes', () => {
  it('are XXXX-XXXX from an alphabet without look-alikes, read from a code or its link', () => {
    expect(JOIN_CODE_ALPHABET).not.toMatch(/[01OIL]/);
    for (let i = 0; i < 200; i++) {
      const c = newJoinCode();
      expect(c).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
      expect(c.replace('-', '')).not.toMatch(/[01OIL]/);
    }
    expect(parseJoinCode('k7qf-m2xr')).toBe('K7QF-M2XR');
    expect(parseJoinCode('  K7QFM2XR ')).toBe('K7QF-M2XR');
    expect(parseJoinCode('https://labib.bot/j/K7QF-M2XR')).toBe('K7QF-M2XR');
    expect(parseJoinCode('labib.bot/j/k7qfm2xr?x=1')).toBe('K7QF-M2XR');
    expect(parseJoinCode('hello there')).toBeNull();
    expect(parseJoinCode('K7QF-M2X')).toBeNull();
  });

  it('one active code per team, for admins only, with its link on this server; Rotate replaces it', async () => {
    const h = await harness();
    const { alice, id } = await acme(h);
    const a = await code(h, alice, id);
    // on this server's own address (it serves /j/<code>), not the static site
    expect(a.link).toBe(`https://api.test/j/${a.code}`);
    expect(a.expiresAt - h.now()).toBeGreaterThan(7 * DAY - 60_000);
    // asked again: the same code
    expect((await code(h, alice, id)).code).toBe(a.code);
    const b = await code(h, alice, id, true);
    expect(b.code).not.toBe(a.code);
    const bob = await h.signIn('bob@else.test');
    // the old one: ran out
    expect((await ask(h, bob, a.code)).json.error.code).toBe('expired');
    // a member isn't an admin
    expect(CloudJoinResponseSchema.parse((await ask(h, bob, b.link)).json).status).toBe('pending');
    await answer(h, alice, id, (await requests(h, alice, id))[0]!.id, true);
    const r = await h.call('POST', `/v1/teams/${id}/join-code`, { token: bob, body: {} });
    expect(r.status).toBe(403);
    expect(r.json.error.code).toBe('not_admin');
    // a code lives seven days
    h.advance(7 * DAY + 1000);
    const carol = await h.signIn('carol@else.test');
    expect((await ask(h, carol, b.code)).json.error.code).toBe('expired');
    // and a new one is made when it has run out
    expect((await code(h, alice, id)).code).not.toBe(b.code);
  });
});

describe('asking to join', () => {
  it('waits for an admin; accepting makes a member on a free seat, declining sends nothing', async () => {
    const h = await harness();
    const { alice, id } = await acme(h, 3);
    const { code: c, link } = await code(h, alice, id);
    const bob = await h.signIn('bob@else.test');
    const mails = h.mail.invites.length;
    const r = CloudJoinResponseSchema.parse((await ask(h, bob, link.toLowerCase().replace(`/j/${c.toLowerCase()}`, `/j/${c}`))).json);
    // nothing about the team before an admin lets bob in
    expect(r).toEqual({ status: 'pending' });
    expect(JSON.stringify((await ask(h, bob, c)).json)).not.toContain('Acme');
    // asking again is the same request
    await ask(h, bob, c.toLowerCase());
    const list = await requests(h, alice, id);
    expect(list).toEqual([expect.objectContaining({ email: 'bob@else.test', at: expect.any(Number), expiresAt: expect.any(Number) })]);
    // bob isn't on the team yet, so he can't see it
    expect((await h.call('GET', `/v1/teams/${id}`, { token: bob })).status).toBe(404);
    expect((await answer(h, alice, id, list[0]!.id, true)).status).toBe(200);
    expect((await team(h, alice, id)).people.map((p) => [p.email, p.role])).toEqual([['alice@acme.test', 'admin'], ['bob@else.test', 'member']]);
    expect((await account(h, bob)).teams).toEqual([expect.objectContaining({ id, role: 'member', owner: false })]);
    expect(await requests(h, alice, id)).toEqual([]);
    // the request is answered: a second answer finds nothing
    expect((await answer(h, alice, id, list[0]!.id, true)).status).toBe(404);
    // asking when on the team already
    expect((await ask(h, bob, c)).json.error.code).toBe('already_member');
    // declined: nobody is told, nothing is sent
    const carol = await h.signIn('carol@else.test');
    await ask(h, carol, c);
    const [rc] = await requests(h, alice, id);
    expect((await answer(h, alice, id, rc!.id, false)).status).toBe(200);
    expect(await requests(h, alice, id)).toEqual([]);
    expect((await team(h, alice, id)).people).toHaveLength(2);
    expect(h.mail.invites.length).toBe(mails);
    // a member can't list or answer requests
    expect((await h.call('GET', `/v1/teams/${id}/join-requests`, { token: bob })).json.error.code).toBe('not_admin');
  });

  it('with no free seat, accepting buys one more on the card on file (75 SAR a month, the time left now)', async () => {
    const h = await harness();
    const { alice, id } = await acme(h, 2);
    const { code: c } = await code(h, alice, id);
    const bob = await h.signIn('bob@else.test');
    await ask(h, bob, c);
    const before = h.payments.charges.length;
    const [rb] = await requests(h, alice, id);
    expect((await answer(h, alice, id, rb!.id, true)).status).toBe(200);
    // two seats, two people: no charge yet
    expect(h.payments.charges.length).toBe(before);
    const carol = await h.signIn('carol@else.test');
    await ask(h, carol, c);
    const [rc] = await requests(h, alice, id);
    expect((await answer(h, alice, id, rc!.id, true)).status).toBe(200);
    const t = await team(h, alice, id);
    expect(t.seats).toBe(3);
    expect(t.people).toHaveLength(3);
    expect(h.payments.charges.length).toBe(before + 1);
    expect(h.payments.charges.at(-1)!.amountHalalas).toBeGreaterThan(7_000);
    expect(h.payments.charges.at(-1)!.amountHalalas).toBeLessThanOrEqual(7_500);
  });

  it('a declined card leaves everything as it was', async () => {
    const h = await harness();
    const { alice, id } = await acme(h, 2);
    const { code: c } = await code(h, alice, id);
    for (const who of ['bob@else.test', 'carol@else.test']) await ask(h, await h.signIn(who), c);
    const [rb, rc] = await requests(h, alice, id);
    await answer(h, alice, id, rb!.id, true);
    h.payments.declineCharges = true;
    const r = await answer(h, alice, id, rc!.id, true);
    expect(r.status).toBe(409);
    expect((await team(h, alice, id)).people).toHaveLength(2);
    // still waiting, to accept once the card is sorted
    expect((await requests(h, alice, id)).map((x) => x.id)).toEqual([rc!.id]);
  });

  it('an invite to that email lets the person straight in', async () => {
    const h = await harness();
    const { alice, id } = await acme(h, 3);
    await h.call('POST', `/v1/teams/${id}/invites`, { token: alice, body: { email: 'bob@else.test' } });
    const { code: c } = await code(h, alice, id);
    const bob = await h.signIn('bob@else.test');
    expect(CloudJoinResponseSchema.parse((await ask(h, bob, c)).json).status).toBe('joined');
    expect((await team(h, alice, id)).people.find((p) => p.email === 'bob@else.test')).toMatchObject({ status: 'active' });
  });

  it('no such code; a request unanswered for seven days lapses; codes can’t be walked', async () => {
    const h = await harness();
    const { alice, id } = await acme(h, 3);
    const bob = await h.signIn('bob@else.test');
    let r = await ask(h, bob, 'ZZZZ-ZZZZ');
    expect([r.status, r.json.error.code]).toEqual([404, 'invalid_code']);
    r = await ask(h, bob, 'not a code at all');
    expect(r.json.error.code).toBe('invalid_code');
    const { code: c } = await code(h, alice, id);
    await ask(h, bob, c);
    const [rb] = await requests(h, alice, id);
    h.advance(7 * DAY + 1000);
    expect(await requests(h, alice, id)).toEqual([]);
    expect((await answer(h, alice, id, rb!.id, true)).status).toBe(404);
    const carol = await h.signIn('carol@else.test');
    let last = 0;
    for (let i = 0; i < 12; i++) last = (await ask(h, carol, `AAAA-AA${'23456789AB'[i % 10]}${i % 2 ? 'C' : 'D'}`)).status;
    expect(last).toBe(429);
  });
});

describe('a team made as a workspace', () => {
  it('is the Work plan’s checkout carrying the mark; once paid the buyer owns it', async () => {
    const h = await harness();
    const alice = await h.signIn('alice@acme.test');
    const r = CloudTeamWorkspaceResponseSchema.parse((await h.call('POST', '/v1/workspaces/team', { token: alice, body: { name: 'Studio', mark: { colour: 4, pattern: 7 } } })).json);
    expect(r.status).toBe('checkout');
    expect(r.checkoutUrl).toMatch(/^https?:\/\//);
    // the default: Team, monthly, the least seats
    expect(h.payments.checkouts.at(-1)!.amountHalalas).toBe(19_900 + 7_500);
    await h.pay(r.sessionId!);
    await h.work();
    const acc = await account(h, alice);
    expect(acc.teams).toEqual([expect.objectContaining({ name: 'Studio', role: 'admin', owner: true, mark: { colour: 4, pattern: 7 }, plan: 'team', seats: 2, status: 'active' })]);
    expect(acc.teams![0]!.archivedAt).toBeUndefined();
  });

  it('goes to payment even while a trial is on: a team plan has none', async () => {
    const h = await harness({ TRIAL_DAYS: '14', TRIAL_PRICE_HALALAS: '0' });
    const alice = await h.signIn('alice@acme.test');
    const r = CloudTeamWorkspaceResponseSchema.parse((await h.call('POST', '/v1/workspaces/team', { token: alice, body: { name: 'Studio', mark: { colour: 1, pattern: 2 } } })).json);
    expect(r.status).toBe('checkout');
    expect(h.payments.checkouts.at(-1)!.amountHalalas).toBe(19_900 + 7_500);
    expect((await account(h, alice)).teams).toEqual([]);
    await h.pay(r.sessionId!);
    await h.work();
    const team = (await account(h, alice)).teams![0]!;
    expect(team).toMatchObject({ name: 'Studio', owner: true, mark: { colour: 1, pattern: 2 }, status: 'active' });
    expect(CloudComputerSchema.parse((await h.call('GET', `/v1/teams/${team.id}/computer`, { token: alice })).json).state).toBe('running');
  });
});

describe('deleting a team workspace', () => {
  it('only its owner can; the plan ends, the computer stops and is kept six months, then the team is purged', async () => {
    const h = await harness();
    const { alice, id } = await acme(h, 3);
    const { code: c } = await code(h, alice, id);
    const bob = await h.signIn('bob@else.test');
    await ask(h, bob, c);
    await answer(h, alice, id, (await requests(h, alice, id))[0]!.id, true);
    await h.call('POST', `/v1/teams/${id}/members/${(await account(h, bob)).id}/role`, { token: alice, body: { role: 'admin' } });
    // an admin who isn't the owner
    const nope = await h.call('POST', `/v1/teams/${id}/archive`, { token: bob });
    expect([nope.status, nope.json.error.code]).toEqual([403, 'not_admin']);
    const at = h.now();
    const a = await h.call('POST', `/v1/teams/${id}/archive`, { token: alice });
    expect(a.status).toBe(200);
    expect(a.json.purgeAt).toBe(sixMonthsAfter(a.json.archivedAt));
    expect(a.json.purgeAt - at).toBeGreaterThan(180 * DAY);
    await h.work();
    // both see it archived, its plan over
    for (const t of [alice, bob]) expect((await account(h, t)).teams![0]).toMatchObject({ id, archivedAt: a.json.archivedAt, purgeAt: a.json.purgeAt, status: 'ended' });
    const comp = await h.ctx.repo.computers.one({ ownerKind: 'team', ownerId: id });
    expect(comp!.state).toBe('export-only');
    // no joining an archived team, and no renewal
    expect((await ask(h, await h.signIn('carol@else.test'), c)).json.error.code).toBe('invalid_code');
    // kept past the 60 days a plan's computer is kept (KEEP_DAYS_AFTER_END)
    h.advance(63 * DAY);
    await h.work();
    expect((await h.ctx.repo.computers.get(comp!.id))!.state).toBe('export-only');
    // past six months: purged
    h.advance(a.json.purgeAt - h.now() + 1000);
    await h.work();
    expect((await h.ctx.repo.computers.get(comp!.id))!.state).toBe('deleted');
    // (sessions last 90 days: signed in again)
    const alice2 = await h.signIn('alice@acme.test');
    expect((await account(h, alice2)).teams).toEqual([]);
    expect((await account(h, await h.signIn('bob@else.test'))).teams).toEqual([]);
    expect((await h.call('GET', `/v1/teams/${id}`, { token: alice2 })).status).toBe(404);
  });

  it('bought again before the purge, it comes back as it was', async () => {
    const h = await harness();
    const { alice, id } = await acme(h, 3);
    await h.call('POST', `/v1/teams/${id}/archive`, { token: alice });
    await h.work();
    h.advance(30 * DAY);
    const r = CloudTeamWorkspaceResponseSchema.parse((await h.call('POST', `/v1/teams/${id}/restore`, { token: alice })).json);
    expect(r.status).toBe('checkout');
    await h.pay(r.sessionId!);
    await h.work();
    const t = (await account(h, alice)).teams![0]!;
    expect(t).toMatchObject({ id, name: 'Acme', status: 'active', seats: 3 });
    expect(t.archivedAt).toBeUndefined();
    expect((await h.ctx.repo.computers.one({ ownerKind: 'team', ownerId: id }))!.state).toBe('running');
    // the purge it had is called off
    h.advance(200 * DAY);
    await h.work();
    expect((await account(h, await h.signIn('alice@acme.test'))).teams).toHaveLength(1);
  });
});

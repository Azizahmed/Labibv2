/**
 * What was still open around a team's plan and its money: paying never puts anyone back on a team; a team's plan that ended
 * is started again by its admins; an ended plan's computer is stopped also when the server stops at the wrong moment; the
 * admins who are left hear that the plan has no card; and one email, not two, when a refund ends a plan. In memory, and on
 * Postgres when DATABASE_URL is set.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { DevKeptMailer } from '../src/adapters/messaging';
import { mailDate } from '../src/adapters/messaging/template';
import { memoryRepo, pgRepo, type Repo } from '../src/db/repo';
import type { PaymentRow, SubscriptionRow } from '../src/db/tables';
import { DAY, MINUTE } from '../src/util';
import { harness, mortal, pgSchemaUrl, type Harness } from './helpers';

const HOUR = 60 * MINUTE;
const repos: Repo[] = [];
afterAll(async () => { for (const r of repos) await r.close(); });

for (const [name, make] of [['memory', async () => memoryRepo()], ...(process.env.DATABASE_URL ? [['postgres', async () => { const r = await pgRepo((await pgSchemaUrl())!); repos.push(r); return r; }] as const] : [])] as [string, () => Promise<Repo>][]) {
  describe(`a team's plan and its people (${name})`, () => {
    const person = async (h: Harness, email: string, locale = 'en') => { const token = await h.signIn(email); const a = (await h.ctx.repo.accounts.one({ email }))!; await h.ctx.repo.accounts.update(a.id, { locale }); return { token, id: a.id, email }; };
    type Person = Awaited<ReturnType<typeof person>>;
    const order = async (h: Harness, o: string): Promise<PaymentRow> => (await h.ctx.repo.payments.get(o))!;
    const sub = async (h: Harness): Promise<SubscriptionRow> => (await h.ctx.repo.subscriptions.find({}))[0]!;
    const computer = async (h: Harness) => (await h.ctx.repo.computers.find({}))[0]!;
    const round = async (h: Harness, ms = 0) => { h.advance(ms); await h.services.billing.runRenewals(); await h.work(); await h.ctx.alerts.settled(); };
    /** the worker's own minute too: the reminders and the deletions */
    const tick = async (h: Harness, ms = 0) => { h.advance(ms); await h.worker.schedule(); await h.work(); await h.work(); };
    const mails = (m: DevKeptMailer, kind: string) => m.sent.filter((x) => x.key.startsWith(`plan-${kind}-`));
    const to = (m: DevKeptMailer, kind = 'cardOff') => mails(m, kind).map((x) => x.to).sort();
    const alerts = async (h: Harness) => (await h.ctx.repo.alerts.find({})).filter((a) => a.clearSince === null);

    /** Alice made the team and pays for it; Bob is its second admin, Dan a member */
    async function acme() {
      const mail = new DevKeptMailer();
      const h = await harness({}, await make(), { keptMailer: mail });
      h.payments.lookup = true;
      const alice = await person(h, 'alice@example.com');
      const co = await h.call('POST', '/v1/billing/checkout', { token: alice.token, body: { plan: 'business', interval: 'monthly', members: 5, teamName: 'Acme' } });
      await h.pay(co.json.sessionId); await h.work();
      const team = (await sub(h)).ownerId;
      const add = async (email: string, role: 'admin' | 'member') => { const p = await person(h, email); h.advance(MINUTE); await h.ctx.repo.teamMembers.insert({ id: `${team}:${p.id}`, teamId: team, accountId: p.id, role, since: h.now() }); return p; };
      const [bob, dan] = [await add('bob@example.com', 'admin'), await add('dan@example.com', 'member')];
      mail.sent.length = 0;
      const post = (who: Person, path: string, body: unknown = {}) => h.call('POST', `/v1/teams/${team}${path}`, { token: who.token, body });
      const people = async () => (await h.ctx.repo.teamMembers.find({ teamId: team }, { orderBy: ['since', 'asc'] })).map((m) => [m.accountId, m.role]);
      const set = async (patch: Partial<SubscriptionRow>) => { await h.ctx.repo.subscriptions.update((await sub(h)).id, patch); };
      /** a page Bob opens for what the team owes; who opened it can pay whenever they like */
      const owedPage = async (who: Person = bob) => {
        await set({ status: 'on_hold', pastDueEndsAt: h.now() });
        const r = await h.services.billing.payOwed((await h.ctx.repo.accounts.get(who.id))!, { kind: 'team', id: team });
        h.advance(MINUTE);
        return r.sessionId;
      };
      /** the plan is cancelled and its period over: it ended, and the computer is stopped */
      const end = async () => { await set({ status: 'active', cancelAtPeriodEnd: true }); await round(h, (await sub(h)).periodEnd - h.now() + MINUTE); expect((await sub(h)).status).toBe('expired'); };
      return { h, mail, alice, bob, dan, team, first: co.json.sessionId as string, post, people, set, owedPage, end };
    }
    type Acme = Awaited<ReturnType<typeof acme>>;

    /* --------------------------------------------------- paying gives nobody a place */

    describe('paying on a page that was open before', () => {
      /** nothing came of it: the money is back once, the team is as it was, no card is kept, and its person was told */
      const back = async (x: Acme, o: string, was: { people: unknown; sub: SubscriptionRow }, why: 'left' | 'gone') => {
        const p = await order(x.h, o);
        expect(p).toMatchObject({ status: 'approved', subscriptionId: null, meta: { leaving: true, forTeam: why, refund: { amountHalalas: p.amount } } });
        expect(p.refundDue ?? null).toBeNull();
        expect(x.h.payments.refunds).toEqual([{ transactionId: p.providerTxnId, amountHalalas: p.amount }]);
        expect(await x.people()).toEqual(was.people);
        expect(await sub(x.h)).toEqual(was.sub);
        expect(JSON.stringify(await x.h.ctx.repo.subscriptions.find({}))).not.toContain(`tok_${o}`);
        const [m, ...more] = mails(x.mail, 'refund');
        expect(more).toEqual([]);
        expect(m!.text).toContain('This is the full payment you made on');
        expect(m!.text).not.toMatch(/still active|ended with this refund|We keep/);
        expect(mails(x.mail, 'started')).toEqual([]);
        expect((await alerts(x.h)).filter((a) => a.id.startsWith('payment:')).map((a) => a.id)).toEqual(['payment:team']);
        return m!;
      };
      const was = async (x: Acme) => ({ people: await x.people(), sub: await sub(x.h) });
      const gone: [string, (x: Acme) => Promise<unknown>][] = [
        ['removed by another admin', (x) => x.post(x.alice, `/members/${x.bob.id}/remove`)],
        ['who left', (x) => x.post(x.bob, '/leave')],
      ];

      for (const [who, go] of gone) {
        it(`someone ${who} never gets back on the team: the money goes back`, async () => {
          const x = await acme();
          const o = await x.owedPage();
          expect(((await go(x)) as { status: number }).status).toBe(200);
          const before = await was(x);
          expect(before.people).not.toContainEqual([x.bob.id, 'admin']);
          await x.h.pay(o); await x.h.work(); await x.h.ctx.alerts.settled();
          const m = await back(x, o, before, 'left');
          expect(m.to).toBe('bob@example.com');
          expect((await x.h.call('GET', `/v1/teams/${x.team}`, { token: x.bob.token })).status).toBe(404);
          // what the operators read is true
          expect((await alerts(x.h)).find((a) => a.id === 'payment:team')!.items[0]!.text).toContain('from someone who isn’t on its team any more. It was refunded');
          await round(x.h, HOUR);
          await back(x, o, before, 'left');
        });
      }

      it('the same webhook twice, or two at the same moment: the money goes back once', async () => {
        const x = await acme();
        const o = await x.owedPage();
        await x.post(x.alice, `/members/${x.bob.id}/remove`);
        const before = await was(x);
        const w = x.h.payments.webhookFor(o);
        const deliver = () => x.h.app.request('/v1/webhooks/edfapay', { method: 'POST', headers: w.headers, body: w.body });
        for (const r of await Promise.all([deliver(), deliver()])) expect(r.status).toBe(200);
        x.h.advance(5 * MINUTE);
        expect((await deliver()).status).toBe(200);
        await round(x.h, HOUR);
        await back(x, o, before, 'left');
      });

      it('the webhook lost, and the payment found by our own lookup: the same', async () => {
        const x = await acme();
        const o = await x.owedPage();
        await x.post(x.alice, `/members/${x.bob.id}/remove`);
        const before = await was(x);
        x.h.payments.book(o, (await order(x.h, o)).amount, 'approved', { recurringToken: `tok_${o}` });
        await round(x.h, 15 * MINUTE);
        await back(x, o, before, 'left');
        // and its webhook comes after all
        await x.h.pay(o, { transactionId: (await order(x.h, o)).providerTxnId! });
        await round(x.h, HOUR);
        await back(x, o, before, 'left');
      });

      it('the server stops at any write: nobody gets a place, and the money goes back once', async () => {
        const run = async (crashAt: number) => {
          const x = await acme();
          const o = await x.owedPage();
          await x.post(x.alice, `/members/${x.bob.id}/remove`);
          const before = await was(x);
          const w = x.h.payments.webhookFor(o);
          const deliver = async () => { await x.h.app.request('/v1/webhooks/edfapay', { method: 'POST', headers: w.headers, body: w.body }); };
          const m = mortal(x.h, crashAt);
          await deliver().catch(() => undefined);
          m.undo();
          x.h.advance(5 * MINUTE);
          await deliver();
          for (let i = 0; i < 4; i++) await round(x.h, HOUR);
          await back(x, o, before, 'left');
          return m.writes();
        };
        const writes = await run(-1);
        expect(writes).toBeGreaterThan(5);
        for (let i = 1; i <= writes; i++) await run(i);
      }, 120_000);

      it('removed after the plan was begun and before it was finished: it is finished, without a place or a card of theirs', async () => {
        const x = await acme();
        const o = await x.owedPage();
        const ensure = x.h.services.computers.ensure.bind(x.h.services.computers);
        x.h.services.computers.ensure = async () => { throw new Error('the process died'); };
        const w = x.h.payments.webhookFor(o);
        const deliver = () => x.h.app.request('/v1/webhooks/edfapay', { method: 'POST', headers: w.headers, body: w.body });
        expect((await deliver()).status).toBe(500);
        x.h.services.computers.ensure = ensure;
        await x.post(x.alice, `/members/${x.bob.id}/remove`);
        const people = await x.people();
        x.h.advance(5 * MINUTE);
        expect((await deliver()).status).toBe(200);
        await round(x.h, HOUR);
        expect(await x.people()).toEqual(people);
        expect(await sub(x.h)).toMatchObject({ status: 'active', recurringToken: null });
        expect((await computer(x.h)).state).toBe('running');
        expect(x.h.payments.refunds).toEqual([]);
        expect(to(x.mail)).toEqual(['alice@example.com']);
      });

      for (const how of ['member', 'suspended'] as const) {
        it(`${how === 'member' ? 'made a member' : 'suspended'} meanwhile: the team has its plan, their place stays as the admins set it, and the card isn’t kept`, async () => {
          const x = await acme();
          const o = await x.owedPage();
          expect((await (how === 'member' ? x.post(x.alice, `/members/${x.bob.id}/role`, { role: 'member' }) : x.post(x.alice, `/members/${x.bob.id}/suspend`, { suspended: true }))).status).toBe(200);
          const people = await x.people();
          await x.h.pay(o); await x.h.work();
          expect(await x.people()).toEqual(people);
          expect(!!(await x.h.ctx.repo.teamMemberStates.get(`${x.team}:${x.bob.id}`))?.suspendedAt).toBe(how === 'suspended');
          expect(await sub(x.h)).toMatchObject({ status: 'active', recurringToken: null });
          expect(x.h.payments.refunds).toEqual([]);
        });
      }

      it('a team its owner deleted meanwhile stays deleted, also when the owner is who pays', async () => {
        for (const who of ['bob', 'alice'] as const) {
          const x = await acme();
          const o = await x.owedPage(x[who]);
          const { purgeAt } = (await x.post(x.alice, '/archive')).json;
          await x.h.work();
          const before = await was(x);
          await x.h.pay(o); await x.h.work(); await x.h.ctx.alerts.settled();
          await back(x, o, before, 'gone');
          expect((await x.h.ctx.repo.teamSpaces.get(x.team))!.purgeAt).toBe(purgeAt);
          expect(await computer(x.h)).toMatchObject({ state: 'export-only', exportUntil: purgeAt });
        }
      });

      it('a team that is gone for good stays gone', async () => {
        const x = await acme();
        await x.end();
        await x.post(x.alice, '/archive');
        const o = (await x.post(x.alice, '/restore')).json.sessionId;
        const { purgeAt } = (await x.h.ctx.repo.teamSpaces.get(x.team))!;
        x.h.advance(purgeAt! - x.h.now() + MINUTE);
        await x.h.services.workspaces.runPurge(x.team);
        const before = await was(x);
        await x.h.pay(o); await x.h.work(); await x.h.ctx.alerts.settled();
        await back(x, o, before, 'gone');
        expect((await x.h.ctx.repo.teams.get(x.team))!.deletedAt).not.toBeNull();
      });

      it('a team deleted after its plan was begun again and before that was finished stays deleted', async () => {
        const x = await acme();
        const o = await x.owedPage();
        const ensure = x.h.services.computers.ensure.bind(x.h.services.computers);
        x.h.services.computers.ensure = async () => { throw new Error('the process died'); };
        const w = x.h.payments.webhookFor(o);
        const deliver = () => x.h.app.request('/v1/webhooks/edfapay', { method: 'POST', headers: w.headers, body: w.body });
        await deliver();
        x.h.services.computers.ensure = ensure;
        await x.post(x.alice, '/archive');
        x.h.advance(5 * MINUTE);
        expect((await deliver()).status).toBe(200);
        await round(x.h, HOUR);
        expect((await sub(x.h)).status).toBe('cancelled');
        expect((await x.h.ctx.repo.teamSpaces.get(x.team))!.archivedAt).not.toBeNull();
        expect((await computer(x.h)).state).toBe('export-only');
        expect((await order(x.h, o)).status).toBe('approved');
      });

      it('a team brought back from its archive comes back whole', async () => {
        const x = await acme();
        const people = await x.people();
        await x.post(x.alice, '/archive'); await x.h.work();
        x.h.advance(DAY);
        const { sessionId } = (await x.post(x.alice, '/restore')).json;
        await x.h.pay(sessionId); await x.h.work();
        expect(await x.people()).toEqual(people);
        expect(await sub(x.h)).toMatchObject({ status: 'active', recurringToken: `tok_${sessionId}` });
        expect((await x.h.ctx.repo.teamSpaces.get(x.team))!.archivedAt).toBeNull();
        expect((await computer(x.h)).state).toBe('running');
        expect(x.h.payments.refunds).toEqual([]);
      });

      it('who makes a new team by paying is its admin, once, and also when that is done again', async () => {
        const x = await acme();
        const cara = await person(x.h, 'cara@example.com');
        const co = await x.h.call('POST', '/v1/billing/checkout', { token: cara.token, body: { plan: 'team', interval: 'monthly', members: 3, teamName: 'Cara’s' } });
        const ensure = x.h.services.computers.ensure.bind(x.h.services.computers);
        x.h.services.computers.ensure = async () => { throw new Error('the process died'); };
        const w = x.h.payments.webhookFor(co.json.sessionId);
        const deliver = () => x.h.app.request('/v1/webhooks/edfapay', { method: 'POST', headers: w.headers, body: w.body });
        await deliver();
        x.h.services.computers.ensure = ensure;
        x.h.advance(5 * MINUTE);
        for (let i = 0; i < 2; i++) expect((await deliver()).status).toBe(200);
        await x.h.work();
        const mine = await x.h.ctx.repo.teamMembers.find({ accountId: cara.id });
        expect(mine.map((m) => m.role)).toEqual(['admin']);
        expect(await x.h.ctx.repo.teams.count({ name: 'Cara’s' })).toBe(1);
        expect((await x.h.call('GET', `/v1/teams/${mine[0]!.teamId}`, { token: cara.token })).json).toMatchObject({ status: 'active', canManage: true, owner: true });
      });

      it('the page they come back to says that the money goes back, in the app and in the browser, in both languages', async () => {
        const x = await acme();
        const o = await x.owedPage();
        await x.post(x.alice, `/members/${x.bob.id}/remove`);
        await x.h.pay(o);
        for (const [q, words] of [['', 'We’re refunding this payment'], ['&to=web', 'We’re refunding this payment'], ['&to=web&lang=ar', 'نعيد إليك هذه الدفعة']] as const) {
          const r = await x.h.app.request(`/checkout/return?order=${o}&status=success${q}`, { headers: { 'accept-language': 'en' } });
          expect(r.status).toBe(200);
          const page = await r.text();
          expect(page).toContain(words);
          expect(page).not.toMatch(/setting up your cloud computer|نجهّز كمبيوترك/);
        }
      });
    });

    /* --------------------------------------------------- a team's plan started again */

    describe('a team’s plan that ended', () => {
      it('is started again by an admin: the same team, computer and files, for everyone on it', async () => {
        const x = await acme();
        const [people, box] = [await x.people(), (await computer(x.h)).providerId];
        await x.end();
        expect((await computer(x.h)).state).toBe('export-only');
        for (const who of [x.alice, x.bob]) expect((await x.h.call('GET', `/v1/teams/${x.team}`, { token: who.token })).json).toMatchObject({ status: 'ended', startAgain: true });
        await x.h.ctx.repo.teamInvites.insert({ id: 'inv-1', teamId: x.team, email: 'z@example.com', role: 'member', status: 'open', invitedBy: 'alice@example.com', since: x.h.now(), expiresAt: x.h.now() + 40 * DAY, tokenHash: 'h1' } as never);
        await x.set({ seats: 3 });
        const r = await x.post(x.bob, '/billing/start-again');
        expect(r.status, JSON.stringify(r.json)).toBe(200);
        expect(r.json.checkoutUrl).toMatch(/^https?:/);
        const p = await order(x.h, r.json.sessionId);
        expect(p).toMatchObject({ accountId: x.bob.id, meta: { teamId: x.team, plan: 'business', interval: 'monthly', members: 4, teamName: 'Acme' } });
        await x.h.pay(p.id); await x.h.work();
        expect(await sub(x.h)).toMatchObject({ status: 'active', seats: 4, recurringToken: `tok_${p.id}`, endedAt: null, cancelAtPeriodEnd: false });
        expect(await computer(x.h)).toMatchObject({ state: 'running', providerId: box });
        expect(await x.people()).toEqual(people);
        const t = (await x.h.call('GET', `/v1/teams/${x.team}`, { token: x.bob.token })).json;
        expect(t.status).toBe('active');
        expect(t.startAgain).toBeUndefined();
        await round(x.h, 30 * DAY + MINUTE);
        expect(x.h.payments.charges).toEqual([expect.objectContaining({ recurringToken: `tok_${p.id}` })]);
      });

      it('after its files are gone, it starts with a new computer', async () => {
        const x = await acme();
        const box = (await computer(x.h)).providerId;
        await x.end();
        await tick(x.h, 60 * DAY + HOUR);
        expect((await computer(x.h)).state).toBe('deleted');
        // (signed in again: two months went by)
        const r = await x.post(await person(x.h, x.alice.email), '/billing/start-again');
        expect(r.status, JSON.stringify(r.json)).toBe(200);
        await x.h.pay(r.json.sessionId); await x.h.work();
        const c = await computer(x.h);
        expect(c.state).toBe('running');
        expect(c.providerId).not.toBe(box);
      });

      it('only an acting admin may: not a member, a suspended admin, someone who isn’t on the team, or for a plan that goes on or a deleted team', async () => {
        const x = await acme();
        const eve = await person(x.h, 'eve@example.com');
        expect((await x.post(x.alice, '/billing/start-again')).status).toBe(409);
        expect((await x.h.call('GET', `/v1/teams/${x.team}`, { token: x.alice.token })).json.startAgain).toBeUndefined();
        await x.post(x.alice, `/members/${x.bob.id}/suspend`, { suspended: true });
        await x.end();
        const orders = await x.h.ctx.repo.payments.count({});
        for (const [who, status] of [[x.dan, 403], [x.bob, 403], [eve, 404]] as const) {
          expect((await x.post(who, '/billing/start-again')).status).toBe(status);
          expect((await x.h.call('GET', `/v1/teams/${x.team}`, { token: who.token })).json.startAgain).toBeUndefined();
        }
        await x.post(x.alice, '/archive');
        expect((await x.post(x.alice, '/billing/start-again')).status).toBe(409);
        expect((await x.h.call('GET', `/v1/teams/${x.team}`, { token: x.alice.token })).json.startAgain).toBeUndefined();
        expect(await x.h.ctx.repo.payments.count({})).toBe(orders);
      });

      it('two admins pay for it at once: one plan, and the second payment is told to be refunded', async () => {
        const x = await acme();
        await x.end();
        const [a, b] = [(await x.post(x.alice, '/billing/start-again')).json.sessionId, (await x.post(x.bob, '/billing/start-again')).json.sessionId];
        await x.h.pay(a); await x.h.pay(b); await x.h.work(); await x.h.ctx.alerts.settled();
        expect(await sub(x.h)).toMatchObject({ status: 'active', recurringToken: `tok_${a}` });
        expect((await alerts(x.h)).find((q) => q.id === 'payment:unapplied')!.items.map((i) => i.key)).toEqual([b]);
      });

      it('the team’s page has the button for its admins, in both languages, and pays through the ordinary checkout', async () => {
        const x = await acme();
        const cookie = async (who: Person) => `__Host-labib_web=${(await x.h.services.auth.createSession((await x.h.ctx.repo.accounts.get(who.id))!, { name: 'Web', platform: 'web' })).token}`;
        const [alice, dan] = [await cookie(x.alice), await cookie(x.dan)];
        const see = async (c: string, l = 'en') => (await x.h.app.request(`/account/teams/${x.team}?lang=${l}`, { headers: { cookie: c } })).text();
        const press = (c: string, what: string) => x.h.app.request(`/account/teams/${x.team}/subscription`, { method: 'POST', headers: { cookie: c, 'sec-fetch-site': 'same-origin', 'content-type': 'application/x-www-form-urlencoded' }, body: `do=${what}` });
        expect(await see(alice)).not.toContain('Start the plan again');
        await x.end();
        const until = (l: 'en' | 'ar') => new Intl.DateTimeFormat(l === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { dateStyle: 'long', timeZone: 'Asia/Riyadh' }).format(kept!);
        const kept = (await computer(x.h)).exportUntil;
        const page = await see(alice);
        expect(page).toContain('value="again"');
        expect(page).toContain(`We keep its agents and files until ${until('en')}, then delete them.`);
        expect(page).toContain('SAR 599 a month');
        expect(page).not.toMatch(/Renews on|Cancel renewal/);
        expect(await see(alice, 'ar')).toContain('شغّل الباقة من جديد');
        const member = await see(dan);
        expect(member).not.toContain('value="again"');
        expect((await press(dan, 'again')).status).toBe(403);
        const r = await press(alice, 'again');
        expect(r.status).toBe(200);
        const o = (await x.h.ctx.repo.payments.find({ status: 'pending' }))[0]!;
        expect(o.meta).toMatchObject({ teamId: x.team, plan: 'business', members: 5 });
        await x.h.pay(o.id); await x.h.work();
        expect((await sub(x.h)).status).toBe('active');
        expect(await see(alice)).not.toContain('value="again"');
      });
    });

    /* ------------------------------------------- an ended plan's computer is stopped */

    describe('a plan’s end, when the server stops in the middle', () => {
      const ways: [string, 'expired' | 'on_hold', 'export-only' | 'on-hold', (x: Acme) => Promise<void>][] = [
        ['cancelled', 'expired', 'export-only', async (x) => { await x.set({ cancelAtPeriodEnd: true }); }],
        ['not paid', 'on_hold', 'on-hold', async (x) => { await x.set({ status: 'past_due', pastDueEndsAt: (await sub(x.h)).periodEnd + MINUTE, recurringToken: null }); }],
      ];
      for (const [how, status, state, before] of ways) {
        it(`${how}: at any write, the next rounds stop the computer, and it is deleted after its days`, async () => {
          const run = async (crashAt: number) => {
            const x = await acme();
            await before(x);
            x.h.advance((await sub(x.h)).periodEnd - x.h.now() + 2 * MINUTE);
            const m = mortal(x.h, crashAt);
            await x.h.services.billing.runRenewals().catch(() => undefined);
            m.undo();
            for (let i = 0; i < 3; i++) await round(x.h, 10 * MINUTE);
            expect((await sub(x.h)).status).toBe(status);
            const c = await computer(x.h);
            expect(c.state).toBe(state);
            expect(x.h.compute.boxes.size).toBe(1);
            expect(Math.abs(c.exportUntil! - x.h.now() - 60 * DAY)).toBeLessThan(HOUR);
            expect(await x.h.ctx.repo.jobs.count({ key: `delete:${c.id}`, status: 'queued' })).toBe(1);
            await tick(x.h, 60 * DAY + HOUR);
            expect(x.h.compute.boxes.size).toBe(0);
            return m.writes();
          };
          const writes = await run(-1);
          expect(writes).toBeGreaterThan(3);
          for (let i = 1; i <= writes; i++) await run(i);
        }, 120_000);
      }

      const left = async (x: Acme, patch: Partial<SubscriptionRow> = {}) => { await x.set({ status: 'expired', endedAt: x.h.now(), ...patch }); };
      it('one whose stop still waits is left to it, and the day of its deletion stays', async () => {
        const x = await acme();
        await left(x);
        await x.h.services.billing.runRenewals();
        const c = await computer(x.h);
        expect(c.state).toBe('running');
        x.h.advance(20 * MINUTE);
        await x.h.services.billing.runRenewals();
        expect((await computer(x.h)).exportUntil).toBe(c.exportUntil);
        expect(await x.h.ctx.repo.jobs.count({ kind: 'computer.stop' })).toBe(1);
      });

      it('leaves alone a free plan, a plan bought again, a deleted team, and an account that is being deleted', async () => {
        const quiet = async (x: Acme) => {
          const c = await computer(x.h);
          await round(x.h, 10 * MINUTE); await round(x.h, 10 * MINUTE);
          expect(await computer(x.h)).toMatchObject({ state: c.state, exportUntil: c.exportUntil });
          expect(await x.h.ctx.repo.jobs.count({ kind: 'computer.stop', status: 'queued' })).toBe(0);
        };
        const free = await acme();
        await free.set({ free: { by: 'owner@example.com', at: free.h.now(), until: null }, recurringToken: null });
        await quiet(free);
        const again = await acme();
        await again.end();
        await again.h.pay((await again.post(again.alice, '/billing/start-again')).json.sessionId); await again.h.work();
        expect((await computer(again.h)).state).toBe('running');
        await quiet(again);
        // deleted by its owner: kept for its six months, also when its plan had ended before
        const deleted = await acme();
        await deleted.end(); await deleted.post(deleted.alice, '/archive'); await deleted.h.work();
        await quiet(deleted);
        await deleted.h.ctx.repo.computers.update((await computer(deleted.h)).id, { state: 'running' });
        await quiet(deleted);
        const leaver = await acme();
        await left(leaver);
        await leaver.h.ctx.repo.accounts.update(leaver.alice.id, { deletedAt: leaver.h.now() });
        await quiet(leaver);
      });
    });

    /* ----------------------------------------------------- the admins who are left */

    describe('the card that pays for a team goes with its person', () => {
      const ways: [string, string, string, (x: Acme) => Promise<unknown>][] = [
        ['who takes it off', 'The person whose card paid for the plan took it off.', 'كانت الباقة تُدفع ببطاقة أزالها صاحبها', (x) => x.h.services.billing.takeCardOff(x.alice.id, x.team)],
        ['who leaves', 'someone who is no longer on the team', 'شخص لم يعد في الفريق', (x) => x.post(x.alice, '/leave')],
        ['who is removed', 'someone who is no longer on the team', 'شخص لم يعد في الفريق', (x) => x.post(x.bob, `/members/${x.alice.id}/remove`)],
      ];
      for (const [who, en, ar, go] of ways) {
        it(`${who}: each admin who is left is told once why, and its person isn’t`, async () => {
          for (const l of ['en', 'ar'] as const) {
            const x = await acme();
            const cara = await person(x.h, 'cara@example.com', l);
            await x.h.ctx.repo.teamMembers.insert({ id: `${x.team}:${cara.id}`, teamId: x.team, accountId: cara.id, role: 'admin', since: x.h.now() });
            const { periodEnd } = await sub(x.h);
            await go(x); await x.h.work(); await round(x.h, HOUR);
            await x.h.services.billing.takeCardOff(x.alice.id, x.team); await round(x.h, HOUR);
            expect((await sub(x.h)).recurringToken).toBeNull();
            expect(to(x.mail)).toEqual(['bob@example.com', 'cara@example.com']);
            const text = mails(x.mail, 'cardOff').find((m) => m.to === cara.email)!.text;
            expect(text).toContain(l === 'en' ? en : ar);
            expect(text).toContain(l === 'en' ? `The plan is paid until ${mailDate(periodEnd, 'en')} and can’t renew by itself.` : mailDate(periodEnd, 'ar'));
            expect(text).not.toMatch(/access to the team has changed|تغيّرت صلاحياته/);
          }
        });

        it(`${who}: nobody is told while the renewal is cancelled, once another card is saved, or when it wasn’t their card`, async () => {
          const cancelled = await acme();
          await cancelled.set({ cancelAtPeriodEnd: true });
          await go(cancelled); await cancelled.h.work(); await round(cancelled.h, HOUR);
          expect(to(cancelled.mail)).toEqual([]);
          const other = await acme();
          await go(other); await other.set({ recurringToken: 'tok-new' }); await other.h.work();
          expect(to(other.mail)).toEqual([]);
          const his = await acme();
          await his.h.pay(await his.owedPage()); await his.h.work();
          his.mail.sent.length = 0;
          await go(his); await his.h.work(); await round(his.h, HOUR);
          expect((await sub(his.h)).recurringToken).not.toBeNull();
          expect(to(his.mail)).toEqual([]);
        });
      }

      it('the server stops at any write while they are removed: done again, it is finished with one email each', async () => {
        const run = async (crashAt: number) => {
          const x = await acme();
          const m = mortal(x.h, crashAt);
          await x.post(x.bob, `/members/${x.alice.id}/remove`).catch(() => undefined);
          m.undo();
          if (!(await x.h.ctx.repo.teamMembers.get(`${x.team}:${x.alice.id}`))) expect((await sub(x.h)).recurringToken).toBeNull();
          await x.h.work(); x.h.advance(HOUR); await x.h.work();
          expect((await x.post(x.bob, `/members/${x.alice.id}/remove`)).status).toBe(200);
          await x.h.work(); await round(x.h, HOUR);
          expect((await sub(x.h)).recurringToken).toBeNull();
          expect(to(x.mail)).toEqual(['bob@example.com']);
          return m.writes();
        };
        const writes = await run(-1);
        expect(writes).toBeGreaterThan(3);
        for (let i = 1; i <= writes; i++) await run(i);
      }, 120_000);

      it('who deletes their account: the admins who are left are told then', async () => {
        const x = await acme();
        await x.h.ctx.repo.accountDeletions.insert({ id: x.alice.id, askedAt: x.h.now(), deleteAt: x.h.now(), by: 'person', unproved: false, status: 'waiting', stopped: [], startedAt: null, doneAt: null });
        x.h.advance(MINUTE);
        expect(await x.h.services.deletion.run(x.alice.id)).toBeNull();
        await x.h.work(); await round(x.h, HOUR);
        expect((await sub(x.h)).recurringToken).toBeNull();
        expect(await x.people()).toEqual([[x.bob.id, 'admin'], [x.dan.id, 'member']]);
        expect(to(x.mail)).toEqual(['bob@example.com']);
        expect(mails(x.mail, 'cardOff')[0]!.text).toContain('someone who is no longer on the team');
      });
    });

    /* ------------------------------------------------------------- one email, not two */

    describe('a refund that ends the plan', () => {
      const kept = (m: DevKeptMailer) => m.sent.filter((x) => x.key.startsWith('kept'));
      it('is told in one email, and the reminders before the deletion come as ever', async () => {
        const x = await acme();
        await x.h.services.billing.refund(x.first); await x.h.work();
        for (let i = 0; i < 3; i++) await tick(x.h, 10 * MINUTE);
        expect((await computer(x.h)).state).toBe('export-only');
        expect(mails(x.mail, 'refund').map((m) => m.to)).toEqual(['alice@example.com']);
        expect(mails(x.mail, 'refund')[0]!.text).toContain(`until ${mailDate((await computer(x.h)).exportUntil!, 'en')}, then delete them`);
        expect(kept(x.mail)).toEqual([]);
        for (let d = 1; d <= 61; d++) { await tick(x.h, DAY); await tick(x.h, MINUTE); }
        expect(kept(x.mail).map((m) => m.to)).toEqual(Array(3).fill('alice@example.com'));
        expect(kept(x.mail)[0]!.subject).toMatch(/30 days/);
      });

      it('someone else’s refund doesn’t keep the email from the team’s owner, nor a refund that went to nobody', async () => {
        const x = await acme();
        const o = await x.owedPage();
        await x.h.pay(o); await x.h.work();
        x.mail.sent.length = 0;
        await x.h.services.billing.refund(o); await x.h.work();
        for (let i = 0; i < 3; i++) await tick(x.h, 10 * MINUTE);
        expect(mails(x.mail, 'refund').map((m) => m.to)).toEqual(['bob@example.com']);
        expect(kept(x.mail).map((m) => m.to)).toEqual(['alice@example.com']);
      });

      it('a plan that ends in the ordinary way has its email, also after an earlier plan was refunded', async () => {
        const x = await acme();
        await x.h.services.billing.refund(x.first); await x.h.work(); await tick(x.h, HOUR);
        await x.h.pay((await x.post(x.alice, '/billing/start-again')).json.sessionId); await x.h.work();
        await x.end(); await tick(x.h, MINUTE); await tick(x.h, MINUTE);
        expect(kept(x.mail).map((m) => m.to)).toEqual(['alice@example.com']);
      });
    });
  });
}

/**
 * What the billing must never get wrong when something stops halfway or somebody's place changes: money that goes back
 * goes once, a list that can't be read is told, closed sign-ups don't lock customers out, and whoever's card pays can
 * always take it off. In memory, and on Postgres when DATABASE_URL is set.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { DevKeptMailer } from '../src/adapters/messaging';
import { refundCommand } from '../src/admin/refund';
import { memoryRepo, pgRepo, type Repo } from '../src/db/repo';
import type { PaymentRow, SubscriptionRow } from '../src/db/tables';
import { BILLING_WORDS, CHANGE_WORDS } from '../src/services/billing';
import { DAY, MINUTE } from '../src/util';
import { harness, pgSchemaUrl, type Harness } from './helpers';

const HOUR = 60 * MINUTE;
const repos: Repo[] = [];
afterAll(async () => { for (const r of repos) await r.close(); });

for (const [name, make] of [['memory', async () => memoryRepo()], ...(process.env.DATABASE_URL ? [['postgres', async () => { const r = await pgRepo((await pgSchemaUrl())!); repos.push(r); return r; }] as const] : [])] as [string, () => Promise<Repo>][]) {
  describe(`billing safety (${name})`, () => {
    async function start(env: Record<string, string> = {}, repo?: Repo) {
      const mail = new DevKeptMailer();
      const h = await harness(env, repo ?? (await make()), { keptMailer: mail });
      return { h, mail };
    }
    const id = async (h: Harness, email: string) => (await h.ctx.repo.accounts.one({ email }))!.id;
    const order = async (h: Harness, o: string): Promise<PaymentRow> => (await h.ctx.repo.payments.get(o))!;
    const page = async (h: Harness, token: string, body: Record<string, unknown> = { plan: 'starter', interval: 'monthly' }) => {
      const r = await h.call('POST', '/v1/billing/checkout', { token, body });
      expect(r.status, JSON.stringify(r.json)).toBe(200);
      return r.json.sessionId as string;
    };
    const round = async (h: Harness, ms = 0) => { h.advance(ms); await h.services.billing.runRenewals(); await h.work(); await h.ctx.alerts.settled(); };
    const open = async (h: Harness) => { await h.ctx.alerts.settled(); return (await h.ctx.repo.alerts.find({ closedAt: null })).filter((a) => a.clearSince === null); };
    const mails = (m: DevKeptMailer, kind: string) => m.sent.filter((x) => x.key.startsWith(`plan-${kind}-`));

    /* ----------------------------------------------------------- money that goes back */

    describe('a payment that has to go back', () => {
      /** a page paid after its person asked for deletion; `deliver` is its webhook */
      async function late() {
        const { h, mail } = await start();
        const token = await h.signIn('you@example.com');
        const account = await id(h, 'you@example.com');
        const o = await page(h, token);
        await h.ctx.repo.accountDeletions.insert({ id: account, askedAt: h.now(), deleteAt: h.now() + 14 * DAY, by: 'person', unproved: false, status: 'waiting', stopped: [], startedAt: null, doneAt: null });
        const w = h.payments.webhookFor(o);
        const deliver = () => Promise.resolve(h.app.request('/v1/webhooks/edfapay', { method: 'POST', headers: w.headers, body: w.body })).then((r) => r.status);
        return { h, mail, o, deliver };
      }
      const settled = async (h: Harness, o: string) => {
        const p = await order(h, o);
        expect(p).toMatchObject({ status: 'approved', meta: { refund: { amountHalalas: p.amount } } });
        expect(p.refundDue ?? null).toBeNull();
        expect(p.meta.refunding).toBeUndefined();
        expect(h.payments.refunds).toEqual([{ transactionId: p.providerTxnId, amountHalalas: p.amount }]);
        expect(await h.ctx.repo.subscriptions.count({})).toBe(0);
      };

      it('goes once, is told once, and the same webhook again changes nothing', async () => {
        const { h, mail, o, deliver } = await late();
        for (let i = 0; i < 3; i++) expect(await deliver()).toBe(200);
        await round(h); await round(h, HOUR); await round(h, DAY);
        await settled(h, o);
        expect(mails(mail, 'refund')).toHaveLength(1);
        expect(h.logs.filter((l) => l.startsWith('ALERT [payment:leaving] open'))).toHaveLength(1);
      });

      it('stopped at any write, the rounds end it: never lost, never sent twice, with nothing for the owner to do', async () => {
        const run = async (crashAt: number) => {
          const { h, mail, o, deliver } = await late();
          let n = 0, dead = false;
          const die = () => { if (dead) throw new Error('the process died'); n += 1; if (n === crashAt) { dead = true; throw new Error('the process died'); } };
          const undo: (() => void)[] = [];
          // (from the crash on nothing this process does arrives anywhere)
          for (const target of [...Object.values(h.ctx.repo), h.ctx.repo] as Record<string, unknown>[]) {
            for (const m of ['insert', 'update', 'delete', 'deleteWhere', 'changePayment', 'changeBilling', 'changeAlert', 'beat']) {
              const f = target?.[m];
              if (typeof f !== 'function') continue;
              target[m] = async (...a: unknown[]) => { die(); return (f as (...x: unknown[]) => unknown).apply(target, a); };
              undo.push(() => { target[m] = f; });
            }
          }
          await deliver();
          await h.ctx.alerts.settled();
          for (const f of undo) f();
          // another process goes on; the gateway sends its webhook again
          h.advance(5 * MINUTE);
          expect(await deliver()).toBe(200);
          for (let i = 0; i < 3; i++) await round(h, 10 * MINUTE);
          await settled(h, o);
          expect(mails(mail, 'refund')).toHaveLength(1);
          // a refund that went was found in the list, and one that never went to the gateway went by itself
          expect(h.logs.some((l) => l.startsWith('ALERT [billing.refund]'))).toBe(false);
          return n;
        };
        const writes = await run(-1);
        expect(writes).toBeGreaterThan(5);
        for (let i = 1; i <= writes; i++) await run(i);
      }, 60_000);

      it('stopped after it was written down and before the gateway is asked: the next round sends it, not two of them', async () => {
        const { h, o, deliver } = await late();
        const b = h.services.billing as unknown as { sendRefund: unknown };
        const real = b.sendRefund;
        b.sendRefund = async () => { throw new Error('the process died'); };
        await deliver();
        b.sendRefund = real;
        expect(await order(h, o)).toMatchObject({ status: 'approved', meta: { leaving: true } });
        expect(h.payments.refunds).toEqual([]);
        h.advance(10 * MINUTE);
        await Promise.all([h.services.billing.runRenewals(), h.services.billing.runRenewals(), deliver()]);
        await round(h, 10 * MINUTE);
        await settled(h, o);
        expect((await open(h)).map((a) => a.id)).toEqual(['payment:leaving']);
      });

      it('made, and its answer lost: found in the gateway’s list, and never asked for again', async () => {
        const { h, mail, o, deliver } = await late();
        h.payments.refundFails = 'lost';
        await deliver();
        expect((await order(h, o)).meta).toMatchObject({ refunding: { amountHalalas: 8_900 } });
        h.payments.refundFails = null;
        await round(h, 5 * MINUTE);
        await settled(h, o);
        await h.work();
        expect(mails(mail, 'refund')).toHaveLength(1);
        expect(h.logs.some((l) => l.startsWith('ALERT [billing.refund]'))).toBe(false);
      });

      it('no answer, and not in the list: told after an hour, not asked for again before the owner looked', async () => {
        const { h, o, deliver } = await late();
        h.payments.refundFails = 'unknown';
        await deliver();
        h.payments.refundFails = null;
        await expect(refundCommand(h.services, [o, 'again'])).rejects.toThrow(/a moment ago/);
        await round(h, 30 * MINUTE);
        expect(await open(h)).toEqual([]);
        for (let i = 0; i < 12; i++) await round(h, 10 * MINUTE);
        expect(h.payments.refunds).toEqual([]);
        const [a] = await open(h);
        expect(a).toMatchObject({ id: 'billing.refund', items: [{ key: o }] });
        expect(a!.items[0]!.text).toContain(`refund ${o} again`);
        expect(h.logs.filter((l) => l.startsWith('ALERT [billing.refund] open'))).toHaveLength(1);
        // by habit, the command alone isn't enough
        await expect(refundCommand(h.services, [o])).rejects.toThrow(/asked for already/);
        const said = await Promise.allSettled([refundCommand(h.services, [o, 'again']), refundCommand(h.services, [o, 'again'])]);
        expect(said.filter((s) => s.status === 'fulfilled')).toHaveLength(1);
        await round(h, 10 * MINUTE);
        await settled(h, o);
        expect((await open(h)).filter((x) => x.id === 'billing.refund')).toEqual([]);
      });

      it('the gateway out of reach: sent again by itself, with nothing for the owner to do', async () => {
        const { h, o, deliver } = await late();
        h.payments.refundFails = 'unsent';
        await deliver();
        await round(h, 10 * MINUTE); await round(h, 10 * MINUTE);
        expect((await order(h, o)).meta.refunding).toBeUndefined();
        h.payments.refundFails = null;
        await round(h, 10 * MINUTE);
        await settled(h, o);
        expect(h.logs.some((l) => l.startsWith('ALERT [billing.refund]'))).toBe(false);
      });

      it('refused: told in the next round, not tried again by itself, and done once the owner says so', async () => {
        const { h, mail, o, deliver } = await late();
        h.payments.refundFails = 'refused';
        await deliver();
        h.payments.refundFails = null;
        for (let i = 0; i < 6; i++) await round(h, 10 * MINUTE);
        expect(h.payments.refunds).toEqual([]);
        expect((await open(h))[0]).toMatchObject({ id: 'billing.refund', items: [{ key: o, text: expect.stringContaining(`refund ${o} done`) }] });
        expect(await refundCommand(h.services, [o, 'done'])).toMatch(/^written down as refunded: 8900 halalas/);
        await expect(refundCommand(h.services, [o])).rejects.toThrow(/refunded already/);
        await round(h, 10 * MINUTE);
        expect((await open(h)).filter((x) => x.id === 'billing.refund')).toEqual([]);
        expect(h.payments.refunds).toEqual([]);
        expect(mails(mail, 'refund')).toHaveLength(1);
      });
    });

    describe('the operator’s refund', () => {
      async function customer() {
        const { h, mail } = await start();
        const token = await h.signIn('you@example.com');
        const o = await page(h, token);
        await h.pay(o); await h.work();
        return { h, mail, o };
      }

      it('two at the same moment: one goes', async () => {
        const { h, o } = await customer();
        const said = await Promise.allSettled([refundCommand(h.services, [o]), refundCommand(h.services, [o]), refundCommand(h.services, [o, '500'])]);
        expect(said.filter((s) => s.status === 'fulfilled')).toHaveLength(1);
        expect(h.payments.refunds).toHaveLength(1);
        expect((await order(h, o)).refundDue ?? null).toBeNull();
      });

      it('refused or never sent: nothing is owed, and it can be asked for again', async () => {
        const { h, o } = await customer();
        for (const how of ['refused', 'unsent'] as const) {
          h.payments.refundFails = how;
          await expect(refundCommand(h.services, [o])).rejects.toThrow();
          expect((await order(h, o)).meta.refunding).toBeUndefined();
          expect((await order(h, o)).refundDue ?? null).toBeNull();
        }
        h.payments.refundFails = null;
        await round(h, 2 * HOUR);
        expect(h.payments.refunds).toEqual([]);
        expect(await refundCommand(h.services, [o])).toMatch(/^refunded 8900 halalas/);
      });

      it('part of it, made with its answer lost: the round finds it and writes down the part', async () => {
        const { h, mail, o } = await customer();
        h.payments.refundFails = 'lost';
        await expect(refundCommand(h.services, [o, '500'])).rejects.toThrow(/no answer/);
        await round(h, 5 * MINUTE);
        expect((await order(h, o)).meta.refund).toMatchObject({ amountHalalas: 500 });
        expect(h.payments.refunds).toHaveLength(1);
        await h.work();
        expect(mails(mail, 'refund')).toHaveLength(1);
      });

      it('stopped before it was told: the email still goes, once', async () => {
        const { h, mail, o } = await customer();
        const news = (h.services.billing as unknown as { news: { refunded: unknown } }).news;
        const real = news.refunded;
        news.refunded = async () => { throw new Error('the process died'); };
        await expect(refundCommand(h.services, [o])).rejects.toThrow(/died/);
        news.refunded = real;
        await round(h, 5 * MINUTE); await round(h, 5 * MINUTE);
        expect(mails(mail, 'refund')).toHaveLength(1);
        expect(h.payments.refunds).toHaveLength(1);
        expect((await order(h, o)).refundDue ?? null).toBeNull();
      });
    });

    /* ----------------------------------------------------------------- the list */

    it('a list that can’t be read for an hour is told once, and is over by itself when it works again', async () => {
      const { h } = await start();
      const token = await h.signIn('you@example.com');
      await page(h, token);
      const minutes = async (n: number) => { for (let i = 0; i < n; i++) { h.advance(MINUTE); await h.worker.watch.tick(); await h.ctx.alerts.settled(); } };
      const told = (kind: string) => h.logs.filter((l) => l.startsWith(`ALERT [billing.list] ${kind}`)).length;
      h.payments.listDown = true;
      await round(h, 15 * MINUTE);
      await minutes(50);
      expect(told('open')).toBe(0);
      await minutes(60);
      expect([told('open'), told('more'), told('reminder')]).toEqual([1, 0, 0]);
      // asked again every ten minutes at most
      expect(h.payments.asked.length).toBeLessThanOrEqual(13);
      h.payments.listDown = false;
      await minutes(25);
      expect(told('over')).toBe(1);
      const asked = h.payments.asked.length;
      await minutes(30);
      expect(h.payments.asked).toHaveLength(asked);
      expect(told('open')).toBe(1);
      // one bad answer alone is no news
      h.payments.listDown = true;
      await round(h, 40 * MINUTE);
      h.payments.listDown = false;
      await minutes(90);
      expect(told('open')).toBe(1);
    });

    /* ------------------------------------------------------------ closed sign-ups */

    describe('with sign-ups closed', () => {
      /** the same database behind a server that takes nobody new */
      async function closed() {
        const { h } = await start();
        const c = await start({ SIGNUPS_OPEN: '0' }, h.ctx.repo);
        return { h, c: c.h };
      }
      const buy = (h: Harness, token: string, body: Record<string, unknown> = { plan: 'starter', interval: 'monthly' }) => h.call('POST', '/v1/billing/checkout', { token, body });
      const isOpen = async (h: Harness, token: string) => (await h.call('GET', '/v1/account', { token })).json.signupsOpen as boolean;

      it('someone who has a plan of their own starts a new team, from the plans and as a workspace', async () => {
        const { h, c } = await closed();
        const token = await h.signIn('you@example.com');
        await h.pay(await page(h, token)); await h.work();
        const bought = await buy(c, token, { plan: 'team', interval: 'monthly', members: 3, teamName: 'Acme' });
        expect(bought.status, JSON.stringify(bought.json)).toBe(200);
        const made = await c.call('POST', '/v1/workspaces/team', { token, body: { name: 'Najd', mark: { colour: 1, pattern: 1 } } });
        expect(made.json, JSON.stringify(made.json)).toMatchObject({ status: 'checkout' });
        for (const o of [bought.json.sessionId, made.json.sessionId]) expect((await c.pay(o)).status).toBe(200);
        expect((await h.ctx.repo.teams.find({})).map((t) => t.name).sort()).toEqual(['Acme', 'Najd']);
        expect(await h.ctx.repo.subscriptions.count({ ownerKind: 'team', status: 'active' })).toBe(2);
        // and so does one whose plan has ended; someone new still doesn't
        const sub = (await h.ctx.repo.subscriptions.one({ ownerKind: 'account' }))!;
        await h.ctx.repo.subscriptions.update(sub.id, { status: 'expired' });
        expect((await buy(c, token, { plan: 'team', interval: 'monthly', members: 3, teamName: 'Third' })).status).toBe(200);
        expect((await buy(c, await h.signIn('new@example.com'), { plan: 'team', interval: 'monthly', members: 3, teamName: 'No' })).json.error.code).toBe('signups_closed');
      });

      it('someone who never had a plan is refused, also when they left a payment page or are on a team', async () => {
        const { h, c } = await closed();
        const token = await h.signIn('new@example.com');
        await page(h, token);
        const boss = await h.signIn('boss@example.com');
        await h.pay(await page(h, boss, { plan: 'team', interval: 'monthly', members: 3, teamName: 'Acme' })); await h.work();
        const t = (await h.ctx.repo.teams.find({}))[0]!;
        await h.ctx.repo.teamMembers.insert({ id: `${t.id}:${await id(h, 'new@example.com')}`, teamId: t.id, accountId: await id(h, 'new@example.com'), role: 'member', since: h.now() });
        expect((await buy(c, token)).json.error.code).toBe('signups_closed');
        expect(await isOpen(c, token)).toBe(false);
        expect(await isOpen(c, boss)).toBe(true);
      });

      it('a customer whose plan ended, or is on hold, or owes a payment, pays and has it again', async () => {
        for (const status of ['expired', 'on_hold', 'past_due'] as const) {
          const { h, c } = await closed();
          const token = await h.signIn('you@example.com');
          await h.pay(await page(h, token)); await h.work();
          const sub = (await h.ctx.repo.subscriptions.find({}))[0]!;
          await h.ctx.repo.subscriptions.update(sub.id, { status });
          expect(await isOpen(c, token)).toBe(true);
          const r = await buy(c, token);
          expect(r.status, status).toBe(200);
          await c.pay(r.json.sessionId);
          expect((await h.ctx.repo.subscriptions.get(sub.id))!.status).toBe('active');
        }
      });

      it('a team’s payment owed is paid by an admin who never paid before', async () => {
        const { h, c } = await closed();
        const boss = await h.signIn('boss@example.com');
        await h.pay(await page(h, boss, { plan: 'team', interval: 'monthly', members: 3, teamName: 'Acme' })); await h.work();
        const sub = (await h.ctx.repo.subscriptions.find({}))[0]!;
        await h.signIn('other@example.com');
        const other = (await h.ctx.repo.accounts.one({ email: 'other@example.com' }))!;
        await h.ctx.repo.teamMembers.insert({ id: `${sub.ownerId}:${other.id}`, teamId: sub.ownerId, accountId: other.id, role: 'admin', since: h.now() });
        await h.ctx.repo.subscriptions.update(sub.id, { status: 'on_hold' });
        const { sessionId } = await c.services.billing.payOwed(other, { kind: 'team', id: sub.ownerId });
        await c.pay(sessionId);
        expect(await h.ctx.repo.subscriptions.get(sub.id)).toMatchObject({ status: 'active', recurringToken: `tok_${sessionId}` });
      });
    });

    /* --------------------------------------------------------------- plan changes */

    it('a card declined on a plan change: nothing changed, and what is said to do can be done', async () => {
      const { h } = await start();
      const token = await h.signIn('you@example.com');
      await h.pay(await page(h, token)); await h.work();
      h.payments.declineCharges = true;
      const change = () => h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'pro', interval: 'monthly' } });
      const r = await change();
      expect([r.status, r.json.error.code, r.json.error.message]).toEqual([409, 'conflict', CHANGE_WORDS.declined]);
      expect(r.json.error.message).not.toMatch(/Manage billing/);
      expect((await h.ctx.repo.subscriptions.find({}))[0]!.plan).toBe('starter');
      // "check the card, then try again"
      h.payments.declineCharges = false;
      expect((await change()).status).toBe(200);
      expect((await change()).json.error.message).toBe(BILLING_WORDS.samePlan);
    });

    /* ------------------------------------------------------------ back from the page */

    describe('a page declined once', () => {
      const back = async (h: Harness, o: string, q = '&status=success&lang=en') => (await h.call('GET', `/checkout/return?order=${o}${q}`)).json as string;
      async function declined() {
        const { h } = await start();
        const token = await h.signIn('you@example.com');
        const o = await page(h, token);
        await h.pay(o, { status: 'Declined' });
        return { h, o };
      }

      it('and then paid: never "Nothing was charged", from the return until the plan starts', async () => {
        const { h, o } = await declined();
        h.payments.book(o, (await order(h, o)).amount, 'approved');
        expect(await back(h, o)).toContain('We’re confirming your payment');
        const web = (await h.call('GET', `/checkout/return?order=${o}&status=success&to=web`)).res.headers.get('location');
        expect(web).toBe('/app?checkout=success&confirming=1');
        h.advance(MINUTE); await h.work();
        expect(await back(h, o)).toContain('Payment received');
      });

      it('and not paid: said only once the list was read after the last look', async () => {
        const { h, o } = await declined();
        expect(await back(h, o)).not.toContain('Nothing was charged');
        // the looks got no answer: still not known
        h.payments.listDown = true;
        for (let i = 0; i < 3; i++) { h.advance(6 * MINUTE); await h.work(); await round(h); }
        expect(await back(h, o)).not.toContain('Nothing was charged');
        h.payments.listDown = false;
        for (let i = 0; i < 5; i++) await round(h, 10 * MINUTE);
        expect(await back(h, o)).toContain('Nothing was charged');
      });

      it('the gateway’s own failure page, and a page that never opened, still say so at once', async () => {
        const { h, o } = await declined();
        expect(await back(h, o, '&status=failure&lang=en')).toContain('Nothing was charged');
        await h.ctx.repo.payments.update(o, { providerTxnId: null });
        expect(await back(h, o)).toContain('Nothing was charged');
      });

      it('found paid with another amount, or known to be paid: not said, wherever they come back from', async () => {
        const { h, o } = await declined();
        for (const meta of [{ passed: 'tx-9' }, { paidThere: true }]) {
          await h.ctx.repo.payments.update(o, { meta });
          for (const s of ['success', 'failure']) expect(await back(h, o, `&status=${s}&lang=en`)).not.toContain('Nothing was charged');
        }
      });
    });

    /* ---------------------------------------------------------- whose card pays for a team */

    describe('a team paid with one person’s card', () => {
      /** Alice made the team; Bob, an admin then, paid for it with his card */
      async function acme() {
        const { h, mail } = await start();
        const alice = await h.signIn('alice@example.com');
        await h.pay(await page(h, alice, { plan: 'business', interval: 'monthly', members: 5, teamName: 'Acme' })); await h.work();
        const sub = (await h.ctx.repo.subscriptions.find({}))[0]!;
        const bob = await h.signIn('bob@example.com');
        const bobs = (await h.ctx.repo.accounts.one({ email: 'bob@example.com' }))!;
        h.advance(MINUTE);
        await h.ctx.repo.teamMembers.insert({ id: `${sub.ownerId}:${bobs.id}`, teamId: sub.ownerId, accountId: bobs.id, role: 'admin', since: h.now() });
        await h.ctx.repo.subscriptions.update(sub.id, { status: 'on_hold' });
        const { sessionId } = await h.services.billing.payOwed(bobs, { kind: 'team', id: sub.ownerId });
        await h.pay(sessionId); await h.work();
        const now = async (): Promise<SubscriptionRow> => (await h.ctx.repo.subscriptions.get(sub.id))!;
        expect((await now()).recurringToken).toBe(`tok_${sessionId}`);
        return { h, mail, alice, bob, bobId: bobs.id, team: sub.ownerId, now };
      }
      type Acme = Awaited<ReturnType<typeof acme>>;
      /** as it was left before an admin's change took the card along (refundPolicy.test.ts): their place changed, the card still there */
      const role = async (x: Acme, how: 'member' | 'suspended' | 'admin') => {
        const mine = `${x.team}:${x.bobId}`;
        if (how === 'member') await x.h.ctx.repo.teamMembers.update(mine, { role: 'member' });
        if (how === 'suspended') await x.h.ctx.repo.teamMemberStates.insert({ id: mine, teamId: x.team, accountId: x.bobId, suspendedAt: x.h.now(), suspendedBy: 'acc_alice', lastActiveAt: null });
      };
      /** the way the app opens a team's page */
      const enter = async (x: Acme, token: string) => {
        const portal = await x.h.call('POST', `/v1/teams/${x.team}/billing/portal`, { token, body: {} });
        if (portal.status !== 200) return portal.json.error.code as string;
        const cookie = (await x.h.call('GET', portal.json.url.replace('https://api.test', ''))).res.headers.get('set-cookie')!.split(';')[0]!;
        const get = async (path: string, lang = 'en') => (await x.h.call('GET', path, { headers: { cookie, 'accept-language': lang } })).json as string;
        const post = async (body: string) => x.h.app.request(`/account/teams/${x.team}/subscription`, { method: 'POST', headers: { cookie, origin: 'https://api.test', 'content-type': 'application/x-www-form-urlencoded' }, body });
        return { get, post };
      };

      for (const how of ['member', 'suspended', 'admin'] as const) {
        it(`${how === 'admin' ? 'still an admin' : how === 'member' ? 'made a member' : 'suspended'}, they take it off and aren’t charged again`, async () => {
          const x = await acme();
          await role(x, how);
          const team = `/account/teams/${x.team}`;
          expect((await x.h.call('GET', '/v1/account', { token: x.bob })).json.teams[0].yourCard).toBe(true);
          expect((await x.h.call('GET', '/v1/account', { token: x.alice })).json.teams[0].yourCard).toBeUndefined();
          const w = await enter(x, x.bob);
          if (typeof w === 'string') throw new Error(w);
          expect(await w.get('/account')).toContain(`href="${team}"`);
          const seen = await w.get(team);
          expect(seen).toContain('Your card pays for this team’s plan.');
          expect(seen.includes('Cancel renewal')).toBe(how === 'admin');
          expect(await w.get(`${team}?ask=card`)).toContain('For it to go on after that, an admin has to pay with a card.');
          expect(await w.get(`${team}?ask=card`, 'ar')).toContain('إزالة بطاقتي');
          const before = await x.now();
          // pressed twice
          for (let i = 0; i < 2; i++) expect((await w.post('do=card')).status).toBe(303);
          expect(await x.now()).toMatchObject({ status: 'active', recurringToken: null, periodEnd: before.periodEnd, cancelAtPeriodEnd: false });
          const after = await w.get(`${team}?done=card`);
          expect(after).toContain('Your card is off this plan.');
          expect(after).not.toContain('Your card pays for this team’s plan.');
          await round(x.h, 31 * DAY); await round(x.h, DAY);
          expect(x.h.payments.charges).toEqual([]);
          expect((await x.now()).status).toBe('past_due');
          // told to somebody who can pay
          const [m] = mails(x.mail, 'failed');
          expect(m!.to).toBe(how === 'admin' ? 'bob@example.com' : 'alice@example.com');
        });
      }

      it('nobody takes another’s card off, and a member whose card it isn’t gets nowhere near the team’s billing', async () => {
        const x = await acme();
        const w = await enter(x, x.alice);
        if (typeof w === 'string') throw new Error(w);
        expect(await w.get(`/account/teams/${x.team}`)).not.toContain('Your card pays');
        await w.post('do=card');
        expect((await x.now()).recurringToken).not.toBeNull();
        await role(x, 'member');
        const b = await enter(x, x.bob);
        if (typeof b === 'string') throw new Error(b);
        for (const body of ['do=cancel', 'do=pay', 'do=keep']) expect((await b.post(body)).status, body).toBe(403);
        await b.post('do=card');
        // the card is off, and with it the way in
        expect(await enter(x, x.bob)).toBe('not_admin');
      });

      it('taken off while the renewal is on its way: the gateway isn’t asked', async () => {
        const x = await acme();
        x.h.advance(31 * DAY);
        const real = x.h.ctx.repo.changeBilling;
        x.h.ctx.repo.changeBilling = async (s, o, f) => {
          const r = await real(s, o, f);
          x.h.ctx.repo.changeBilling = real;
          await x.h.services.billing.takeCardOff(x.bobId, x.team);
          return r;
        };
        await round(x.h);
        expect(x.h.payments.charges).toEqual([]);
        expect(await x.now()).toMatchObject({ status: 'past_due', recurringToken: null });
      });

      it('an admin who pays and leaves takes the card along, also when that stops halfway', async () => {
        const x = await acme();
        const del = x.h.ctx.repo.teamMembers.delete;
        x.h.ctx.repo.teamMembers.delete = async () => { throw new Error('the process died'); };
        expect((await x.h.call('POST', `/v1/teams/${x.team}/leave`, { token: x.bob, body: {} })).status).toBe(500);
        expect((await x.now()).recurringToken).toBeNull();
        x.h.ctx.repo.teamMembers.delete = del;
        expect((await x.h.call('POST', `/v1/teams/${x.team}/leave`, { token: x.bob, body: {} })).status).toBe(200);
        await round(x.h, 31 * DAY);
        expect(x.h.payments.charges).toEqual([]);
      });

      it('renewals and plan changes are listed under whose card paid, not the first admin or who pressed', async () => {
        const x = await acme();
        const mine = async (token: string) => ((await x.h.call('GET', '/v1/billing/payments', { token })).json.items as { purpose: string }[]).map((p) => p.purpose);
        expect((await x.h.call('POST', `/v1/teams/${x.team}/billing/change-plan`, { token: x.alice, body: { plan: 'business', interval: 'monthly', seats: 7 } })).status).toBe(200);
        await round(x.h, 31 * DAY);
        expect(x.h.payments.charges).toHaveLength(2);
        expect((await mine(x.bob)).sort()).toEqual(['checkout', 'renewal', 'upgrade']);
        expect(await mine(x.alice)).toEqual(['checkout']);
        // a refund of it is told to the same person
        const renewal = (await x.h.ctx.repo.payments.one({ purpose: 'renewal' }))!;
        await x.h.services.billing.refund(renewal.id); await x.h.work();
        expect(mails(x.mail, 'refund').map((m) => m.to)).toEqual(['bob@example.com']);
      });
    });
  });
}

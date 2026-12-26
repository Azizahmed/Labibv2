/**
 * A payment made on the gateway's page whose webhook never came, came late, or came at the same moment as the look at the
 * gateway (services/billing.ts, "payment pages"). In memory, and on Postgres when DATABASE_URL is set.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { DevKeptMailer } from '../src/adapters/messaging';
import { memoryRepo, pgRepo, type Repo } from '../src/db/repo';
import type { SubscriptionRow } from '../src/db/tables';
import { DAY, MINUTE } from '../src/util';
import { harness, pgSchemaUrl, type Harness } from './helpers';

const HOUR = 60 * MINUTE;
const repos: Repo[] = [];
afterAll(async () => { for (const r of repos) await r.close(); });

for (const [name, make] of [['memory', async () => memoryRepo()], ...(process.env.DATABASE_URL ? [['postgres', async () => { const r = await pgRepo((await pgSchemaUrl())!); repos.push(r); return r; }] as const] : [])] as [string, () => Promise<Repo>][]) {
  describe(`a payment page whose webhook is lost (${name})`, () => {
    async function start(env: Record<string, string> = {}) {
      const mail = new DevKeptMailer();
      const h = await harness(env, await make(), { keptMailer: mail });
      const token = await h.signIn('you@example.com');
      const account = (await h.ctx.repo.accounts.one({ email: 'you@example.com' }))!;
      await h.ctx.repo.accounts.update(account.id, { locale: 'en' });
      return { h, mail, token, account };
    }
    const page = async (h: Harness, token: string, body: Record<string, unknown> = { plan: 'starter', interval: 'monthly' }) => (await h.call('POST', '/v1/billing/checkout', { token, body })).json.sessionId as string;
    const hour = async (h: Harness, token: string) => (await h.call('POST', '/v1/voice/checkout', { token })).json as { sessionId?: string };
    const order = async (h: Harness, id: string) => (await h.ctx.repo.payments.get(id))!;
    /** the customer paid, and the gateway has it in its list */
    const paid = async (h: Harness, id: string, o: { token?: string | null; amount?: number } = {}) => {
      const amount = o.amount ?? (await order(h, id)).amount;
      return h.payments.book(id, amount, 'approved', o.token === undefined ? {} : { recurringToken: o.token ?? undefined });
    };
    const sub = async (h: Harness): Promise<SubscriptionRow | undefined> => (await h.ctx.repo.subscriptions.find({}))[0];
    const round = async (h: Harness, ms = 0) => { h.advance(ms); await h.services.billing.runRenewals(); await h.work(); await h.ctx.alerts.settled(); };
    const rounds = async (h: Harness, ms: number, step = 10 * MINUTE) => { for (let t = 0; t < ms; t += step) await round(h, step); };
    const about = (m: DevKeptMailer, kind: string) => m.sent.filter((x) => x.key.startsWith(`plan-${kind}-`));
    const alerts = async (h: Harness) => { await h.ctx.alerts.settled(); return (await h.ctx.repo.alerts.find({ closedAt: null })).filter((a) => a.clearSince === null); };
    const back = (h: Harness, id: string, q = '&status=success&lang=en') => h.call('GET', `/checkout/return?order=${id}${q}`);
    const hook = (h: Harness, id: string, o: Parameters<Harness['pay']>[1] = {}) => h.pay(id, o);

    it('starts the plan once, with its card, computer and email, as the webhook would', async () => {
      const { h, mail, token, account } = await start();
      const id = await page(h, token);
      const tx = await paid(h, id, { token: 'tok-listed' });
      await round(h, 5 * MINUTE);
      expect(await sub(h)).toBeUndefined();
      await round(h, 10 * MINUTE);
      const s = (await sub(h))!;
      expect(s).toMatchObject({ status: 'active', plan: 'starter', ownerId: account.id, recurringToken: 'tok-listed' });
      expect(await order(h, id)).toMatchObject({ status: 'approved', providerTxnId: tx, subscriptionId: s.id });
      expect(await h.ctx.repo.computers.count({})).toBe(1);
      expect((await h.call('GET', '/v1/computer', { token })).json.state).toBe('running');
      expect(about(mail, 'started')).toHaveLength(1);
      const asked = h.payments.asked.length;
      await rounds(h, 2 * HOUR); await round(h, 4 * DAY);
      expect(h.payments.asked).toHaveLength(asked);
      expect(await sub(h)).toEqual(s);
      expect(await alerts(h)).toEqual([]);
      // and it renews with the card that was found
      await round(h, 30 * DAY);
      expect(h.payments.charges).toMatchObject([{ recurringToken: 'tok-listed' }]);
    });

    it('adds the voice hour once', async () => {
      const { h, token, account } = await start();
      await hour(h, token);
      const [p] = await h.ctx.repo.payments.find({ purpose: 'voice_hour' });
      const tx = await paid(h, p!.id);
      await round(h, 15 * MINUTE); await round(h, HOUR);
      expect(await order(h, p!.id)).toMatchObject({ status: 'approved', providerTxnId: tx });
      await hook(h, p!.id, { transactionId: tx });
      expect(await h.ctx.repo.voicePurchases.find({ accountId: account.id })).toMatchObject([{ id: p!.id, seconds: 3600 }]);
      expect(await alerts(h)).toEqual([]);
    });

    it('starts a team’s plan with its team', async () => {
      const { h, token } = await start();
      const id = await page(h, token, { plan: 'team', interval: 'monthly', members: 3, teamName: 'Acme' });
      await paid(h, id, { token: 'tok-t' });
      await round(h, 15 * MINUTE); await round(h, HOUR);
      expect(await h.ctx.repo.teams.find({})).toMatchObject([{ name: 'Acme' }]);
      expect(await h.ctx.repo.teamMembers.count({})).toBe(1);
      expect(await sub(h)).toMatchObject({ ownerKind: 'team', seats: 3, status: 'active' });
    });

    describe('a page nobody paid', () => {
      it('is asked about a few times, less and less often, then never again; no alert, no email, and the order stays as it was', async () => {
        const { h, mail, token } = await start();
        const id = await page(h, token);
        const at: number[] = [];
        const from = h.now();
        const real = h.payments.findByOrder.bind(h.payments);
        h.payments.findByOrder = async (o) => { at.push(h.now() - from); return real(o); };
        await rounds(h, 5 * HOUR); await rounds(h, 5 * DAY, 2 * HOUR);
        expect(at.length).toBeGreaterThanOrEqual(4);
        expect(at.length).toBeLessThanOrEqual(6);
        expect(at[0]).toBeGreaterThanOrEqual(10 * MINUTE);
        const gaps = at.slice(1).map((t, i) => t - at[i]!);
        expect(gaps.every((g, i) => i === 0 || g > gaps[i - 1]!)).toBe(true);
        expect(at.at(-1)).toBeLessThan(4 * DAY);
        for (let d = 0; d < 20; d++) await round(h, DAY);
        expect(at.length).toBeLessThanOrEqual(6);
        expect(await order(h, id)).toMatchObject({ status: 'pending', providerTxnId: null });
        expect(mail.sent).toEqual([]);
        expect(await h.ctx.repo.alerts.count({})).toBe(0);
      }, 60_000);

      it('is written down as declined when the gateway says so, and starts if it is paid after all', async () => {
        const { h, token } = await start();
        const id = await page(h, token);
        h.payments.book(id, 8_900, 'declined');
        await round(h, 15 * MINUTE);
        expect((await order(h, id)).status).toBe('declined');
        const asked = h.payments.asked.length;
        await rounds(h, 3 * HOUR);
        expect(h.payments.asked).toHaveLength(asked);
        await hook(h, id);
        expect(await sub(h)).toMatchObject({ status: 'active' });
      });

      it('a declined try and then a paid one on the same page: found once they come back with success', async () => {
        const { h, token } = await start();
        const id = await page(h, token);
        await hook(h, id, { status: 'Declined' });
        await paid(h, id);
        await back(h, id);
        h.advance(MINUTE); await h.work();
        expect(await sub(h)).toMatchObject({ status: 'active' });
      });

      it('many of them are asked about a few at a time, no one’s holding up another’s', async () => {
        const { h, token } = await start();
        for (let i = 0; i < 30; i++) await page(h, token);
        const other = await h.signIn('other@example.com');
        const id = await page(h, other);
        await paid(h, id);
        await round(h, 15 * MINUTE);
        expect(h.payments.asked.length).toBeLessThanOrEqual(20);
        expect((await order(h, id)).status).toBe('approved');
      });

      it('a list that can’t be read is asked once a round, and the order gets its later looks', async () => {
        const { h, token } = await start();
        const ids = [await page(h, token), await page(h, token), await page(h, token)];
        await paid(h, ids[2]!);
        const real = h.payments.findByOrder.bind(h.payments);
        let calls = 0;
        h.payments.findByOrder = async () => { calls += 1; throw new Error('EdfaPay answered 429'); };
        await round(h, 15 * MINUTE);
        expect(calls).toBe(1);
        await rounds(h, HOUR);
        h.payments.findByOrder = real;
        // (the owner is told once it has lasted an hour, and it is over when a look is answered)
        expect((await alerts(h)).map((a) => a.id)).toEqual(['billing.list']);
        await rounds(h, DAY, 2 * HOUR);
        expect(await alerts(h)).toEqual([]);
        expect((await order(h, ids[2]!)).status).toBe('approved');
      });
    });

    describe('coming back from the page', () => {
      it('with success, the order is looked up within a minute and the plan starts', async () => {
        const { h, token } = await start();
        const id = await page(h, token);
        await paid(h, id);
        const r = await back(h, id);
        expect(r.status).toBe(200);
        expect(r.json).toContain('We’re confirming your payment');
        expect(r.json).not.toContain('Payment received');
        await h.work();
        expect(h.payments.asked).toEqual([]);
        h.advance(MINUTE); await h.work();
        expect(await sub(h)).toMatchObject({ status: 'active' });
        // the page now says so
        expect((await back(h, id)).json).toContain('Payment received');
      });

      it('opened again and again, by anyone, it brings no more than three looks; made-up orders bring none', async () => {
        const { h, token } = await start();
        const id = await page(h, token);
        for (let i = 0; i < 25; i++) { await back(h, id); await back(h, `ord_madeup${i}`); await back(h, encodeURIComponent('ord_x\' OR 1=1')); h.advance(20_000); await h.work(); }
        expect(h.payments.asked.length).toBeLessThanOrEqual(3);
        expect(new Set(h.payments.asked)).toEqual(new Set([id]));
        expect(await h.ctx.repo.jobs.count({ kind: 'billing.look', status: 'queued' })).toBeLessThanOrEqual(1);
        const jobs = await h.ctx.repo.jobs.count({ kind: 'billing.look' });
        expect(jobs).toBe(1);
        expect(await alerts(h)).toEqual([]);
      });

      it('from page after page of one account: only a few are looked up at once', async () => {
        const { h, token } = await start();
        for (let i = 0; i < 12; i++) await back(h, await page(h, token));
        h.advance(MINUTE); await h.work();
        expect(h.payments.asked.length).toBeLessThanOrEqual(5);
      });

      it('with failure, or once it is settled, nothing is looked up for it', async () => {
        const { h, token } = await start();
        const id = await page(h, token);
        expect((await back(h, id, '&status=failure&lang=en')).json).toContain('The payment didn’t go through');
        await hook(h, id);
        expect((await back(h, id)).json).toContain('Payment received');
        h.advance(5 * MINUTE); await h.work();
        expect(h.payments.asked).toEqual([]);
      });

      it('says what is true in both languages: being confirmed, received, refused, a voice hour', async () => {
        const { h, token } = await start();
        const id = await page(h, token);
        const ar = (o: string) => back(h, o, '&status=success&lang=ar');
        expect((await ar(id)).json).toContain('بانتظار تأكيد خدمة الدفع');
        expect((await ar(id)).json).toContain('فلا تدفع مرة أخرى');
        expect((await back(h, id)).json).toContain('don’t pay again');
        await hook(h, id, { status: 'Declined' });
        // (the page can be paid after a refusal: "nothing was charged" is said once the list was read after the last look)
        expect((await back(h, id)).json).not.toContain('Nothing was charged');
        await rounds(h, 20 * MINUTE);
        expect((await back(h, id)).json).toContain('The payment didn’t go through');
        expect((await ar(id)).json).toContain('لم تكتمل الدفعة');
        await hour(h, token);
        const [v] = await h.ctx.repo.payments.find({ purpose: 'voice_hour' });
        expect((await back(h, v!.id)).json).not.toContain('cloud computer');
        await hook(h, v!.id);
        const done = (await back(h, v!.id)).json as string;
        expect(done).toContain('Payment received');
        expect(done).not.toContain('cloud computer');
        expect((await ar(v!.id)).json).toContain('المحادثة الصوتية');
      });

      it('to the web version, it says the payment is still being confirmed', async () => {
        const { h, token } = await start();
        const id = await page(h, token);
        const to = async () => (await back(h, id, '&status=success&to=web')).res.headers.get('location');
        expect(await to()).toBe('/app?checkout=success&confirming=1');
        await hook(h, id);
        expect(await to()).toBe('/app?checkout=success');
      });
    });

    describe('the webhook and the look', () => {
      it('the webhook after it: nothing is done twice, and no payment is called a second one', async () => {
        const { h, mail, token } = await start();
        const id = await page(h, token);
        const tx = await paid(h, id, { token: 'tok-a' });
        await round(h, 15 * MINUTE);
        const s = await sub(h);
        for (let i = 0; i < 3; i++) expect((await hook(h, id, { transactionId: tx })).status).toBe(200);
        await h.work();
        expect(await sub(h)).toEqual(s);
        expect(about(mail, 'started')).toHaveLength(1);
        expect(await alerts(h)).toEqual([]);
      });

      it('both at the same moment, with two workers: one plan, one computer, one email, and the card is kept', async () => {
        for (let i = 0; i < 4; i++) {
          const { h, mail, token } = await start();
          const id = await page(h, token);
          const tx = await paid(h, id);
          h.advance(15 * MINUTE);
          const said = await Promise.all([
            h.services.billing.runRenewals(), hook(h, id, { transactionId: tx, token: 'tok-hook' }), h.services.billing.runRenewals(), hook(h, id, { transactionId: tx, token: 'tok-hook' }),
          ]);
          // (a delivery that met the other halfway may be asked to come again, as the gateway does)
          if ([said[1], said[3]].some((r) => r!.status !== 200)) expect((await hook(h, id, { transactionId: tx, token: 'tok-hook' })).status).toBe(200);
          await h.work();
          expect(await h.ctx.repo.subscriptions.count({})).toBe(1);
          expect(await h.ctx.repo.computers.count({})).toBe(1);
          expect(await sub(h)).toMatchObject({ status: 'active', recurringToken: 'tok-hook' });
          expect((await order(h, id)).status).toBe('approved');
          await round(h, 20 * MINUTE);
          expect(about(mail, 'started')).toHaveLength(1);
          expect(await alerts(h)).toEqual([]);
        }
      });

      it('two workers ask the gateway once', async () => {
        const { h, token } = await start();
        await page(h, token);
        h.advance(15 * MINUTE);
        await Promise.all(Array.from({ length: 5 }, () => h.services.billing.runRenewals()));
        expect(h.payments.asked).toHaveLength(1);
      });

      it('a process that stops halfway: the next round finishes it, once', async () => {
        const { h, mail, token } = await start();
        const id = await page(h, token);
        await paid(h, id, { token: 'tok-a' });
        const ensure = h.services.computers.ensure.bind(h.services.computers);
        h.services.computers.ensure = async () => { throw new Error('the process stopped'); };
        await round(h, 15 * MINUTE);
        expect(await order(h, id)).toMatchObject({ status: 'pending' });
        h.services.computers.ensure = ensure;
        await round(h, 10 * MINUTE);
        expect(await order(h, id)).toMatchObject({ status: 'approved' });
        expect(await h.ctx.repo.computers.count({})).toBe(1);
        expect(await h.ctx.repo.subscriptions.count({})).toBe(1);
        await round(h);
        expect(about(mail, 'started')).toHaveLength(1);
        expect(await alerts(h)).toEqual([]);
      });

      it('paid, and it can’t be started: the owner is told, and again nothing once it is', async () => {
        const { h, token } = await start();
        const id = await page(h, token);
        await paid(h, id);
        const ensure = h.services.computers.ensure.bind(h.services.computers);
        h.services.computers.ensure = async () => { throw new Error('no room in the table'); };
        for (let i = 0; i < 6; i++) await round(h, 10 * MINUTE);
        const [a] = await alerts(h);
        expect(a).toMatchObject({ id: 'billing.paid', items: [{ key: id }] });
        h.services.computers.ensure = ensure;
        await round(h, 10 * MINUTE);
        expect((await order(h, id)).status).toBe('approved');
        expect(await alerts(h)).toEqual([]);
      });
    });

    describe('what the webhook would refuse is refused here too', () => {
      it('another amount: nothing starts, the owner is told once', async () => {
        const { h, token } = await start();
        const id = await page(h, token);
        const tx = await paid(h, id, { amount: 100 });
        await round(h, 15 * MINUTE);
        expect(await sub(h)).toBeUndefined();
        expect(await alerts(h)).toMatchObject([{ id: 'payment:unapplied', items: [{ key: `${id}:${tx}` }] }]);
        const asked = h.payments.asked.length;
        await rounds(h, 5 * HOUR, HOUR);
        expect(h.payments.asked).toHaveLength(asked);
      });

      it('an account being deleted: the money goes back, once', async () => {
        const { h, token, account } = await start();
        const id = await page(h, token);
        const tx = await paid(h, id);
        await h.ctx.repo.accountDeletions.insert({ id: account.id, askedAt: h.now(), deleteAt: h.now() + 14 * DAY, by: 'person', unproved: false, status: 'waiting', stopped: [], startedAt: null, doneAt: null });
        h.advance(15 * MINUTE);
        await Promise.all([h.services.billing.runRenewals(), hook(h, id, { transactionId: tx }), h.services.billing.runRenewals()]);
        await round(h, HOUR);
        expect(await sub(h)).toBeUndefined();
        expect(h.payments.refunds).toEqual([{ transactionId: tx, amountHalalas: 8_900 }]);
        const [a] = await alerts(h);
        expect(a!.id).toBe('payment:leaving');
        expect(a!.items[0]!.text).toContain('It was refunded');
      });

      it('a second page of a plan that is paid for already: the first stays, the second is told to refund', async () => {
        const { h, token } = await start();
        const [a, b] = [await page(h, token), await page(h, token, { plan: 'pro', interval: 'monthly' })];
        await hook(h, a);
        const s = await sub(h);
        await paid(h, b);
        await round(h, 15 * MINUTE);
        expect(await sub(h)).toEqual(s);
        expect((await alerts(h)).map((x) => [x.id, x.items[0]!.key])).toEqual([['payment:unapplied', b]]);
      });

      it('one page paid twice: one plan, and the second payment is told', async () => {
        const { h, token } = await start();
        const id = await page(h, token);
        await paid(h, id); await paid(h, id);
        await round(h, 15 * MINUTE);
        expect(await h.ctx.repo.subscriptions.count({})).toBe(1);
        const [a] = await alerts(h);
        expect(a).toMatchObject({ id: 'payment:unapplied' });
        expect(a!.items[0]!.text).toContain('paid twice');
      });

      it('a payment the owner has given back already starts nothing', async () => {
        const { h, token } = await start();
        const id = await page(h, token);
        h.payments.book(id, 8_900, 'approved', { refunded: true });
        await round(h, 15 * MINUTE); await rounds(h, 5 * HOUR, HOUR);
        expect(await sub(h)).toBeUndefined();
        expect(h.payments.asked).toHaveLength(1);
        expect(await alerts(h)).toEqual([]);
      });
    });

    describe('when the list doesn’t give the card', () => {
      async function cardless(env: Record<string, string> = {}, body?: Record<string, unknown>) {
        const x = await start(env);
        const id = await page(x.h, x.token, body);
        const tx = await paid(x.h, id);
        await round(x.h, 15 * MINUTE);
        return { ...x, id, tx };
      }
      const account = async (h: Harness, token: string, lang: string, path = '/account') => {
        const portal = (await h.call('POST', path === '/account' ? '/v1/billing/portal' : `/v1/teams/${path.split('/').at(-1)}/billing/portal`, { token, body: {} })).json.url as string;
        const cookie = (await h.call('GET', portal.replace('https://api.test', ''))).res.headers.get('set-cookie')!.split(';')[0]!;
        return { cookie, page: (await h.call('GET', path, { headers: { cookie, 'accept-language': lang } })).json as string };
      };

      it('the plan starts, and the account says it can’t renew by itself', async () => {
        const { h, token } = await cardless();
        expect(await sub(h)).toMatchObject({ status: 'active', recurringToken: null });
        const en = (await account(h, token, 'en')).page;
        expect(en).toContain('There’s no saved card for this plan');
        expect(en).toContain('Paid until');
        expect(en).not.toContain('Renews on');
        const ar = (await account(h, token, 'ar')).page;
        expect(ar).toContain('لا توجد بطاقة محفوظة لهذه الباقة');
        expect(ar).not.toContain('تتجدد في');
        expect((await h.call('GET', '/v1/account', { token })).json.subscription).toMatchObject({ noCard: true });
      });

      it('a webhook that comes later keeps the card, also as a second delivery; then the plan renews', async () => {
        const { h, token, id, tx } = await cardless();
        // (its first delivery was cut off by a process that stopped)
        await h.ctx.repo.paymentEvents.insert({ id: `fake:${tx}:approved:purchase`, receivedAt: h.now() - HOUR });
        expect((await hook(h, id, { transactionId: tx, token: 'tok-late' })).status).toBe(200);
        expect(await sub(h)).toMatchObject({ recurringToken: 'tok-late', status: 'active' });
        expect((await account(h, token, 'en')).page).toContain('Renews on');
        expect((await h.call('GET', '/v1/account', { token })).json.subscription.noCard).toBeUndefined();
        await round(h, 30 * DAY);
        expect(h.payments.charges).toMatchObject([{ recurringToken: 'tok-late' }]);
        expect(await alerts(h)).toEqual([]);
      });

      it('the late card isn’t kept over a newer one, for a free plan, or for someone who left', async () => {
        const free = await cardless();
        await free.h.services.billing.giveFree(free.account.id, { plan: 'starter', until: null, by: 'op', host: null });
        await hook(free.h, free.id, { transactionId: free.tx, token: 'tok-late' });
        expect((await sub(free.h))!.recurringToken).toBeNull();

        const gone = await cardless();
        await gone.h.ctx.repo.accounts.update(gone.account.id, { deletedAt: gone.h.now() });
        await hook(gone.h, gone.id, { transactionId: gone.tx, token: 'tok-late' });
        expect((await sub(gone.h))!.recurringToken).toBeNull();

        const newer = await cardless();
        await round(newer.h, 30 * DAY);
        await hook(newer.h, await page(newer.h, newer.token), { token: 'tok-new' });
        await hook(newer.h, newer.id, { transactionId: newer.tx, token: 'tok-late' });
        expect((await sub(newer.h))!.recurringToken).toBe('tok-new');
      });

      it('the email waits a little for the card, then says what is so without one', async () => {
        const { h, mail } = await cardless();
        expect(about(mail, 'started')).toHaveLength(0);
        await round(h, 15 * MINUTE);
        const [m] = about(mail, 'started');
        expect(m!.text).toContain('hasn’t confirmed yet that your card is saved');
        expect(m!.text).not.toContain('until you cancel');

        const late = await cardless();
        await hook(late.h, late.id, { transactionId: late.tx, token: 'tok-late' });
        await round(late.h, 15 * MINUTE);
        expect(about(late.mail, 'started')).toHaveLength(1);
        expect(about(late.mail, 'started')[0]!.text).toContain('The plan renews on');
      });

      it('the refund and the price notice don’t promise a renewal either', async () => {
        const { h, mail, id } = await cardless({ STARTER_OFFER: '1', STARTER_OFFER_MONTHS: '1' });
        // (part of it: all of it would end the plan)
        await h.services.billing.refund(id, 500); await h.work();
        expect(about(mail, 'refund')[0]!.text).toContain('it can’t renew by itself');
        await round(h, 24 * DAY); await h.services.planNews.sweep(); await h.work();
        const [m] = about(mail, 'offer');
        expect(m!.text).toContain('There is no saved card for this plan now');
        expect(m!.text).not.toContain('you don’t need to do anything');
      });

      it('paid late with a card, a month at the promised price is still at that price', async () => {
        const { h, token } = await cardless({ STARTER_OFFER: '1', STARTER_OFFER_MONTHS: '3' });
        await round(h, 30 * DAY);
        (h.ctx.config as { starterOffer: unknown }).starterOffer = null;
        const id = await page(h, token);
        expect((await order(h, id)).amount).toBe(4_400);
        await hook(h, id, { token: 'tok-new' });
        expect((await h.ctx.repo.subscriptionOffers.find({}))[0]).toMatchObject({ priceHalalas: 4_400, monthsLeft: 1 });
      });

      it('on the renewal’s day they are told, and pay with a card from their account page', async () => {
        const { h, mail, token } = await cardless();
        await round(h, 30 * DAY);
        expect(await sub(h)).toMatchObject({ status: 'past_due' });
        expect(h.payments.charges).toEqual([]);
        expect(about(mail, 'failed')[0]!.text).toContain('there is no saved card we can charge');
        const { cookie, page: html } = await account(h, token, 'en');
        expect(html).toContain('Pay with a card');
        const go = await h.app.request('/account/subscription', { method: 'POST', headers: { cookie, origin: 'https://api.test', 'content-type': 'application/x-www-form-urlencoded' }, body: 'do=pay' });
        expect(go.status).toBe(200);
        const co = h.payments.checkouts.at(-1)!;
        expect(await go.text()).toContain(`https://pay.fake.test/checkout/${co.orderId}`);
        expect(co).toMatchObject({ amountHalalas: 8_900, saveCard: true });
        await hook(h, co.orderId, { token: 'tok-new' });
        expect(await sub(h)).toMatchObject({ status: 'active', recurringToken: 'tok-new' });
      });

      it('a team’s admin does the same from the team’s page; a member who isn’t one can’t', async () => {
        const { h, token } = await cardless({}, { plan: 'team', interval: 'monthly', members: 3, teamName: 'Acme' });
        const s = (await sub(h))!;
        await round(h, 30 * DAY);
        const path = `/account/teams/${s.ownerId}`;
        const { cookie, page: html } = await account(h, token, 'ar', path);
        expect(html).toContain('الدفع ببطاقة');
        const post = (c: string) => h.app.request(`${path}/subscription`, { method: 'POST', headers: { cookie: c, origin: 'https://api.test', 'content-type': 'application/x-www-form-urlencoded' }, body: 'do=pay' });
        expect((await post(cookie)).status).toBe(200);
        const co = h.payments.checkouts.at(-1)!;
        expect(co.amountHalalas).toBe(h.payments.checkouts[0]!.amountHalalas);
        await hook(h, co.orderId, { token: 'tok-team' });
        expect(await h.ctx.repo.teams.count({})).toBe(1);
        expect(await sub(h)).toMatchObject({ id: s.id, status: 'active', seats: 3, recurringToken: 'tok-team' });

        const bobToken = await h.signIn('bob@example.com');
        const bob = (await h.ctx.repo.accounts.one({ email: 'bob@example.com' }))!;
        await h.ctx.repo.teamMembers.insert({ id: `${s.ownerId}:${bob.id}`, teamId: s.ownerId, accountId: bob.id, role: 'member', since: h.now() });
        await h.ctx.repo.subscriptions.update(s.id, { status: 'past_due' });
        const bobs = await account(h, bobToken, 'en');
        const n = h.payments.checkouts.length;
        expect((await post(bobs.cookie)).status).toBe(403);
        expect(h.payments.checkouts).toHaveLength(n);
      });

      it('a plan that is paid for can’t be paid again from there', async () => {
        const { h, token } = await cardless();
        const { cookie, page: html } = await account(h, token, 'en');
        expect(html).not.toContain('Pay with a card');
        const n = h.payments.checkouts.length;
        expect((await h.app.request('/account/subscription', { method: 'POST', headers: { cookie, origin: 'https://api.test', 'content-type': 'application/x-www-form-urlencoded' }, body: 'do=pay' })).status).toBe(409);
        expect(h.payments.checkouts).toHaveLength(n);
      });

      it('a plan change that costs money says why it can’t be made now', async () => {
        const { h, token } = await cardless();
        const r = await h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'pro', interval: 'monthly' } });
        expect(r.status).toBe(409);
        expect(r.json.error.message).toContain('no saved card');
        expect(r.json.error.message).not.toContain('Manage billing');
      });
    });
  });
}

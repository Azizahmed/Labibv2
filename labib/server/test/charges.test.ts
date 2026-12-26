/**
 * Charges of a saved card whose result isn't known, cards of people who left, and a cancelled plan with a payment owed
 * (services/billing.ts). In memory, and on Postgres when DATABASE_URL is set: there several workers share one database.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { DevKeptMailer } from '../src/adapters/messaging';
import type { ChargeResult } from '../src/adapters/payment/types';
import { settleCommand } from '../src/admin/settle';
import { memoryRepo, pgRepo, type Repo } from '../src/db/repo';
import type { PaymentRow, SubscriptionRow } from '../src/db/tables';
import { DAY, MINUTE } from '../src/util';
import { harness, pgSchemaUrl, subscribe, type Harness } from './helpers';

const HOUR = 60 * MINUTE;
const hasPg = !!process.env.DATABASE_URL;
const repos: Repo[] = [];
afterAll(async () => { for (const r of repos) await r.close(); });

type Lost = 'paid' | 'refused' | 'nothing';
/** the gateway's answers to charges get lost; `what` really happened to the card */
function loseAnswers(h: Harness, what: Lost): void {
  h.payments.chargeRecurring = async (req): Promise<ChargeResult> => {
    h.payments.charges.push(req);
    if (what !== 'nothing') h.payments.book(req.orderId, req.amountHalalas, what === 'paid' ? 'approved' : 'declined');
    throw new Error('EdfaPay is unreachable: the operation was aborted due to timeout');
  };
}
const answerAgain = (h: Harness): void => { delete (h.payments as Partial<Harness['payments']>).chargeRecurring; };
/** can the gateway be asked what became of an order */
const askable = (h: Harness, on: boolean): void => { h.payments.lookup = on; };

for (const [name, make] of [['memory', async () => memoryRepo()], ...(hasPg ? [['postgres', async () => { const r = await pgRepo((await pgSchemaUrl())!); repos.push(r); return r; }] as const] : [])] as [string, () => Promise<Repo>][]) {
  describe(`charging a saved card (${name})`, () => {
    async function start(body?: Record<string, unknown>, env: Record<string, string> = {}) {
      const mail = new DevKeptMailer();
      const h = await harness(env, await make(), { keptMailer: mail });
      const { token } = await subscribe(h, 'you@example.com', body);
      return { h, mail, token };
    }
    const sub = async (h: Harness): Promise<SubscriptionRow> => (await h.ctx.repo.subscriptions.find({}))[0]!;
    const orders = async (h: Harness, purpose: PaymentRow['purpose'] = 'renewal') => h.ctx.repo.payments.find({ purpose }, { orderBy: ['createdAt', 'asc'] });
    const round = async (h: Harness, ms = 0) => { h.advance(ms); await h.services.billing.runRenewals(); await h.work(); await h.ctx.alerts.settled(); };
    const about = (m: DevKeptMailer, kind: string) => m.sent.filter((x) => x.key.startsWith(`plan-${kind}-`));
    const hook = async (h: Harness, p: PaymentRow, status: 'Approved' | 'Declined' | 'Pending' = 'Approved', amount = p.amount, transactionId?: string) => {
      const w = h.payments.webhookForOrder({ orderId: p.id, amountHalalas: amount, saveCard: false }, { status, ...(transactionId ? { transactionId } : {}) });
      const r = await h.app.request('/v1/webhooks/edfapay', { method: 'POST', headers: w.headers, body: w.body });
      return { status: r.status, said: ((await r.json()) as { status?: string }).status };
    };
    const alert = async (h: Harness, id: string) => { await h.ctx.alerts.settled(); const a = await h.ctx.repo.alerts.get(id); return a && a.closedAt === null && a.clearSince === null ? a : undefined; };

    describe('a renewal nobody answered', () => {
      it('stays open: not declined, no email that it failed, and not charged again', async () => {
        const { h, mail } = await start();
        const before = await sub(h);
        askable(h, false); loseAnswers(h, 'nothing');
        await round(h, 30 * DAY + MINUTE);
        expect(await orders(h)).toMatchObject([{ status: 'pending' }]);
        expect(await sub(h)).toMatchObject({ status: 'active', periodEnd: before.periodEnd, pastDueEndsAt: null });
        for (let i = 0; i < 10; i++) await round(h, 13 * HOUR);
        expect(h.payments.charges).toHaveLength(1);
        expect(about(mail, 'failed')).toHaveLength(0);
        expect((await sub(h)).status).toBe('active');
      });

      it('is honoured once when its webhook comes, however late and often', async () => {
        const { h, mail } = await start();
        const before = await sub(h);
        askable(h, false); loseAnswers(h, 'paid');
        await round(h, 30 * DAY + MINUTE);
        answerAgain(h);
        await round(h, 13 * HOUR);
        const [o] = await orders(h);
        expect(await hook(h, o!, 'Approved', o!.amount, 'tx-late')).toEqual({ status: 200, said: 'ok' });
        const after = await sub(h);
        // the period runs on from the one before, as if it had been answered at once
        expect(after).toMatchObject({ status: 'active', periodStart: before.periodEnd, periodEnd: before.periodEnd + 30 * DAY });
        expect((await orders(h))[0]).toMatchObject({ status: 'approved', providerTxnId: 'tx-late' });
        await hook(h, o!, 'Approved', o!.amount, 'tx-late'); await hook(h, o!, 'Approved');
        await round(h, DAY);
        expect(await sub(h)).toMatchObject({ periodEnd: after.periodEnd });
        expect(h.payments.charges).toHaveLength(1);
        expect((await orders(h)).filter((p) => p.status === 'approved')).toHaveLength(1);
        expect(about(mail, 'failed')).toHaveLength(0);
        expect(await alert(h, 'payment:unapplied')).toBeUndefined();
      });

      it('is asked about at the gateway: paid renews it, refused makes it past due with the email', async () => {
        for (const [what, status] of [['paid', 'active'], ['refused', 'past_due']] as const) {
          const { h, mail } = await start();
          const before = await sub(h);
          loseAnswers(h, what);
          await round(h, 30 * DAY + MINUTE);
          await round(h, 10 * MINUTE);
          expect(await sub(h)).toMatchObject({ status, periodEnd: before.periodEnd + (what === 'paid' ? 30 * DAY : 0) });
          expect((await orders(h)).map((p) => p.status)).toEqual([what === 'paid' ? 'approved' : 'declined']);
          expect((await orders(h))[0]!.providerTxnId).toEqual(expect.any(String));
          expect(h.payments.charges).toHaveLength(1);
          expect(about(mail, 'failed')).toHaveLength(what === 'paid' ? 0 : 1);
        }
      });

      it('that the gateway doesn’t list is not taken for refused; after a day the owner is told, and settles it by hand', async () => {
        const { h, mail } = await start();
        loseAnswers(h, 'nothing');
        await round(h, 30 * DAY + MINUTE);
        await round(h, 10 * MINUTE);
        expect(await alert(h, 'billing.open')).toBeUndefined();
        const asked = h.payments.asked.length;
        // the gateway limits how often its list is read: an hour apart
        await round(h, 10 * MINUTE);
        expect(h.payments.asked.length).toBe(asked);
        await round(h, DAY);
        const [o] = await orders(h);
        expect((await alert(h, 'billing.open'))!.items.map((i) => i.key)).toEqual([o!.id]);
        expect(h.payments.charges).toHaveLength(1);
        expect((await sub(h)).status).toBe('active');
        // the owner saw at the payment service that nothing was taken: it is an unpaid renewal like any other
        await expect(settleCommand(h.services, [o!.id])).rejects.toThrow(/usage/);
        await expect(settleCommand(h.services, [o!.id, 'paid'])).rejects.toThrow(/usage/);
        expect(await settleCommand(h.services, [o!.id, 'unpaid'])).toContain('not paid');
        await h.work();
        expect((await sub(h)).status).toBe('past_due');
        expect(about(mail, 'failed')).toHaveLength(1);
        // the card is tried again in the next round
        answerAgain(h);
        await round(h);
        expect(await alert(h, 'billing.open')).toBeUndefined();
        expect(h.payments.charges).toHaveLength(2);
        expect((await sub(h)).status).toBe('active');
      });

      it('settled by hand as paid, it renews', async () => {
        const { h } = await start();
        askable(h, false); loseAnswers(h, 'paid');
        await round(h, 30 * DAY + MINUTE);
        await round(h, 2 * DAY);
        const [o] = await orders(h);
        expect(await settleCommand(h.services, [o!.id, 'paid', 'tx-seen'])).toContain('renew');
        expect((await orders(h))[0]).toMatchObject({ status: 'approved', providerTxnId: 'tx-seen' });
        expect(await sub(h)).toMatchObject({ status: 'active' });
        expect((await sub(h)).periodEnd).toBeGreaterThan(h.now());
        await expect(settleCommand(h.services, [o!.id, 'unpaid'])).rejects.toThrow();
      });

      it('that never left this server isn’t the card’s fault: nothing is owed, and it is tried again', async () => {
        const { h, mail } = await start();
        h.payments.chargeRecurring = async () => ({ status: 'unsent', reason: 'ECONNREFUSED' });
        await round(h, 30 * DAY + MINUTE);
        expect(await sub(h)).toMatchObject({ status: 'active', pastDueEndsAt: null });
        expect(await orders(h)).toHaveLength(0);
        expect(await alert(h, 'billing.renewals')).toBeDefined();
        expect(about(mail, 'failed')).toHaveLength(0);
        answerAgain(h);
        await round(h, 10 * MINUTE);
        expect((await orders(h)).map((p) => p.status)).toEqual(['approved']);
        expect(await alert(h, 'billing.renewals')).toBeUndefined();
      });
    });

    describe('a payment that comes after all', () => {
      it('for a renewal written down as declined: the plan renews, and the card isn’t charged again', async () => {
        const { h } = await start();
        const before = await sub(h);
        h.payments.declineCharges = true;
        await round(h, 30 * DAY + MINUTE);
        expect((await sub(h)).status).toBe('past_due');
        h.payments.declineCharges = false;
        const [o] = await orders(h);
        await hook(h, o!); await hook(h, o!);
        expect(await sub(h)).toMatchObject({ status: 'active', pastDueEndsAt: null, periodEnd: before.periodEnd + 30 * DAY });
        await round(h, 13 * HOUR); await round(h, DAY);
        expect(h.payments.charges).toHaveLength(1);
        expect((await orders(h)).map((p) => p.status)).toEqual(['approved']);
      });

      it('once the plan is on hold: the computer comes back, for a whole month from then', async () => {
        const { h, token } = await start();
        h.payments.declineCharges = true;
        await round(h, 30 * DAY + MINUTE);
        await round(h, 3 * DAY + HOUR);
        expect((await sub(h)).status).toBe('on_hold');
        await hook(h, (await orders(h))[0]!);
        await h.work();
        const s = await sub(h);
        expect(s.status).toBe('active');
        expect(Math.abs(s.periodStart - h.now())).toBeLessThan(5000);
        expect((await h.call('GET', '/v1/computer', { token })).json.state).toBe('running');
      });

      it('for a period another order paid meanwhile, or a plan that ended: kept as paid, not applied, and the owner is told what to refund', async () => {
        for (const how of ['retried', 'new card', 'ended'] as const) {
          const { h, token } = await start();
          h.payments.declineCharges = true;
          await round(h, 30 * DAY + MINUTE);
          h.payments.declineCharges = false;
          if (how === 'retried') await round(h, 13 * HOUR);
          else if (how === 'new card') await h.pay((await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } })).json.sessionId);
          else { await h.services.billing.setCancelAtPeriodEnd({ kind: 'account', id: (await sub(h)).ownerId }, true); await round(h, 4 * DAY); }
          const before = await sub(h);
          expect(before.status, how).toBe(how === 'ended' ? 'expired' : 'active');
          const [o] = await orders(h);
          await hook(h, o!, 'Approved', o!.amount, 'tx-lost');
          expect(await sub(h), how).toEqual(before);
          const a = await alert(h, 'payment:unapplied');
          expect(a!.items, how).toEqual([expect.objectContaining({ key: o!.id, text: expect.stringContaining(`refund ${o!.id}`) })]);
          // it can be refunded, and is told once
          await hook(h, o!, 'Approved', o!.amount, 'tx-lost');
          expect((await alert(h, 'payment:unapplied'))!.items).toHaveLength(1);
          expect(await h.services.billing.refund(o!.id)).toMatchObject({ amountHalalas: o!.amount });
          expect(h.payments.refunds.at(-1)!.transactionId).toBe('tx-lost');
        }
      });

      it('of another amount than the order’s is told too', async () => {
        const { h } = await start();
        askable(h, false); loseAnswers(h, 'nothing');
        await round(h, 30 * DAY + MINUTE);
        const [o] = await orders(h);
        expect((await hook(h, o!, 'Approved', 100)).said).toBe('ignored');
        expect((await orders(h))[0]!.status).toBe('pending');
        expect((await alert(h, 'payment:unapplied'))!.items[0]!.text).toContain(o!.id);
      });

      it('for a checkout that was declined first: the plan starts', async () => {
        const h = await harness({}, await make());
        const token = await h.signIn('you@example.com');
        const id = (await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } })).json.sessionId as string;
        await h.pay(id, { status: 'Declined' });
        expect((await h.ctx.repo.payments.get(id))!.status).toBe('declined');
        await h.pay(id); await h.pay(id);
        expect(await h.ctx.repo.payments.get(id)).toMatchObject({ status: 'approved' });
        expect(await sub(h)).toMatchObject({ status: 'active', plan: 'starter' });
        // a refusal that arrives after it changes nothing
        await h.pay(id, { status: 'Declined' });
        expect((await h.ctx.repo.payments.get(id))!.status).toBe('approved');
      });

      it('for a second payment page of a plan paid already: the first stays as it is, the second is told', async () => {
        const h = await harness({}, await make());
        const token = await h.signIn('you@example.com');
        const page = async (plan: string) => (await h.call('POST', '/v1/billing/checkout', { token, body: { plan, interval: 'monthly' } })).json.sessionId as string;
        const [a, b] = [await page('starter'), await page('pro')];
        await h.pay(a);
        const before = await sub(h);
        h.advance(HOUR);
        await h.pay(b);
        expect(await sub(h)).toEqual(before);
        expect((await alert(h, 'payment:unapplied'))!.items.map((i) => i.key)).toEqual([b]);
        expect((await h.services.billing.refund(b)).amountHalalas).toBe(19_900);
      });

      it('for both pages at the same moment: one plan, one told', async () => {
        const h = await harness({}, await make());
        const token = await h.signIn('you@example.com');
        const page = async () => (await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } })).json.sessionId as string;
        const ids = [await page(), await page()];
        const send = ids.map((orderId) => h.payments.webhookFor(orderId, { transactionId: `tx-${orderId}` }));
        const post = async (w: (typeof send)[number]) => (await h.app.request('/v1/webhooks/edfapay', { method: 'POST', headers: w.headers, body: w.body })).status;
        const said = await Promise.all(send.map(post));
        // (one that met the other halfway is asked to come again, as the gateway does)
        for (const [i, s] of said.entries()) if (s !== 200) expect(await post(send[i]!)).toBe(200);
        expect(await h.ctx.repo.subscriptions.count({})).toBe(1);
        expect((await alert(h, 'payment:unapplied'))!.items).toHaveLength(1);
        expect((await h.ctx.repo.payments.find({})).map((p) => p.status)).toEqual(['approved', 'approved']);
      });
    });

    describe('at the same moment', () => {
      it('two workers charge a renewal once', async () => {
        const { h } = await start();
        h.advance(30 * DAY + MINUTE);
        await Promise.all(Array.from({ length: 6 }, () => h.services.billing.runRenewals()));
        expect(h.payments.charges).toHaveLength(1);
        expect((await orders(h)).map((p) => p.status)).toEqual(['approved']);
      });

      it('the answer, its webhook and the look at the gateway renew it once', async () => {
        const { h } = await start();
        const before = await sub(h);
        // the webhook is there before the answer
        h.payments.chargeRecurring = async (req) => {
          h.payments.charges.push(req);
          h.payments.book(req.orderId, req.amountHalalas, 'approved');
          const [o] = await orders(h);
          await Promise.all([hook(h, o!, 'Approved', o!.amount, 'tx-a'), hook(h, o!, 'Approved', o!.amount, 'tx-a')]);
          return { status: 'approved', transactionId: 'tx-a' };
        };
        await round(h, 30 * DAY + MINUTE);
        expect(await sub(h)).toMatchObject({ status: 'active', periodEnd: before.periodEnd + 30 * DAY });
        // and all three together, after an answer that got lost
        const h2 = (await start()).h;
        const first = await sub(h2);
        loseAnswers(h2, 'paid');
        await round(h2, 30 * DAY + MINUTE);
        h2.advance(10 * MINUTE);
        const [o] = await orders(h2);
        await Promise.all([h2.services.billing.runRenewals(), hook(h2, o!), h2.services.billing.runRenewals(), hook(h2, o!)]);
        await round(h2, 2 * MINUTE);
        expect(await sub(h2)).toMatchObject({ status: 'active', periodEnd: first.periodEnd + 30 * DAY });
        expect((await orders(h2)).map((p) => p.status)).toEqual(['approved']);
        expect(h2.payments.charges).toHaveLength(1);
        expect(await alert(h2, 'payment:unapplied')).toBeUndefined();
      });

      it('two plan changes charge the card once', async () => {
        const { h, token } = await start();
        const change = () => h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'pro', interval: 'monthly' } });
        const said = (await Promise.all([change(), change(), change()])).map((r) => r.status).sort();
        expect(said[0]).toBe(200);
        expect(said.slice(1).every((s) => s === 409)).toBe(true);
        expect(h.payments.charges).toHaveLength(1);
        expect((await sub(h)).plan).toBe('pro');
      });
    });

    it('a process that stops right after the charge: the order stays open, and the plan renews when the gateway is asked', async () => {
      const { h } = await start();
      const before = await sub(h);
      const real = h.ctx.repo.changeBilling;
      h.payments.chargeRecurring = async (req) => {
        h.payments.charges.push(req);
        h.payments.book(req.orderId, req.amountHalalas, 'approved');
        h.ctx.repo.changeBilling = async () => { throw new Error('the process stopped'); };
        return { status: 'approved', transactionId: 'x' };
      };
      await round(h, 30 * DAY + MINUTE);
      h.ctx.repo.changeBilling = real; answerAgain(h);
      expect((await orders(h)).map((p) => p.status)).toEqual(['pending']);
      await round(h, 10 * MINUTE);
      expect(await sub(h)).toMatchObject({ status: 'active', periodEnd: before.periodEnd + 30 * DAY });
      expect(h.payments.charges).toHaveLength(1);
    });

    it('a process that stops after the renewal is written and before what follows: that is done later, the offer’s month spent once', async () => {
      const mail = new DevKeptMailer();
      const h = await harness({}, await make(), { keptMailer: mail });
      await subscribe(h, 'you@example.com', { plan: 'pro', interval: 'monthly' });
      const s = await sub(h);
      await h.services.billing.changePlan((await h.ctx.repo.accounts.get(s.ownerId))!, { kind: 'account', id: s.ownerId }, { plan: 'starter', interval: 'monthly' });
      const resize = h.services.computers.resize.bind(h.services.computers);
      h.services.computers.resize = async () => { throw new Error('the process stopped'); };
      await round(h, 30 * DAY + MINUTE);
      expect((await sub(h)).plan).toBe('starter');
      expect((await orders(h))[0]!.status).toBe('pending');
      h.services.computers.resize = resize;
      await round(h, 10 * MINUTE); await h.work();
      expect((await orders(h)).map((p) => p.status)).toEqual(['approved']);
      expect((await h.ctx.repo.computers.find({}))[0]!.shape.memory).toBe(4);
      expect(h.payments.charges).toHaveLength(1);
      expect((await sub(h)).periodEnd).toBe(s.periodEnd + 30 * DAY);
    });

    describe('a plan change nobody answered', () => {
      it('says it is waiting, charges nothing more, and changes the plan when the payment is confirmed', async () => {
        const { h, token } = await start();
        askable(h, false); loseAnswers(h, 'paid');
        h.advance(10 * DAY);
        const ask = (plan = 'pro') => h.call('POST', '/v1/billing/change-plan', { token, body: { plan, interval: 'monthly' } });
        const r = await ask();
        expect(r).toMatchObject({ status: 409, json: { error: { code: 'conflict', message: expect.stringContaining('confirm') } } });
        expect(r.json.error.message).not.toMatch(/declined/);
        answerAgain(h);
        expect((await ask()).status).toBe(409);
        expect((await ask('max')).status).toBe(409);
        expect(h.payments.charges).toHaveLength(1);
        expect((await sub(h)).plan).toBe('starter');
        const [o] = await orders(h, 'upgrade');
        await hook(h, o!); await hook(h, o!); await h.work();
        const s = await sub(h);
        expect(s).toMatchObject({ plan: 'pro', status: 'active' });
        expect(Math.abs(s.periodStart - h.now())).toBeLessThan(5000);
        expect((await h.ctx.repo.computers.find({}))[0]!.shape).toMatchObject({ cpu: 4, memory: 8 });
        expect(h.payments.charges).toHaveLength(1);
        expect((await orders(h, 'upgrade')).map((p) => p.status)).toEqual(['approved']);
      });

      it('holds the renewal back while it is open, and a refusal lets it go on', async () => {
        const { h, token } = await start();
        askable(h, false); loseAnswers(h, 'nothing');
        h.advance(30 * DAY - HOUR);
        await h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'pro', interval: 'monthly' } });
        answerAgain(h);
        await round(h, 2 * HOUR);
        expect(h.payments.charges).toHaveLength(1);
        await hook(h, (await orders(h, 'upgrade'))[0]!, 'Declined');
        await round(h);
        expect(h.payments.charges.map((c) => c.amountHalalas).slice(1)).toEqual([8_900]);
        expect(await sub(h)).toMatchObject({ plan: 'starter', status: 'active' });
      });

      it('approved after it was written down as declined, changes the plan; done otherwise meanwhile, the owner is told', async () => {
        const { h, token } = await start();
        h.payments.declineCharges = true;
        const ask = (plan: string) => h.call('POST', '/v1/billing/change-plan', { token, body: { plan, interval: 'monthly' } });
        expect((await ask('pro')).json.error.message).toMatch(/declined/);
        expect((await ask('max')).status).toBe(409);
        h.payments.declineCharges = false;
        const [pro, max] = await orders(h, 'upgrade');
        await hook(h, pro!);
        expect((await sub(h)).plan).toBe('pro');
        await hook(h, max!);
        expect((await sub(h)).plan).toBe('pro');
        expect((await alert(h, 'payment:unapplied'))!.items.map((i) => i.key)).toEqual([max!.id]);
      });

      it('says so when the gateway couldn’t be reached at all', async () => {
        const { h, token } = await start();
        h.payments.chargeRecurring = async () => ({ status: 'unsent' });
        const r = await h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'pro', interval: 'monthly' } });
        expect(r.status).toBe(409);
        expect(r.json.error.message).toContain('nothing was charged');
        answerAgain(h);
        expect((await h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'pro', interval: 'monthly' } })).status).toBe(200);
      });
    });

    it('a change that costs nothing now waits too, while the trial’s first charge is open', async () => {
      const { h, token } = await start(undefined, { TRIAL_DAYS: '3', TRIAL_PRICE_HALALAS: '100' });
      const yearly = () => h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'starter', interval: 'yearly' } });
      const before = await sub(h);
      askable(h, false); loseAnswers(h, 'paid');
      await h.ctx.repo.subscriptions.update(before.id, { periodEnd: h.now() - MINUTE });
      await round(h);
      expect(h.payments.charges).toHaveLength(1);
      expect((await yearly()).status).toBe(409);
      expect(await sub(h)).toMatchObject({ interval: 'monthly' });
      await hook(h, (await orders(h))[0]!);
      expect(await sub(h)).toMatchObject({ interval: 'monthly', status: 'active', trialEndsAt: null });
      expect(await alert(h, 'payment:unapplied')).toBeUndefined();
    });

    it('seats: added once their payment is confirmed', async () => {
      const { h, token } = await start({ plan: 'team', interval: 'monthly', members: 2, teamName: 'Acme' });
      askable(h, false); loseAnswers(h, 'paid');
      h.advance(DAY);
      const s = await sub(h);
      expect((await h.call('POST', `/v1/teams/${s.ownerId}/billing/change-plan`, { token, body: { plan: 'team', interval: 'monthly', seats: 3 } })).status).toBe(409);
      await hook(h, (await orders(h, 'upgrade'))[0]!);
      expect(await sub(h)).toMatchObject({ seats: 3, periodEnd: s.periodEnd });
    });

    describe('a payer who left the team', () => {
      async function acme() {
        const { h, mail, token: alice } = await start({ plan: 'team', interval: 'monthly', members: 3, teamName: 'Acme' });
        const team = (await sub(h)).ownerId;
        h.advance(4 * MINUTE);
        const bob = await h.signIn('bob@acme.test');
        const id = async (email: string) => (await h.ctx.repo.accounts.one({ email }))!.id;
        await h.ctx.repo.teamMembers.insert({ id: `${team}:${await id('bob@acme.test')}`, teamId: team, accountId: await id('bob@acme.test'), role: 'admin', since: h.now() });
        for (const e of ['you@example.com', 'bob@acme.test']) await h.ctx.repo.accounts.update(await id(e), { locale: 'en' });
        return { h, mail, alice, bob, team, aliceId: await id('you@example.com') };
      }

      it('isn’t charged again, whether they left or were removed; the other admin hears there is no card, and the plan runs its course', async () => {
        for (const how of ['leaves', 'is removed'] as const) {
          const { h, mail, alice, bob, team, aliceId } = await acme();
          const r = how === 'leaves' ? await h.call('POST', `/v1/teams/${team}/leave`, { token: alice, body: {} }) : await h.call('POST', `/v1/teams/${team}/members/${aliceId}/remove`, { token: bob, body: {} });
          expect(r.status, how).toBe(200);
          // what is paid for goes on for the others
          expect(await sub(h)).toMatchObject({ status: 'active', recurringToken: null });
          // nor for more seats
          expect((await h.call('POST', `/v1/teams/${team}/billing/change-plan`, { token: bob, body: { plan: 'team', interval: 'monthly', seats: 4 } })).status).toBe(409);
          await round(h, 30 * DAY + MINUTE);
          expect((await sub(h)).status).toBe('past_due');
          expect(about(mail, 'failed').map((m) => m.to)).toEqual(['bob@acme.test']);
          expect(about(mail, 'failed')[0]!.text).toContain('there is no saved card we can charge');
          await round(h, 13 * HOUR); await round(h, 3 * DAY);
          expect((await sub(h)).status).toBe('on_hold');
          expect(h.payments.charges, how).toHaveLength(0);
        }
      });

      it('nor one who left before this was put right, whose card is still kept', async () => {
        const { h, team, aliceId } = await acme();
        await h.ctx.repo.teamMembers.delete(`${team}:${aliceId}`);
        expect((await sub(h)).recurringToken).toEqual(expect.any(String));
        await round(h, 30 * DAY + MINUTE); await round(h, 13 * HOUR);
        expect(h.payments.charges).toHaveLength(0);
      });

      it('someone else leaving changes nothing for the one who pays', async () => {
        const { h, bob, team } = await acme();
        expect((await h.call('POST', `/v1/teams/${team}/leave`, { token: bob, body: {} })).status).toBe(200);
        await round(h, 30 * DAY + MINUTE);
        expect(h.payments.charges).toHaveLength(1);
        expect((await sub(h)).status).toBe('active');
      });
    });

    describe('a renewal cancelled while its payment is owed', () => {
      const cancel = async (h: Harness, on: boolean) => h.services.billing.setCancelAtPeriodEnd({ kind: 'account', id: (await sub(h)).ownerId }, on);

      it('isn’t tried again: it works to the day they were told, then ends and is kept as any plan that ends', async () => {
        const { h, mail, token } = await start();
        await h.ctx.repo.accounts.update((await sub(h)).ownerId, { locale: 'en' });
        h.payments.declineCharges = true;
        await round(h, 30 * DAY + MINUTE);
        const owed = await sub(h);
        await cancel(h, true); await h.work();
        h.payments.declineCharges = false;
        expect(about(mail, 'cancelled')).toHaveLength(1);
        expect(about(mail, 'cancelled')[0]!.text).toContain('we won’t charge for this plan again');
        for (let i = 0; i < 4; i++) await round(h, 13 * HOUR);
        expect(h.payments.charges).toHaveLength(1);
        expect(await sub(h)).toMatchObject({ status: 'past_due', pastDueEndsAt: owed.pastDueEndsAt });
        await round(h, DAY);
        expect(h.payments.charges).toHaveLength(1);
        expect(await sub(h)).toMatchObject({ status: 'expired', endedAt: expect.any(Number) });
        const c = (await h.call('GET', '/v1/computer', { token })).json;
        expect(c.state).toBe('export-only');
        expect(Math.abs(c.exportUntil - (h.now() + 60 * DAY))).toBeLessThan(MINUTE);
      });

      it('taken back, the card is tried again', async () => {
        const { h } = await start();
        h.payments.declineCharges = true;
        await round(h, 30 * DAY + MINUTE);
        await cancel(h, true); await round(h, 13 * HOUR);
        h.payments.declineCharges = false;
        await cancel(h, false); await round(h, HOUR);
        expect(h.payments.charges).toHaveLength(2);
        expect((await sub(h)).status).toBe('active');
      });

      it('with a charge still open: paid, the month is theirs and it ends after it; unknown for a day, it ends', async () => {
        for (const paid of [true, false]) {
          const { h, mail } = await start();
          const before = await sub(h);
          askable(h, false); loseAnswers(h, 'paid');
          await round(h, 30 * DAY + MINUTE);
          answerAgain(h);
          await cancel(h, true); await round(h, HOUR);
          expect((await sub(h)).status).toBe('active');
          if (paid) {
            await hook(h, (await orders(h))[0]!);
            expect(await sub(h)).toMatchObject({ status: 'active', cancelAtPeriodEnd: true, periodEnd: before.periodEnd + 30 * DAY });
            await round(h, 30 * DAY);
          } else {
            await round(h, DAY);
            await hook(h, (await orders(h))[0]!);
            expect(await alert(h, 'payment:unapplied')).toBeDefined();
          }
          expect((await sub(h)).status).toBe('expired');
          expect(h.payments.charges).toHaveLength(1);
          expect(about(mail, 'failed')).toHaveLength(0);
        }
      });

      it('the account page says until when it works, in both languages', async () => {
        const { h, token } = await start();
        h.payments.declineCharges = true;
        await round(h, 30 * DAY + MINUTE);
        const portal = (await h.call('POST', '/v1/billing/portal', { token, body: {} })).json.url as string;
        const cookie = (await h.call('GET', portal.replace('https://api.test', ''))).res.headers.get('set-cookie')!.split(';')[0]!;
        const page = async (path: string, lang: string) => (await h.call('GET', path, { headers: { cookie, 'accept-language': lang } })).json as string;
        const day = (lang: string) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { dateStyle: 'long', timeZone: 'Asia/Riyadh' }).format(until);
        const until = (await sub(h)).pastDueEndsAt!;
        expect(await page('/account?ask=cancel', 'en')).toContain(`until ${day('en')}`);
        await cancel(h, true);
        for (const lang of ['en', 'ar']) expect(await page('/account', lang), lang).toContain(day(lang));
        expect(await page('/account', 'en')).toContain('We won’t charge your card again');
        expect(await page('/account', 'ar')).toContain('لن يُخصم من البطاقة');
      });
    });
  });
}

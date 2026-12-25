/**
 * What the owner decided on 2026-12-25: all of what a plan's current period was paid with, given back, ends the plan at once,
 * and part of it changes nothing; an admin who pays for a team and is made a member or suspended has their card taken off
 * by itself, and is written to, as are the admins who are left. In memory, and on Postgres when DATABASE_URL is set.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { DevKeptMailer } from '../src/adapters/messaging';
import { mailDate } from '../src/adapters/messaging/template';
import { refundCommand } from '../src/admin/refund';
import { memoryRepo, pgRepo, type Repo } from '../src/db/repo';
import type { PaymentRow, SubscriptionRow } from '../src/db/tables';
import { CHANGE_WORDS } from '../src/services/billing';
import { DAY, MINUTE } from '../src/util';
import { harness, pgSchemaUrl, type Harness } from './helpers';

const HOUR = 60 * MINUTE;
const repos: Repo[] = [];
afterAll(async () => { for (const r of repos) await r.close(); });

/** every write counts, and from the `crashAt`th on nothing this process does arrives anywhere; `undo`: another process goes on */
function mortal(h: Harness, crashAt: number) {
  let n = 0, dead = false, inside = false;
  const undo: (() => void)[] = [];
  for (const target of [...Object.values(h.ctx.repo), h.ctx.repo] as Record<string, unknown>[]) {
    for (const m of ['insert', 'update', 'delete', 'deleteWhere', 'changePayment', 'changeBilling', 'changeAlert', 'beat']) {
      const f = target?.[m];
      if (typeof f !== 'function') continue;
      target[m] = async (...a: unknown[]) => {
        // (one step of two rows is one write: in memory it goes through the tables' own, at once)
        if (inside) return (f as (...x: unknown[]) => unknown).apply(target, a);
        n += 1;
        if (dead || n === crashAt) { dead = true; throw new Error('the process died'); }
        inside = m === 'changeBilling';
        try { return (f as (...x: unknown[]) => unknown).apply(target, a); } finally { inside = false; }
      };
      undo.push(() => { target[m] = f; });
    }
  }
  return { undo: () => { for (const f of undo) f(); }, writes: () => n };
}

for (const [name, make] of [['memory', async () => memoryRepo()], ...(process.env.DATABASE_URL ? [['postgres', async () => { const r = await pgRepo((await pgSchemaUrl())!); repos.push(r); return r; }] as const] : [])] as [string, () => Promise<Repo>][]) {
  describe(`refunds and cards (${name})`, () => {
    async function start(env: Record<string, string> = {}) {
      const mail = new DevKeptMailer();
      return { h: await harness(env, await make(), { keptMailer: mail }), mail };
    }
    const person = async (h: Harness, email: string, locale = 'en') => { const token = await h.signIn(email); const a = (await h.ctx.repo.accounts.one({ email }))!; await h.ctx.repo.accounts.update(a.id, { locale }); return { token, id: a.id }; };
    const page = async (h: Harness, token: string, body: Record<string, unknown> = { plan: 'starter', interval: 'monthly' }) => {
      const r = await h.call('POST', '/v1/billing/checkout', { token, body });
      expect(r.status, JSON.stringify(r.json)).toBe(200);
      return r.json.sessionId as string;
    };
    const order = async (h: Harness, o: string): Promise<PaymentRow> => (await h.ctx.repo.payments.get(o))!;
    const sub = async (h: Harness): Promise<SubscriptionRow> => (await h.ctx.repo.subscriptions.find({}))[0]!;
    const computer = async (h: Harness) => (await h.ctx.repo.computers.find({}))[0]!;
    const round = async (h: Harness, ms = 0) => { h.advance(ms); await h.services.billing.runRenewals(); await h.work(); await h.ctx.alerts.settled(); };
    const mails = (m: DevKeptMailer, kind: string) => m.sent.filter((x) => x.key.startsWith(`plan-${kind}-`));
    const refund = async (h: Harness, ...args: string[]) => { const before: string[] = []; const after = await refundCommand(h.services, args, (l) => before.push(l)); await h.work(); return { before: before.join('\n'), after }; };
    async function customer(plan = 'starter', env: Record<string, string> = {}) {
      const { h, mail } = await start(env);
      const you = await person(h, 'you@example.com');
      const o = await page(h, you.token, { plan, interval: 'monthly' });
      await h.pay(o); await h.work();
      expect((await computer(h)).state).toBe('running');
      return { h, mail, ...you, o };
    }
    /** the plan is over: no card, no change that waits, the computer stopped and kept 60 days from `at` */
    const over = async (h: Harness, at: number) => {
      const s = await sub(h);
      expect(s).toMatchObject({ status: 'expired', recurringToken: null, scheduledChange: null });
      expect(Math.abs(s.endedAt! - at)).toBeLessThan(HOUR);
      const c = await computer(h);
      expect(c.state).toBe('export-only');
      expect(Math.abs(c.exportUntil! - at - 60 * DAY)).toBeLessThan(HOUR);
      expect(await h.ctx.repo.subscriptionOffers.count({})).toBe(0);
    };

    /* ------------------------------------------------------------ all of it goes back */

    describe('all of a payment goes back', () => {
      it('ends the plan at once: no charge, no card, no change that waits; the files go after 60 days', async () => {
        const { h, mail, token, o } = await customer('pro');
        expect((await h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'starter', interval: 'monthly' } })).json.when).toBe('scheduled');
        expect((await sub(h)).scheduledChange).not.toBeNull();
        const at = h.now();
        const said = await refund(h, o);
        expect(said.before).toContain('the Pro plan ends: nothing more is charged');
        expect(said.before).toContain('kept for 60 days');
        expect(said.after).toMatch(new RegExp(`^refunded 19900 halalas of ${o} \\(refund ref_1\\)\\nthe plan has ended; its files are kept until \\d{4}-\\d\\d-\\d\\d$`));
        await over(h, at);
        expect((await order(h, o)).meta.ended).toBe((await sub(h)).endedAt);
        expect((await h.call('GET', '/v1/account', { token })).json).toMatchObject({ status: 'ended', exportUntil: (await computer(h)).exportUntil });
        for (let i = 0; i < 3; i++) await round(h, 20 * DAY - MINUTE);
        expect(h.payments.charges).toEqual([]);
        expect(h.compute.boxes.size).toBe(1);
        h.advance(HOUR); await h.worker.schedule(); await h.work();
        expect(h.compute.boxes.size).toBe(0);
        expect(mails(mail, 'refund')).toHaveLength(1);
      });

      it('the email says it ended, until when the files are kept and how to come back, in both languages', async () => {
        for (const l of ['en', 'ar']) {
          const { h, mail, id, o } = await customer();
          await h.ctx.repo.accounts.update(id, { locale: l });
          await refund(h, o);
          const [m] = mails(mail, 'refund');
          const until = mailDate((await computer(h)).exportUntil!, l as 'en' | 'ar');
          if (l === 'en') {
            expect(m!.text).toContain('Your plan ended with this refund.');
            expect(m!.text).toContain(`We keep your agents and files until ${until}, then delete them. To come back before then, open Labib, go to Settings › Billing`);
          } else expect(m!.text).toContain(`نحفظ وكلاءك وملفاتك حتى ${until} ثم نحذفها. للعودة قبل ذلك افتح لبيب`);
          expect(m!.text).not.toMatch(/still active|ما زالت/);
        }
      });

      it('bought again, the plan and the same computer with its files are theirs as before, and the old refund ends nothing more', async () => {
        for (const wait of [0, 3 * DAY]) {
          const { h, mail, token, o } = await customer();
          const box = (await computer(h)).providerId;
          // (wait 0: before the computer was even stopped)
          if (wait) await refund(h, o); else await refundCommand(h.services, [o]);
          h.advance(wait);
          const again = await page(h, token);
          await h.pay(again); await h.work();
          expect(await sub(h)).toMatchObject({ status: 'active', recurringToken: `tok_${again}`, endedAt: null });
          expect(await computer(h)).toMatchObject({ state: 'running', providerId: box });
          // what was left of the refund to do, done again
          await h.ctx.repo.payments.update(o, { refundDue: h.now() - HOUR });
          for (let i = 0; i < 3; i++) await round(h, 20 * DAY);
          expect(await sub(h)).toMatchObject({ status: 'active' });
          expect((await computer(h)).providerId).toBe(box);
          expect(h.payments.charges.length).toBeGreaterThan(0);
          expect(mails(mail, 'refund')).toHaveLength(1);
          if (!wait) expect(mails(mail, 'refund')[0]!.text).not.toMatch(/ended|still active/);
        }
      });

      it('a computer that could never be made: the plan ends, and buying again makes one', async () => {
        const { h } = await start();
        const you = await person(h, 'you@example.com');
        const o = await page(h, you.token);
        await h.pay(o);
        const c = await computer(h);
        await h.ctx.repo.jobs.deleteWhere({ kind: 'computer.create' });
        await h.ctx.repo.computers.update(c.id, { state: 'failed' });
        await refund(h, o);
        expect((await sub(h)).status).toBe('expired');
        await h.pay(await page(h, you.token)); await h.work();
        expect(await computer(h)).toMatchObject({ state: 'running', providerId: expect.any(String) });
      });

      it('a plan with a payment owed, on hold, or whose renewal was cancelled ends too', async () => {
        for (const status of ['past_due', 'on_hold', 'cancelled'] as const) {
          const { h, o } = await customer();
          if (status === 'cancelled') await h.ctx.repo.subscriptions.update((await sub(h)).id, { cancelAtPeriodEnd: true });
          else {
            h.payments.declineCharges = true;
            await round(h, 30 * DAY + MINUTE);
            if (status === 'on_hold') { for (let i = 0; i < 4; i++) await round(h, DAY); expect((await computer(h)).state).toBe('on-hold'); }
            expect((await sub(h)).status).toBe(status);
          }
          const charges = h.payments.charges.length;
          const at = h.now();
          await refund(h, o);
          await over(h, at);
          await round(h, DAY);
          expect(h.payments.charges).toHaveLength(charges);
        }
      });

      it('a renewal’s: the period it paid for ends', async () => {
        const { h } = await customer();
        await round(h, 30 * DAY + MINUTE);
        const r = (await h.ctx.repo.payments.one({ purpose: 'renewal' }))!;
        const at = h.now();
        await refund(h, r.id);
        await over(h, at);
      });
    });

    /* ----------------------------------------------------------- what ends nothing */

    describe('the plan goes on', () => {
      const same = async (h: Harness, f: () => Promise<unknown>) => { const before = await sub(h); await f(); expect(await sub(h)).toEqual(before); expect((await computer(h)).state).toBe('running'); };

      it('after part of a payment, and says so', async () => {
        const { h, mail, o } = await customer();
        let said = { before: '', after: '' };
        await same(h, async () => { said = await refund(h, o, '8899'); });
        expect(said.before).toBe('Only part of the payment goes back, so the plan stays as it is.');
        expect(said.after).not.toContain('ended');
        expect(mails(mail, 'refund')[0]!.text).toContain('Your plan is still active and renews on');
        await round(h, 30 * DAY + MINUTE);
        expect(h.payments.charges).toHaveLength(1);
      });

      it('after an older payment, while a newer period is paid, also when that renewal is still being finished', async () => {
        const { h, mail, o } = await customer();
        await round(h, 30 * DAY + MINUTE);
        const r = (await h.ctx.repo.payments.one({ purpose: 'renewal' }))!;
        await h.ctx.repo.payments.update(r.id, { status: 'pending' });
        await same(h, async () => expect((await refund(h, o)).before).toContain('A newer payment pays for the plan now'));
        expect(mails(mail, 'refund')[0]!.text).toContain('still active');
      });

      it('after a plan change’s extra charge; the plan’s own payment then ends it, and names what isn’t refunded with it', async () => {
        for (const first of ['upgrade', 'checkout']) {
          const { h, token, o } = await customer();
          h.advance(3 * DAY);
          expect((await h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'pro', interval: 'monthly' } })).status).toBe(200);
          await h.work();
          const up = (await h.ctx.repo.payments.one({ purpose: 'upgrade' }))!;
          if (first === 'upgrade') {
            await same(h, async () => expect((await refund(h, up.id)).before).toContain('It paid for a plan change.'));
            expect((await sub(h)).plan).toBe('pro');
          }
          const at = h.now();
          const { before } = await refund(h, o);
          expect(before.includes(`Not refunded with it: order ${up.id}, ${up.amount} halalas`)).toBe(first === 'checkout');
          await over(h, at);
          if (first === 'checkout') expect((await refund(h, up.id)).before).toBe('Its plan has ended already.');
        }
      });

      it('after an hour of voice', async () => {
        const { h, token } = await customer();
        const o = (await h.call('POST', '/v1/voice/checkout', { token, body: {} })).json.sessionId as string;
        await h.pay(o);
        expect((await order(h, o)).status).toBe('approved');
        await same(h, async () => expect((await refund(h, o)).before).toContain('No plan changes.'));
      });

      it('after a payment that came for an account being deleted went back by itself', async () => {
        const { h, token, id } = await customer();
        const s = await sub(h);
        // the plan is owed, and its page is paid only after the person asked for deletion
        await h.ctx.repo.subscriptions.update(s.id, { status: 'past_due', pastDueEndsAt: h.now() + 3 * DAY });
        const late = await page(h, token);
        await h.ctx.repo.accountDeletions.insert({ id, askedAt: h.now(), deleteAt: h.now() + 14 * DAY, by: 'person', unproved: false, status: 'waiting', stopped: [], startedAt: null, doneAt: null });
        await same(h, async () => { await h.pay(late); await h.work(); });
        expect((await order(h, late)).meta).toMatchObject({ leaving: true, refund: { amountHalalas: 8_900 } });
        expect((await order(h, late)).meta.ended).toBeUndefined();
      });

      it('when it is a free one by now', async () => {
        const { h, id, o } = await customer();
        await h.services.billing.giveFree(id, { plan: 'starter', until: null, by: 'owner@example.com', host: null }); await h.work();
        await same(h, async () => expect((await refund(h, o)).before).toContain('a free one now'));
      });

      it('when another payment began a new period this very moment and isn’t marked paid yet', async () => {
        const { h, token, o } = await customer();
        await h.ctx.repo.subscriptions.update((await sub(h)).id, { status: 'on_hold' });
        const next = await page(h, token);
        const real = h.services.computers.ensure;
        h.services.computers.ensure = async () => { throw new Error('the process died'); };
        await h.pay(next);
        h.services.computers.ensure = real;
        expect(await order(h, next)).toMatchObject({ status: 'pending', subscriptionId: null });
        expect((await sub(h)).status).toBe('active');
        await refund(h, o);
        expect((await sub(h)).status).toBe('active');
      });
    });

    /* ------------------------------------------------------------- when it isn't known at once */

    describe('the refund’s answer', () => {
      it('comes later, from the gateway’s list: the plan ends then, and isn’t charged or changed meanwhile', async () => {
        const { h, mail, token, o } = await customer();
        h.advance(30 * DAY - 5 * MINUTE);
        h.payments.refundFails = 'lost';
        await expect(refundCommand(h.services, [o])).rejects.toThrow(/no answer/);
        h.payments.refundFails = null;
        expect((await sub(h)).status).toBe('active');
        const change = await h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'pro', interval: 'monthly' } });
        expect(change.json.error.message).toBe(CHANGE_WORDS.earlier);
        // the renewal is due, and the list can't be read
        h.payments.listDown = true;
        await round(h, 10 * MINUTE);
        expect(await sub(h)).toMatchObject({ status: 'active' });
        h.payments.listDown = false;
        const at = h.now() + HOUR;
        await round(h, HOUR);
        await over(h, at);
        expect(h.payments.charges).toEqual([]);
        expect(mails(mail, 'refund')[0]!.text).toContain('Your plan ended with this refund.');
      });

      it('never comes, and it wasn’t made: once the owner sends it again, the plan ends', async () => {
        const { h, o } = await customer();
        h.payments.refundFails = 'unknown';
        await expect(refundCommand(h.services, [o])).rejects.toThrow();
        h.payments.refundFails = null;
        await round(h, 2 * HOUR);
        expect((await sub(h)).status).toBe('active');
        const at = h.now();
        await refund(h, o, 'again');
        await over(h, at);
      });

      it('refused: nothing changed, and the plan renews', async () => {
        const { h, o } = await customer();
        h.payments.refundFails = 'refused';
        await expect(refundCommand(h.services, [o])).rejects.toThrow();
        await round(h, 30 * DAY + MINUTE);
        expect(await sub(h)).toMatchObject({ status: 'active' });
        expect(h.payments.charges).toHaveLength(1);
      });

      it('“done” ends it as well, and “done” for a part doesn’t', async () => {
        const whole = await customer();
        const at = whole.h.now();
        const said = await refund(whole.h, whole.o, 'done');
        expect(said.before).toContain('the Starter plan ends');
        expect(said.after).toMatch(/^written down as refunded: 8900 halalas.+\nthe plan has ended/);
        expect(whole.h.payments.refunds).toEqual([]);
        await over(whole.h, at);
        const part = await customer();
        await refund(part.h, part.o, '500', 'done');
        expect((await sub(part.h)).status).toBe('active');
      });

      it('two at the same moment: one refund, one end, one email', async () => {
        const { h, mail, o } = await customer();
        const at = h.now();
        const said = await Promise.allSettled([refundCommand(h.services, [o]), refundCommand(h.services, [o])]);
        expect(said.filter((s) => s.status === 'fulfilled')).toHaveLength(1);
        await Promise.all([round(h, 10 * MINUTE), h.services.billing.runRenewals()]);
        await over(h, at);
        expect(h.payments.refunds).toHaveLength(1);
        expect(mails(mail, 'refund')).toHaveLength(1);
      });

      it('and the server stops at any write: the plan is ended and told once, and never charged', async () => {
        const run = async (crashAt: number) => {
          const { h, mail, o } = await customer();
          // at the end of the period, so a renewal is due when the server is back
          h.advance(30 * DAY - MINUTE);
          const at = h.now();
          const m = mortal(h, crashAt);
          await refundCommand(h.services, [o]).catch(() => undefined);
          m.undo();
          const sent = h.payments.refunds.length > 0;
          for (let i = 0; i < 4; i++) await round(h, 10 * MINUTE);
          if (sent) {
            await over(h, at);
            expect(h.payments.charges).toEqual([]);
            expect(mails(mail, 'refund')).toHaveLength(1);
            expect(mails(mail, 'refund')[0]!.text).toContain('Your plan ended with this refund.');
            expect((await order(h, o)).refundDue ?? null).toBeNull();
          }
          expect(h.payments.refunds.length).toBeLessThanOrEqual(1);
          return m.writes();
        };
        const writes = await run(-1);
        expect(writes).toBeGreaterThan(6);
        for (let i = 1; i <= writes; i++) await run(i);
      }, 120_000);
    });

    /* ---------------------------------------------------------------------- teams */

    /** Alice made the team; Bob, an admin then, paid for it with his card; Cara is a third admin, Dan a member */
    async function acme() {
      const { h, mail } = await start();
      const alice = await person(h, 'alice@example.com');
      const first = await page(h, alice.token, { plan: 'business', interval: 'monthly', members: 5, teamName: 'Acme' });
      await h.pay(first); await h.work();
      const team = (await sub(h)).ownerId;
      const add = async (email: string, role: 'admin' | 'member') => { const p = await person(h, email); h.advance(MINUTE); await h.ctx.repo.teamMembers.insert({ id: `${team}:${p.id}`, teamId: team, accountId: p.id, role, since: h.now() }); return p; };
      const [bob, cara] = [await add('bob@example.com', 'admin'), await add('cara@example.com', 'admin')];
      await add('dan@example.com', 'member');
      await h.ctx.repo.subscriptions.update((await sub(h)).id, { status: 'on_hold' });
      const pay = async (who: { id: string }) => { const { sessionId } = await h.services.billing.payOwed((await h.ctx.repo.accounts.get(who.id))!, { kind: 'team', id: team }); await h.pay(sessionId); await h.work(); return sessionId; };
      const o = await pay(bob);
      expect((await sub(h)).recurringToken).toBe(`tok_${o}`);
      mail.sent.length = 0;
      const post = (who: { token: string }, path: string, body: unknown) => h.call('POST', `/v1/teams/${team}${path}`, { token: who.token, body });
      const change = (how: 'member' | 'suspended') => (how === 'member' ? post(alice, `/members/${bob.id}/role`, { role: 'member' }) : post(alice, `/members/${bob.id}/suspend`, { suspended: true }));
      return { h, mail, alice, bob, cara, team, o, pay, post, change };
    }
    const to = (m: DevKeptMailer) => mails(m, 'cardOff').map((x) => x.to).sort();

    it('a team’s payment, all of it back: its plan ends, kept 60 days, and it can be bought again; one its owner deletes meanwhile is kept six months', async () => {
      const x = await acme();
      const at = x.h.now();
      await refund(x.h, x.o);
      await over(x.h, at);
      const [m] = mails(x.mail, 'refund');
      expect(m!.to).toBe('bob@example.com');
      expect(m!.text).toContain('Acme’s plan ended with this refund. The team’s cloud computer stops');
      expect(m!.text).toContain('To start the plan again before then, write to support@labib.bot.');
      expect((await x.h.ctx.repo.teamMembers.count({ teamId: x.team }))).toBe(4);
      const r = await x.post(x.alice, '/archive', {});
      expect(r.status).toBe(200);
      await x.h.ctx.repo.payments.update(x.o, { refundDue: x.h.now() });
      await round(x.h, 5 * MINUTE);
      expect((await computer(x.h)).exportUntil).toBe(r.json.purgeAt);
      const back = await x.post(x.alice, '/restore', {});
      await x.h.pay(back.json.sessionId); await x.h.work();
      expect((await sub(x.h)).status).toBe('active');
      expect((await computer(x.h)).state).toBe('running');
    });

    describe('the admin whose card pays for a team', () => {
      for (const how of ['member', 'suspended'] as const) {
        it(`${how === 'member' ? 'made a member' : 'suspended'}: the card goes with it, nothing is charged, the plan runs its course, and each is told once`, async () => {
          const x = await acme();
          const before = await sub(x.h);
          for (let i = 0; i < 2; i++) expect((await x.change(how)).status).toBe(200);
          expect(await sub(x.h)).toMatchObject({ status: 'active', recurringToken: null, periodEnd: before.periodEnd, cancelAtPeriodEnd: false });
          await x.h.work(); await round(x.h, HOUR);
          expect(to(x.mail)).toEqual(['alice@example.com', 'bob@example.com', 'cara@example.com']);
          const said = (who: string) => mails(x.mail, 'cardOff').find((m) => m.to === who)!.text;
          expect(said('alice@example.com')).toContain(`The plan is paid until ${mailDate(before.periodEnd, 'en')} and can’t renew by itself.`);
          expect(said('alice@example.com')).toContain(`stops on ${mailDate(before.periodEnd + 3 * DAY, 'en')}`);
          expect(said('bob@example.com')).toContain('We won’t charge it for this team again.');
          expect(said('bob@example.com')).not.toContain('has to pay');
          // an admin again: their card doesn't come back by itself
          if (how === 'member') await x.post(x.alice, `/members/${x.bob.id}/role`, { role: 'admin' });
          else await x.post(x.alice, `/members/${x.bob.id}/suspend`, { suspended: false });
          expect((await sub(x.h)).recurringToken).toBeNull();
          await round(x.h, 30 * DAY);
          expect(x.h.payments.charges).toEqual([]);
          expect((await sub(x.h)).status).toBe('past_due');
          // another admin pays, and it goes on with that card
          const o = await x.pay(x.cara);
          await round(x.h, 30 * DAY + MINUTE);
          expect(x.h.payments.charges).toEqual([expect.objectContaining({ recurringToken: `tok_${o}` })]);
          expect(to(x.mail)).toHaveLength(3);
        });

        it(`${how}: the server stops at any write, and doing it again finishes it, with one email each`, async () => {
          const run = async (crashAt: number) => {
            const x = await acme();
            const m = mortal(x.h, crashAt);
            await x.change(how);
            m.undo();
            // (no place changed and the card still there, or no card)
            const half = await x.h.ctx.repo.teamMembers.get(`${x.team}:${x.bob.id}`);
            const off = !!(await x.h.ctx.repo.teamMemberStates.get(`${x.team}:${x.bob.id}`))?.suspendedAt;
            if (half!.role === 'member' || off) expect((await sub(x.h)).recurringToken).toBeNull();
            await x.h.work(); x.h.advance(HOUR); await x.h.work();
            expect((await x.change(how)).status).toBe(200);
            await x.h.work(); await round(x.h, HOUR);
            expect((await sub(x.h)).recurringToken).toBeNull();
            expect(to(x.mail)).toEqual(['alice@example.com', 'bob@example.com', 'cara@example.com']);
            await round(x.h, 31 * DAY);
            expect(x.h.payments.charges).toEqual([]);
            return m.writes();
          };
          const writes = await run(-1);
          expect(writes).toBeGreaterThan(4);
          for (let i = 1; i <= writes; i++) await run(i);
        }, 120_000);
      }

      it('someone whose card it isn’t: nothing goes and nobody is written to; nor for a plan that already has no card', async () => {
        const x = await acme();
        expect((await x.post(x.alice, `/members/${x.cara.id}/role`, { role: 'member' })).status).toBe(200);
        expect((await sub(x.h)).recurringToken).not.toBeNull();
        await x.h.services.billing.takeCardOff(x.bob.id, x.team);
        await x.change('member'); await x.h.work(); await round(x.h, HOUR);
        expect(to(x.mail)).toEqual([]);
      });

      it('with the renewal cancelled only its person is told; with a payment owed or on hold the admins are told what is due', async () => {
        const cancelled = await acme();
        await cancelled.h.ctx.repo.subscriptions.update((await sub(cancelled.h)).id, { cancelAtPeriodEnd: true });
        await cancelled.change('member'); await cancelled.h.work();
        expect(to(cancelled.mail)).toEqual(['bob@example.com']);
        for (const [status, words] of [['past_due', 'The payment for the plan is due. An admin has to pay with a card before'], ['on_hold', 'the team’s cloud computer is stopped']] as const) {
          const x = await acme();
          await x.h.ctx.repo.subscriptions.update((await sub(x.h)).id, { status, pastDueEndsAt: x.h.now() + 2 * DAY });
          await x.change('member'); await x.h.work();
          expect(mails(x.mail, 'cardOff').find((m) => m.to === 'alice@example.com')!.text).toContain(words);
        }
      });

      it('an admin who paid with another card before the email went isn’t told that there is none', async () => {
        const x = await acme();
        await x.change('member');
        await x.h.ctx.repo.subscriptions.update((await sub(x.h)).id, { recurringToken: 'tok-new' });
        await x.h.work();
        expect(to(x.mail)).toEqual(['bob@example.com']);
      });

      it('made a member while the payment page is open, and paid then: the team has its month, the card isn’t kept', async () => {
        const x = await acme();
        await x.h.ctx.repo.subscriptions.update((await sub(x.h)).id, { status: 'on_hold' });
        const { sessionId } = await x.h.services.billing.payOwed((await x.h.ctx.repo.accounts.get(x.bob.id))!, { kind: 'team', id: x.team });
        await x.change('member');
        await x.h.pay(sessionId); await x.h.work();
        expect(await sub(x.h)).toMatchObject({ status: 'active', recurringToken: null });
        await round(x.h, 31 * DAY);
        expect(x.h.payments.charges).toEqual([]);
      });

      it('the only admin can’t be made a member or suspended; a team left with none all the same is charged to nobody, and nothing fails', async () => {
        const x = await acme();
        await x.change('member');
        await x.post(x.alice, `/members/${x.cara.id}/role`, { role: 'member' });
        expect((await x.post(x.alice, `/members/${x.alice.id}/role`, { role: 'member' })).json.error.code).toBe('last_admin');
        expect((await x.post(x.alice, `/members/${x.alice.id}/suspend`, { suspended: true })).status).toBe(400);
        // two admins who demote each other at the same moment
        const y = await acme();
        await y.h.ctx.repo.teamMembers.update(`${y.team}:${y.cara.id}`, { role: 'member' });
        await y.h.ctx.repo.teamMembers.update(`${y.team}:${y.alice.id}`, { role: 'member' });
        await y.h.services.billing.dropCard(y.team, y.bob.id);
        await y.h.ctx.repo.teamMembers.update(`${y.team}:${y.bob.id}`, { role: 'member' });
        await y.h.work();
        expect(to(y.mail)).toEqual(['bob@example.com']);
        for (let i = 0; i < 6; i++) await round(y.h, i ? DAY : 30 * DAY + MINUTE);
        expect((await sub(y.h)).status).toBe('on_hold');
        expect((await computer(y.h)).state).toBe('on-hold');
        expect(y.h.payments.charges).toEqual([]);
        expect((await y.h.ctx.repo.alerts.find({ closedAt: null })).map((a) => a.id)).toEqual([]);
      });
    });
  });
}

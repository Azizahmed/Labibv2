/**
 * The emails about a plan and its money (services/planNews.ts, planMail.ts): each goes once, to who pays, in their language,
 * with the facts of that moment, and one that can't be sent leaves the payment, the renewal or the refund as it was.
 */
import { describe, expect, it } from 'vitest';
import { DevKeptMailer, type KeptMessage } from '../src/adapters/messaging';
import { mailDate } from '../src/adapters/messaging/template';
import { MailError } from '../src/adapters/messaging/mailer';
import type { SubscriptionRow } from '../src/db/tables';
import { DAY, MINUTE } from '../src/util';
import { harness, subscribe, type Harness } from './helpers';

/** an email service that can be made to fail, and that counts what it is asked */
class Mailer extends DevKeptMailer {
  asked = 0;
  fail: MailError | null = null;
  override async sendKept(m: KeptMessage): Promise<void> { this.asked += 1; if (this.fail) throw this.fail; await super.sendKept(m); }
}
const HOUR = 60 * MINUTE;
async function start(env: Record<string, string> = {}): Promise<{ h: Harness; mail: Mailer }> {
  const mail = new Mailer();
  return { h: await harness(env, undefined, { keptMailer: mail }), mail };
}
const sub = async (h: Harness): Promise<SubscriptionRow> => (await h.ctx.repo.subscriptions.find({}))[0]!;
/** time passes and the worker does what is due */
async function later(h: Harness, ms: number): Promise<void> { h.advance(ms); await h.worker.schedule(); await h.work(); await h.work(); }
const about = (m: Mailer, kind: string) => m.sent.filter((x) => x.key.startsWith(`plan-${kind}-`));
const speaks = async (h: Harness, email: string, locale: string | null) => { const a = (await h.ctx.repo.accounts.one({ email }))!; await h.ctx.repo.accounts.update(a.id, { locale }); return a; };
const cancel = (h: Harness, s: SubscriptionRow, on: boolean) => h.services.billing.setCancelAtPeriodEnd({ kind: s.ownerKind, id: s.ownerId }, on);
const en = (at: number) => mailDate(at, 'en');

/** Alice pays for the team Acme, and Bob is its second admin */
async function acme(h: Harness) {
  await subscribe(h, 'alice@acme.test', { plan: 'team', interval: 'monthly', members: 3, teamName: 'Acme' });
  await h.signIn('bob@acme.test');
  const [alice, bob] = [await speaks(h, 'alice@acme.test', 'en'), await speaks(h, 'bob@acme.test', 'en')];
  const s = (await h.ctx.repo.subscriptions.one({ ownerKind: 'team' }))!;
  await h.ctx.repo.teamMembers.insert({ id: `${s.ownerId}:${bob.id}`, teamId: s.ownerId, accountId: bob.id, role: 'admin', since: h.now() });
  return { alice, bob, s };
}

describe('a plan paid for', () => {
  it('says what was bought, the price, the renewal and how to stop it, once, in both languages when theirs isn’t known', async () => {
    const { h, mail } = await start();
    const { orderId } = await subscribe(h);
    const s = await sub(h);
    expect(mail.sent).toHaveLength(1);
    const m = mail.sent[0]!;
    expect(m).toMatchObject({ to: 'you@example.com', locale: null, subject: 'باقتك «المبتدئ» فعّالة الآن | Your Starter plan is active'.replace('المبتدئ', m.subject.match(/«(.+?)»/)![1]!) });
    expect(m.text.indexOf('وصلتنا دفعتك')).toBeLessThan(m.text.indexOf('We received your payment of SAR 89, VAT included'));
    expect(m.text).toContain(`The plan renews on ${en(s.periodEnd)} for SAR 89, and every month after that until you cancel.`);
    expect(m.text).toContain('https://api.test/account');
    expect(m.text).not.toMatch(/pre-launch|ما قبل الإطلاق/);
    // no reference of ours or the payment service's, in the words or in the key the email service gets
    const pay = (await h.ctx.repo.payments.get(orderId))!;
    for (const secret of [orderId, orderId.slice(4), pay.providerTxnId!, s.recurringToken!, s.id]) expect(m.text + m.subject + m.key).not.toContain(secret);
    // the webhook again, the job again
    await h.pay(orderId); await h.services.planNews.started(orderId); await later(h, HOUR);
    await h.ctx.repo.jobs.deleteWhere({}); await h.services.planNews.started(orderId); await h.work();
    expect(mail.asked).toBe(1);
  });

  it('is in the account’s language alone when it is known', async () => {
    const { h, mail } = await start();
    await h.signIn('you@example.com'); await speaks(h, 'you@example.com', 'ar-SA'); h.advance(MINUTE);
    await subscribe(h);
    expect(mail.sent[0]).toMatchObject({ locale: 'ar' });
    expect(mail.sent[0]!.text).not.toContain('You got this because');
  });

  it('tells the pre-launch price from the plan’s own', async () => {
    const one = await start({ STARTER_OFFER: '1' });
    await subscribe(one.h);
    expect(one.mail.sent[0]!.text).toMatch(/payment of SAR 44, VAT included[\s\S]* for SAR 89, and every month after that until you cancel\. The pre-launch price is for your first month only\./);
    const three = await start({ STARTER_OFFER: '1', STARTER_OFFER_MONTHS: '3' });
    await subscribe(three.h);
    expect(three.mail.sent[0]!.text).toMatch(new RegExp(`for SAR 44, and every month after that until you cancel\\. From ${en((await sub(three.h)).periodEnd + 60 * DAY)} the price is SAR 89 a month\\.`));
  });

  it('says a trial’s small charge is only for the card', async () => {
    const { h, mail } = await start({ TRIAL_DAYS: '7' });
    await subscribe(h);
    const s = await sub(h);
    expect(mail.sent[0]!.text).toContain(`We received SAR 1 to save your card. The plan’s trial runs until ${en(s.trialEndsAt!)}.`);
    expect(mail.sent[0]!.text).toContain('If you don’t cancel before then, we charge SAR 89 on that day');
  });

  it('names a team and its members, and links to the team’s page', async () => {
    const { h, mail } = await start();
    const { s } = await acme(h);
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]!.to).toBe('alice@acme.test');
    expect(mail.sent[0]!.subject).toContain('Acme’s Team plan is active');
    expect(mail.sent[0]!.text).toMatch(/SAR 349, VAT included, for a month with 3 members/);
    expect(mail.sent[0]!.text).toContain(`https://api.test/account/teams/${s.ownerId}`);
  });

  it('comes again when a plan is bought after the last one had ended', async () => {
    const { h, mail } = await start();
    const { token } = await subscribe(h);
    const acc = (await h.ctx.repo.accounts.one({ email: 'you@example.com' }))!;
    await h.services.billing.setCancelAtPeriodEnd({ kind: 'account', id: acc.id }, true);
    h.advance(31 * DAY);
    await h.worker.schedule(); await h.work();
    expect((await sub(h)).status).toBe('expired');
    const co = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } });
    expect(co.status).toBe(200);
    await h.pay(co.json.sessionId); await h.work();
    expect(about(mail, 'started')).toHaveLength(2);
  });

  it('is not written for a plan change or an hour of voice', async () => {
    const { h, mail } = await start();
    const { token } = await subscribe(h);
    const changed = await h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'pro', interval: 'monthly' } });
    expect(changed.status).toBe(200);
    const co = await h.call('POST', '/v1/voice/checkout', { token, body: {} });
    expect(co.status).toBe(200);
    await h.pay(co.json.sessionId); await h.work();
    expect(await h.ctx.repo.payments.count({ purpose: 'upgrade' })).toBe(1);
    expect(await h.ctx.repo.voicePurchases.count({})).toBe(1);
    expect(about(mail, 'started')).toHaveLength(1);
  });

  it('is not written for a payment that was declined', async () => {
    const { h, mail } = await start();
    const token = await h.signIn('you@example.com');
    const co = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } });
    await h.pay(co.json.sessionId, { status: 'Declined' });
    await h.work();
    await h.services.planNews.started(co.json.sessionId); await h.work();
    expect(mail.asked).toBe(0);
  });

  it('waits for an order that is still being marked paid', async () => {
    const { h, mail } = await start();
    const { orderId } = await subscribe(h, 'you@example.com');
    await h.ctx.repo.pulses.deleteWhere({}); await h.ctx.repo.jobs.deleteWhere({});
    await h.ctx.repo.payments.update(orderId, { status: 'pending' });
    await h.services.planNews.started(orderId); await h.work();
    expect(mail.asked).toBe(1);
    await h.ctx.repo.payments.update(orderId, { status: 'approved' });
    await later(h, 2 * MINUTE);
    expect(mail.asked).toBe(2);
  });
});

describe('a renewal that wasn’t paid', () => {
  it('is told once for the period, whatever the number of tries, with the day the computer stops', async () => {
    const { h, mail } = await start();
    await subscribe(h); await speaks(h, 'you@example.com', 'en');
    h.payments.declineCharges = true;
    await later(h, 30 * DAY + MINUTE);
    const s = await sub(h);
    expect(s.status).toBe('past_due');
    const [m] = about(mail, 'failed');
    expect(m).toMatchObject({ to: 'you@example.com', locale: 'en', subject: 'The payment for your Starter plan didn’t go through' });
    expect(m!.text).toContain(`due to renew on ${en(s.periodEnd)}, and we couldn’t charge the saved card SAR 89 for it.`);
    expect(m!.text).toContain('try the saved card again every 12 hours');
    expect(m!.text).toContain(`your cloud computer stops on ${en(s.pastDueEndsAt!)}. We keep your agents and files for 60 days after that`);
    expect(m!.text).toContain('https://api.test/app');
    const charged = h.payments.charges.length;
    for (let i = 0; i < 5; i++) await later(h, 12 * HOUR + MINUTE);
    expect(h.payments.charges.length).toBeGreaterThan(charged + 3);
    expect(about(mail, 'failed')).toHaveLength(1);
    // and on the day it stops, the email about what is kept takes over
    await later(h, DAY); await later(h, MINUTE);
    expect((await sub(h)).status).toBe('on_hold');
    expect(about(mail, 'failed')).toHaveLength(1);
    expect(mail.sent.some((x) => x.key.startsWith('kept:'))).toBe(true);
  });

  it('the next period that fails is told again', async () => {
    const { h, mail } = await start();
    await subscribe(h);
    h.payments.declineCharges = true;
    await later(h, 30 * DAY + MINUTE);
    h.payments.declineCharges = false;
    await later(h, 13 * HOUR);
    expect((await sub(h)).status).toBe('active');
    h.payments.declineCharges = true;
    await later(h, 30 * DAY);
    expect(about(mail, 'failed')).toHaveLength(2);
  });

  it('is not sent when the renewal was paid before the email could go', async () => {
    const { h, mail } = await start();
    await subscribe(h);
    h.payments.declineCharges = true;
    mail.fail = new MailError('the email service did not answer');
    await later(h, 30 * DAY + MINUTE);
    expect((await sub(h)).status).toBe('past_due');
    h.payments.declineCharges = false; mail.fail = null;
    // the renewal's own round first, then the email that waited
    h.advance(12 * HOUR + MINUTE);
    await h.services.billing.runRenewals();
    await later(h, 2 * HOUR);
    expect((await sub(h)).status).toBe('active');
    expect(about(mail, 'failed')).toHaveLength(0);
  });

  it('doesn’t speak of trying a card that isn’t there', async () => {
    const { h, mail } = await start();
    await subscribe(h); await speaks(h, 'you@example.com', 'en');
    await h.ctx.repo.subscriptions.update((await sub(h)).id, { recurringToken: null });
    await later(h, 30 * DAY + MINUTE);
    expect(about(mail, 'failed')[0]!.text).toContain('there is no saved card we can charge');
    expect(about(mail, 'failed')[0]!.text).not.toMatch(/again every|another card/);
  });

  it('goes for a team to whoever’s card it is, and to an admin once they left the team', async () => {
    const { h, mail } = await start();
    const { alice, s } = await acme(h);
    h.payments.declineCharges = true;
    await later(h, 30 * DAY + MINUTE);
    expect(about(mail, 'failed').map((m) => [m.to, m.subject])).toEqual([['alice@acme.test', 'The payment for Acme’s Team plan didn’t go through']]);
    h.payments.declineCharges = false; await later(h, 13 * HOUR);
    await h.ctx.repo.teamMembers.delete(`${s.ownerId}:${alice.id}`);
    h.payments.declineCharges = true; await later(h, 30 * DAY);
    expect(about(mail, 'failed').map((m) => m.to)).toEqual(['alice@acme.test', 'bob@acme.test']);
  });

  it('goes to nobody whose address isn’t confirmed', async () => {
    const { h, mail } = await start();
    await subscribe(h);
    await h.ctx.repo.accounts.update((await speaks(h, 'you@example.com', 'en')).id, { emailVerified: false });
    h.payments.declineCharges = true;
    await later(h, 30 * DAY + MINUTE);
    expect(about(mail, 'failed')).toHaveLength(0);
  });
});

describe('the pre-launch price ending', () => {
  const price = /From (.+), your Starter plan costs SAR 89 a month/;
  it('is told once, in the week before the plan’s own price is charged', async () => {
    const { h, mail } = await start({ STARTER_OFFER: '1' });
    await subscribe(h); await speaks(h, 'you@example.com', 'en');
    const s = await sub(h);
    await later(h, 22 * DAY);
    expect(about(mail, 'offer')).toHaveLength(0);
    await later(h, DAY + HOUR);
    const [m] = about(mail, 'offer');
    expect(m!.subject.match(price)![1]).toBe(en(s.periodEnd));
    expect(m!.text).toContain('You pay SAR 44 a month now, the pre-launch price.');
    for (let i = 0; i < 5; i++) await later(h, DAY);
    expect(about(mail, 'offer')).toHaveLength(1);
    await later(h, 2 * DAY);
    expect(h.payments.charges.at(-1)!.amountHalalas).toBe(8_900);
    await later(h, 25 * DAY);
    expect(about(mail, 'offer')).toHaveLength(1);
  });

  it('comes in the last of the months promised, not before', async () => {
    const { h, mail } = await start({ STARTER_OFFER: '1', STARTER_OFFER_MONTHS: '2' });
    await subscribe(h);
    await later(h, 25 * DAY);
    expect(about(mail, 'offer')).toHaveLength(0);
    await later(h, 5 * DAY + HOUR);
    expect(h.payments.charges.at(-1)!.amountHalalas).toBe(4_400);
    await later(h, 24 * DAY);
    expect(about(mail, 'offer')).toHaveLength(1);
  });

  it.each([
    ['who pays the plan’s own price', {}, async () => undefined],
    ['whose offer has no end', { STARTER_OFFER: '1', STARTER_OFFER_MONTHS: '0' }, async () => undefined],
    ['who cancelled the renewal', { STARTER_OFFER: '1' }, async (h: Harness) => { await cancel(h, await sub(h), true); }],
    ['who moves to another plan then', { STARTER_OFFER: '1' }, async (h: Harness) => { const s = await sub(h); await h.ctx.repo.subscriptions.update(s.id, { scheduledChange: { plan: 'pro', interval: 'monthly', at: s.periodEnd } }); }],
  ] as [string, Record<string, string>, (h: Harness) => Promise<void>][])('is not told to someone %s', async (_, env, f) => {
    const { h, mail } = await start(env);
    await subscribe(h); await f(h);
    await later(h, 25 * DAY);
    expect(about(mail, 'offer')).toHaveLength(0);
  });
});

describe('a cancelled renewal', () => {
  it('says until when it works and how long things are kept, once, also when it is asked for twice', async () => {
    const { h, mail } = await start();
    await subscribe(h); await speaks(h, 'you@example.com', 'en');
    const s = await sub(h);
    await cancel(h, s, true); await cancel(h, s, true); await h.work();
    const [m] = about(mail, 'cancelled');
    expect(m!.subject).toBe('Your Starter plan won’t renew');
    expect(m!.text).toContain(`Everything works as it does now until ${en(s.periodEnd)}.`);
    expect(m!.text).toContain('for 60 days after that');
    // back and forth in one period: no second email
    await cancel(h, s, false); await h.work(); await cancel(h, s, true); await h.work();
    expect(about(mail, 'cancelled')).toHaveLength(1);
  });

  it('is not told when it was taken back before the email went, and is when it is cancelled after all', async () => {
    const { h, mail } = await start();
    await subscribe(h);
    const s = await sub(h);
    await cancel(h, s, true); await cancel(h, s, false); await h.work();
    expect(about(mail, 'cancelled')).toHaveLength(0);
    await cancel(h, s, true); await h.work();
    expect(about(mail, 'cancelled')).toHaveLength(1);
  });

  it('is told also while a payment is owed: the card isn’t tried again, and it works until the day they were told', async () => {
    const { h, mail } = await start();
    await subscribe(h);
    h.payments.declineCharges = true; await later(h, 30 * DAY + MINUTE);
    const s = await sub(h);
    await cancel(h, s, true); await h.work();
    const [m] = about(mail, 'cancelled');
    expect(m!.text).toContain('we won’t charge for this plan again');
    expect(m!.text).toContain(`Everything works as it does now until ${en(s.pastDueEndsAt!)}.`);
  });
});

describe('a refund', () => {
  it('is not written when the payment service refuses the refund', async () => {
    const { h, mail } = await start();
    const { orderId } = await subscribe(h);
    h.payments.refund = async () => { throw new Error('the gateway refused the refund'); };
    await expect(h.services.billing.refund(orderId)).rejects.toThrow('the gateway refused the refund');
    await h.work();
    expect(about(mail, 'refund')).toHaveLength(0);
    expect((await h.ctx.repo.payments.get(orderId))!.meta.refund).toBeUndefined();
  });

  it('says how much and what for, and that the plan goes on', async () => {
    const { h, mail } = await start();
    const { orderId } = await subscribe(h); await speaks(h, 'you@example.com', 'en');
    await h.services.billing.refund(orderId, 4_050); await h.work();
    await expect(h.services.billing.refund(orderId)).rejects.toThrow(); await h.work();
    const [m, ...more] = about(mail, 'refund');
    expect(more).toHaveLength(0);
    expect(m!.subject).toBe('We refunded SAR 40.50');
    expect(m!.text).toMatch(/This is part of the SAR 89 you paid on .+ for your Starter plan\./);
    expect(m!.text).toContain(`Your plan is still active and renews on ${en((await sub(h)).periodEnd)} for SAR 89.`);
    expect(m!.text).not.toMatch(/ref_|ord_|\d+ (business |working )?days/);
  });

  it('of a team’s renewal goes to whose card it was, and says nothing of a renewal that was cancelled', async () => {
    const { h, mail } = await start();
    const { s } = await acme(h);
    await later(h, 30 * DAY + MINUTE);
    await cancel(h, s, true);
    const renewal = (await h.ctx.repo.payments.one({ purpose: 'renewal' }))!;
    await h.services.billing.refund(renewal.id); await h.work();
    const [m] = about(mail, 'refund');
    expect(m!.to).toBe('alice@acme.test');
    expect(m!.text).toMatch(/This is the full payment you made on .+ for renewing Acme’s plan\./);
    expect(m!.text).not.toContain('still active');
  });
});

describe('a free plan', () => {
  const give = (h: Harness, accountId: string, until: number | null, plan: 'starter' | 'pro' = 'starter') => h.services.billing.giveFree(accountId, { plan, until, by: 'owner@example.com', host: null });

  it('says what it is and until when, once', async () => {
    const { h, mail } = await start();
    await h.signIn('you@example.com'); const a = await speaks(h, 'you@example.com', 'en');
    const until = h.now() + 90 * DAY;
    await give(h, a.id, until); await h.work(); await give(h, a.id, until); await h.work();
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]!.subject).toBe('You have a free Starter plan');
    expect(mail.sent[0]!.text).toContain(`It runs until ${en(until)} and doesn’t renew.`);
    expect(mail.sent[0]!.text).not.toMatch(/owner@|charge your card/);
    // changed: news again
    h.advance(MINUTE); await give(h, a.id, null, 'pro'); await h.work();
    expect(mail.sent.at(-1)!.subject).toBe('You have a free Pro plan');
    expect(mail.sent.at(-1)!.text).toContain('We haven’t set an end date.');
  });

  it('tells someone who was paying that they aren’t any more', async () => {
    const { h, mail } = await start();
    await subscribe(h); const a = await speaks(h, 'you@example.com', 'en');
    await give(h, a.id, null); await h.work();
    expect(about(mail, 'free')[0]!.text).toContain('we won’t charge your card for that plan again');
  });

  it('reaches an account the owner made for an address, not an address somebody else typed', async () => {
    const { h, mail } = await start();
    await h.signIn('made@example.com'); const made = await speaks(h, 'made@example.com', null);
    await h.ctx.repo.accounts.update(made.id, { emailVerified: false });
    await give(h, made.id, null); await h.work();
    expect(mail.sent.map((m) => m.to)).toEqual(['made@example.com']);
    const typed = await h.services.auth.signUpPassword('typed@example.com', 'AStrongPass#2026');
    await give(h, typed.id, null); await h.work();
    expect(mail.sent).toHaveLength(1);
  });
});

describe('an email service that is down', () => {
  it('leaves the payment, the renewal, the cancellation and the refund as they are, and the email goes later', async () => {
    const { h, mail } = await start();
    mail.fail = new MailError('the email service did not answer');
    const { orderId } = await subscribe(h);
    expect(await sub(h)).toMatchObject({ status: 'active' });
    expect((await h.ctx.repo.payments.get(orderId))!.status).toBe('approved');
    await later(h, 30 * DAY + MINUTE);
    expect(h.payments.charges).toHaveLength(1);
    await cancel(h, await sub(h), true);
    expect((await sub(h)).cancelAtPeriodEnd).toBe(true);
    await h.services.billing.refund(orderId);
    await h.work();
    expect(h.payments.refunds).toHaveLength(1);
    expect(mail.sent).toHaveLength(0);
    mail.fail = null;
    for (let i = 0; i < 3; i++) await later(h, HOUR + MINUTE);
    // the one about the first payment is a month old by now: let go
    expect(mail.sent.map((m) => m.key.split('-')[1]).sort()).toEqual(['cancelled', 'refund']);
    expect(h.payments.charges).toHaveLength(1);
  });

  it('is asked once in a while, however many emails wait', async () => {
    const { h, mail } = await start();
    mail.fail = new MailError('the email service did not answer');
    await subscribe(h, 'a@example.com'); await subscribe(h, 'b@example.com'); await subscribe(h, 'c@example.com');
    expect(mail.asked).toBe(1);
    mail.fail = null;
    await later(h, 6 * MINUTE); await later(h, 6 * MINUTE);
    expect(mail.sent.map((m) => m.to).sort()).toEqual(['a@example.com', 'b@example.com', 'c@example.com']);
  });

  it('or refuses, is asked again hours later; an address that bounced is let go; neither is in the log', async () => {
    const { h, mail } = await start();
    mail.fail = new MailError('the email was refused (quota)', true);
    await subscribe(h);
    await later(h, HOUR);
    expect(mail.asked).toBe(1);
    mail.fail = null; await later(h, 6 * HOUR);
    expect(mail.sent).toHaveLength(1);
    mail.fail = new MailError('suppressed', true, true);
    await cancel(h, await sub(h), true); await h.work();
    mail.fail = null; await later(h, DAY);
    expect(mail.sent).toHaveLength(1);
    expect(h.logs.join('\n')).not.toContain('you@example.com');
  });

  it('a queue that can’t be written to doesn’t stop a payment, a cancellation or a refund', async () => {
    const { h, mail } = await start();
    const real = h.ctx.repo.jobs.insert.bind(h.ctx.repo.jobs);
    h.ctx.repo.jobs.insert = async (r) => { if (r.kind === 'mail.plan') throw new Error('database blip'); return real(r); };
    const { orderId } = await subscribe(h);
    expect((await h.ctx.repo.payments.get(orderId))!.status).toBe('approved');
    await cancel(h, await sub(h), true);
    await h.services.billing.refund(orderId);
    expect(h.payments.refunds).toHaveLength(1);
    expect(mail.asked).toBe(0);
  });

  it('none is queued without one', async () => {
    const h = await harness();
    await subscribe(h);
    expect(await h.ctx.repo.jobs.count({ kind: 'mail.plan' })).toBe(0);
  });
});

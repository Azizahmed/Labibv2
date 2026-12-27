import { describe, expect, it } from 'vitest';
import {
  CloudAccountSchema, CloudCatalogSchema, CloudCheckoutResponseSchema, CloudComputerSchema, CloudPlanChangePreviewSchema, CloudPlanChangeResponseSchema, CloudPortalResponseSchema, knownCatalogPlans,
} from '@appubot/protocol';
import { harness, subscribe, type Harness } from './helpers';
import { DAY } from '../src/util';

const account = async (h: Harness, token: string) => CloudAccountSchema.parse((await h.call('GET', '/v1/account', { token })).json);
const computer = async (h: Harness, token: string) => CloudComputerSchema.parse((await h.call('GET', '/v1/computer', { token })).json);

describe('the catalog', () => {
  it('lists the plans in SAR with VAT included, in the shapes the client checks', async () => {
    const h = await harness();
    const r = await h.call('GET', '/v1/billing/catalog?v=2');
    const cat = CloudCatalogSchema.parse(r.json);
    expect(cat.plans.map((p) => [p.id, p.monthly?.amount, p.yearly?.amount])).toEqual([['starter', 8_900, 89_000], ['pro', 19_900, 199_000], ['max', 29_900, 299_000], ['ultra', 40_900, 409_000]]);
    expect(cat.plans[0]!.monthly).toEqual({ amount: 8_900, currency: 'SAR', display: 'SAR 89', interval: 'month', taxInclusive: true });
    expect(cat.plans[1]!.shape).toEqual({ cpu: 4, memory: 8, disk: 20 });
    expect(cat.work!.plans.map((p) => [p.id, p.base.monthly?.amount, p.perMember.monthly?.amount, p.maxMembers])).toEqual([['team', 19_900, 7_500, 5], ['business', 29_900, 7_500, 15], ['scale', 40_900, 7_500, 30]]);
    expect(cat.work!.members).toEqual({ min: 2, max: 30, default: 5 });
    // the client reads it through `knownCatalogPlans` too
    expect(CloudCatalogSchema.parse(knownCatalogPlans(r.json)).plans).toHaveLength(4);
  });

  it('holds Ultra back from an app that sends no catalog version (it would refuse the whole catalog)', async () => {
    const h = await harness();
    expect(CloudCatalogSchema.parse((await h.call('GET', '/v1/billing/catalog')).json).plans.map((p) => p.id)).toEqual(['starter', 'pro', 'max']);
  });

  it('offers the trial only when one is configured', async () => {
    const h = await harness({ TRIAL_DAYS: '7', TRIAL_PRICE_HALALAS: '100' });
    const cat = CloudCatalogSchema.parse((await h.call('GET', '/v1/billing/catalog?v=2')).json);
    expect(cat.trialDays).toBe(7);
    expect(cat.trialPrice).toMatchObject({ amount: 100, currency: 'SAR', interval: 'once' });
    // and says which plans have it: Starter alone
    expect(cat.trialPlans).toEqual(['starter']);
    expect(CloudCatalogSchema.parse((await (await harness()).call('GET', '/v1/billing/catalog?v=2')).json).trialDays).toBeUndefined();
  });
});

describe('checkout and the payment webhook', () => {
  it('starts a hosted checkout, activates the plan on the signed webhook, and sets the computer up', async () => {
    const h = await harness();
    const token = await h.signIn('you@example.com');
    expect((await h.call('POST', '/v1/billing/checkout', { body: { plan: 'starter', interval: 'monthly' } })).status).toBe(401);
    const co = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } });
    const out = CloudCheckoutResponseSchema.parse(co.json);
    expect(out.checkoutUrl).toBe(`https://pay.fake.test/checkout/${out.sessionId}`);
    expect(h.payments.checkouts[0]).toMatchObject({
      orderId: out.sessionId, amountHalalas: 8_900, currency: 'SAR', saveCard: true, customer: { email: 'you@example.com' },
      successUrl: `https://api.test/checkout/return?order=${out.sessionId}&status=success`, failureUrl: `https://api.test/checkout/return?order=${out.sessionId}&status=failure`,
    });
    // before payment: nothing
    expect(await account(h, token)).toMatchObject({ trialDays: 0 });
    expect((await account(h, token)).plan).toBeUndefined();
    const paid = await h.pay(out.sessionId);
    expect(paid).toEqual({ status: 200, json: { status: 'ok' } });
    const acc = await account(h, token);
    expect(acc).toMatchObject({ status: 'active', plan: 'starter', interval: 'monthly', subscription: { status: 'active', plan: 'starter', cancelAtPeriodEnd: false } });
    expect(acc.subscription!.periodEnd - acc.subscription!.periodStart).toBe(30 * DAY);
    // the computer is on its way, then up
    expect(await computer(h, token)).toMatchObject({ state: 'provisioning', progress: 'Creating your computer', plan: { id: 'starter', price: { amount: 8_900, currency: 'SAR' } } });
    await h.work();
    const c = await computer(h, token);
    expect(c).toMatchObject({ state: 'running', computer: { hostName: 'Labib Cloud', shape: { cpu: 2, memory: 4, disk: 12 }, publicUrl: expect.stringMatching(/^https:\/\/7443-sbx_/) } });
    expect(c.progress).toBeUndefined();
    const boxId = [...h.compute.boxes.keys()][0]!;
    expect(h.compute.boxes.get(boxId)!.spec).toMatchObject({ image: expect.any(String), port: 7443, env: { LABIB_CLOUD_CONTROL_TOKEN: expect.stringMatching(/^ctl_/), LABIB_CLOUD_BACKEND_URL: 'https://api.test', LABIB_CLOUD_BACKEND_TOKEN: expect.stringMatching(/^bk_cmp_/) } });
    expect(h.control.calls.map((x) => x.call)).toEqual(['bootstrap', 'state']);
  });

  it('refuses a webhook with a bad or missing signature, and does nothing', async () => {
    const h = await harness();
    const token = await h.signIn('you@example.com');
    const { json } = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } });
    const w = h.payments.webhookFor(json.sessionId);
    const bad = await h.call('POST', '/v1/webhooks/edfapay', { headers: { ...w.headers, 'x-edfapay-signature': 'f'.repeat(64) } });
    expect(bad.status).toBe(401);
    const tampered = await h.app.request('/v1/webhooks/edfapay', { method: 'POST', headers: w.headers, body: w.body.replace('"Approved"', '"Approved" ') });
    expect(tampered.status).toBe(401);
    const none = await h.app.request('/v1/webhooks/edfapay', { method: 'POST', body: w.body });
    expect(none.status).toBe(401);
    expect((await account(h, token)).plan).toBeUndefined();
  });

  it('handles a delivery once however often the gateway retries it', async () => {
    const h = await harness();
    const token = await h.signIn('you@example.com');
    const { json } = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } });
    const w = h.payments.webhookFor(json.sessionId, { transactionId: 'txn-1' });
    const send = () => Promise.resolve(h.app.request('/v1/webhooks/edfapay', { method: 'POST', headers: w.headers, body: w.body })).then((r) => r.json());
    expect(await send()).toEqual({ status: 'ok' });
    expect(await send()).toEqual({ status: 'duplicate' });
    expect(await send()).toEqual({ status: 'duplicate' });
    expect(await h.ctx.repo.subscriptions.count()).toBe(1);
    expect(await h.ctx.repo.computers.count()).toBe(1);
    // an approval for an order already approved (a second transaction id) changes nothing either
    expect((await h.pay(json.sessionId, { transactionId: 'txn-2' })).json).toEqual({ status: 'ignored' });
    expect(await h.ctx.repo.subscriptions.count()).toBe(1);
  });

  it('does not activate on a decline, an in-progress status, an unknown order or a different amount', async () => {
    const h = await harness();
    const token = await h.signIn('you@example.com');
    const { json } = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'pro', interval: 'monthly' } });
    expect((await h.pay(json.sessionId, { status: 'Pending' })).json).toEqual({ status: 'ignored' });
    expect((await h.pay('ord_unknown')).json).toEqual({ status: 'ignored' });
    // the gateway reports another amount than the order: not applied
    h.payments.checkouts.find((c) => c.orderId === json.sessionId)!.amountHalalas = 100;
    expect((await h.pay(json.sessionId)).json).toEqual({ status: 'ignored' });
    expect(h.logs.some((l) => l.includes('not applied'))).toBe(true);
    h.payments.checkouts.find((c) => c.orderId === json.sessionId)!.amountHalalas = 19_900;
    expect((await h.pay(json.sessionId, { status: 'Declined' })).json).toEqual({ status: 'ok' });
    expect((await account(h, token)).plan).toBeUndefined();
    expect((await h.ctx.repo.payments.get(json.sessionId))!.status).toBe('declined');
  });

  it('knows a plan is already there, and a Work plan needs its members within the plan', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    const again = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'pro', interval: 'monthly' } });
    expect(again.status).toBe(409);
    expect(again.json.error.code).toBe('conflict');
    expect((await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'team', interval: 'monthly' } })).json.error.code).toBe('invalid_request');
    expect((await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'team', interval: 'monthly', members: 6 } })).json.error.code).toBe('plan_limit');
    expect((await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'bogus', interval: 'monthly' } })).json.error.code).toBe('invalid_request');
    // the amount of a team: base + 75 SAR for each member after the first
    const t = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'team', interval: 'monthly', members: 3, teamName: 'Acme' } });
    expect(h.payments.checkouts.at(-1)!.amountHalalas).toBe(19_900 + 2 * 7_500);
    expect(t.status).toBe(200);
  });

  it('charges the trial price and tells the app, when a trial is on, and renews at the plan price when it ends', async () => {
    const h = await harness({ TRIAL_DAYS: '7', TRIAL_PRICE_HALALAS: '100' });
    const token = await h.signIn('you@example.com');
    expect((await account(h, token)).trialDays).toBe(7);
    const co = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } });
    expect(CloudCheckoutResponseSchema.parse(co.json).trialDays).toBe(7);
    expect(h.payments.checkouts[0]!.amountHalalas).toBe(100);
    await h.pay(co.json.sessionId);
    const acc = await account(h, token);
    expect(acc.subscription).toMatchObject({ status: 'active', trialEndsAt: expect.any(Number) });
    expect(acc.subscription!.periodEnd).toBe(acc.subscription!.trialEndsAt);
    expect(acc.trialDays).toBe(0);
    h.advance(8 * DAY);
    await h.ctx.repo.jobs.deleteWhere({});
    await h.worker.schedule();
    await h.work();
    expect(h.payments.charges.at(-1)).toMatchObject({ amountHalalas: 8_900, recurringToken: expect.stringMatching(/^tok_/) });
    const after = await account(h, token);
    expect(after.subscription).toMatchObject({ status: 'active' });
    expect(after.subscription!.trialEndsAt).toBeUndefined();
  });

  it('gives the trial to Starter only: every other plan, personal or team, is charged its price at checkout', async () => {
    const h = await harness({ TRIAL_DAYS: '3', TRIAL_PRICE_HALALAS: '100' });
    const prices: Record<string, number> = { pro: 19_900, max: 29_900, ultra: 40_900 };
    for (const [plan, amount] of Object.entries(prices)) {
      const token = await h.signIn(`${plan}@example.com`);
      // the account is still one a trial may start for; the plan decides
      expect((await account(h, token)).trialDays).toBe(3);
      const co = await h.call('POST', '/v1/billing/checkout', { token, body: { plan, interval: 'monthly' } });
      expect(CloudCheckoutResponseSchema.parse(co.json).trialDays).toBeUndefined();
      expect(h.payments.checkouts.at(-1)!.amountHalalas).toBe(amount);
      await h.pay(co.json.sessionId);
      const sub = (await account(h, token)).subscription!;
      expect(sub.trialEndsAt).toBeUndefined();
      expect(sub.periodEnd - sub.periodStart).toBe(30 * DAY);
    }
    for (const plan of ['team', 'business', 'scale']) {
      const token = await h.signIn(`${plan}@acme.test`);
      const co = await h.call('POST', '/v1/billing/checkout', { token, body: { plan, interval: 'monthly', members: 2, teamName: 'Acme' } });
      expect(CloudCheckoutResponseSchema.parse(co.json).trialDays).toBeUndefined();
      expect(h.payments.checkouts.at(-1)!.amountHalalas).toBe(prices[{ team: 'pro', business: 'max', scale: 'ultra' }[plan]!]! + 7_500);
    }
    // Starter, monthly or yearly, starts with it
    const yearly = await h.signIn('yearly@example.com');
    const co = await h.call('POST', '/v1/billing/checkout', { token: yearly, body: { plan: 'starter', interval: 'yearly' } });
    expect(CloudCheckoutResponseSchema.parse(co.json).trialDays).toBe(3);
    expect(h.payments.checkouts.at(-1)!.amountHalalas).toBe(100);
  });

  it('keeps one trial an account: someone who has had a plan pays Starter’s price at once', async () => {
    const h = await harness({ TRIAL_DAYS: '3', TRIAL_PRICE_HALALAS: '100' });
    const { token } = await subscribe(h);
    await h.call('POST', '/v1/billing/portal', { token });
    await h.services.billing.setCancelAtPeriodEnd({ kind: 'account', id: (await account(h, token)).id }, true);
    h.advance(4 * DAY);
    await h.ctx.repo.jobs.deleteWhere({});
    await h.worker.schedule();
    await h.work();
    expect((await account(h, token)).status).toBe('ended');
    const again = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } });
    expect(CloudCheckoutResponseSchema.parse(again.json).trialDays).toBeUndefined();
    expect(h.payments.checkouts.at(-1)!.amountHalalas).toBe(8_900);
  });

  it('ends the trial and charges the whole price when a plan on its trial moves to a plan with none', async () => {
    const h = await harness({ TRIAL_DAYS: '3', TRIAL_PRICE_HALALAS: '100' });
    const { token } = await subscribe(h);
    expect((await account(h, token)).subscription!.trialEndsAt).toBeDefined();
    h.advance(DAY);
    const pv = CloudPlanChangePreviewSchema.parse((await h.call('POST', '/v1/billing/change-plan/preview', { token, body: { plan: 'pro', interval: 'monthly' } })).json);
    expect(pv).toMatchObject({ kind: 'upgrade', when: 'immediate', chargeNow: { amount: 19_900 } });
    const r = CloudPlanChangeResponseSchema.parse((await h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'pro', interval: 'monthly' } })).json);
    expect(h.payments.charges.at(-1)).toMatchObject({ amountHalalas: 19_900 });
    expect(r.subscription.trialEndsAt).toBeUndefined();
    expect(r.subscription.periodEnd - r.subscription.periodStart).toBe(30 * DAY);
  });

  it('keeps the trial’s days when Starter on its trial moves to yearly, and charges the year when they end', async () => {
    const h = await harness({ TRIAL_DAYS: '3', TRIAL_PRICE_HALALAS: '100' });
    const { token } = await subscribe(h);
    const before = (await account(h, token)).subscription!;
    h.advance(DAY);
    const r = CloudPlanChangeResponseSchema.parse((await h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'starter', interval: 'yearly' } })).json);
    expect(r.chargeNow).toBeUndefined();
    expect(h.payments.charges).toHaveLength(0);
    expect(r.subscription).toMatchObject({ plan: 'starter', interval: 'yearly', trialEndsAt: before.trialEndsAt, periodEnd: before.periodEnd });
    h.advance(3 * DAY);
    await h.ctx.repo.jobs.deleteWhere({});
    await h.worker.schedule();
    await h.work();
    expect(h.payments.charges.at(-1)).toMatchObject({ amountHalalas: 89_000 });
    const after = (await account(h, token)).subscription!;
    expect(after.trialEndsAt).toBeUndefined();
    expect(after.periodEnd - after.periodStart).toBe(365 * DAY);
  });

  it('lets a plan already on a trial from before finish it: the first charge comes the day it ends', async () => {
    const h = await harness({ TRIAL_DAYS: '3', TRIAL_PRICE_HALALAS: '100' });
    const { token } = await subscribe(h);
    // as a Pro plan that started its trial before Starter alone had one
    const id = (await account(h, token)).id;
    const row = (await h.ctx.repo.subscriptions.one({ ownerKind: 'account', ownerId: id }))!;
    await h.ctx.repo.subscriptions.update(row.id, { plan: 'pro' });
    expect((await account(h, token)).subscription).toMatchObject({ plan: 'pro', trialEndsAt: row.trialEndsAt });
    expect(h.payments.charges).toHaveLength(0);
    h.advance(4 * DAY);
    await h.ctx.repo.jobs.deleteWhere({});
    await h.worker.schedule();
    await h.work();
    expect(h.payments.charges.at(-1)).toMatchObject({ amountHalalas: 19_900 });
    expect((await account(h, token)).subscription!.trialEndsAt).toBeUndefined();
  });
});

describe('renewals', () => {
  async function renew(h: Harness) { await h.worker.schedule(); await h.work(); }

  it('charges the saved card at the period’s end and moves the period on', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    const before = (await account(h, token)).subscription!;
    h.advance(30 * DAY + 1000);
    await renew(h);
    expect(h.payments.charges).toHaveLength(1);
    expect(h.payments.charges[0]).toMatchObject({ amountHalalas: 8_900, currency: 'SAR' });
    const after = (await account(h, token)).subscription!;
    expect(after).toMatchObject({ status: 'active' });
    expect(after.periodStart).toBe(before.periodEnd);
    expect(after.periodEnd).toBe(before.periodEnd + 30 * DAY);
  });

  it('goes past due when the card fails, retries, and puts the computer on hold after the grace days; paying again brings it back', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    h.payments.declineCharges = true;
    h.advance(30 * DAY + 1000);
    await renew(h);
    let acc = await account(h, token);
    expect(acc).toMatchObject({ status: 'past_due', subscription: { status: 'past_due', pastDueEndsAt: expect.any(Number) } });
    // 30 idle days: the computer sleeps meanwhile, which a missed payment doesn't change
    expect(['running', 'asleep']).toContain((await computer(h, token)).state);
    // not charged again at once
    h.advance(60_000);
    await h.ctx.repo.jobs.deleteWhere({ status: 'done' });
    await renew(h);
    expect(h.payments.charges).toHaveLength(1);
    // the next day it tries again
    h.advance(DAY);
    await renew(h);
    expect(h.payments.charges).toHaveLength(2);
    // past the grace: on hold, the computer stopped
    h.advance(3 * DAY);
    await renew(h);
    acc = await account(h, token);
    expect(acc).toMatchObject({ status: 'on_hold', exportUntil: expect.any(Number) });
    const c = await computer(h, token);
    expect(c.state).toBe('on-hold');
    expect([...h.compute.boxes.values()][0]!.status).toBe('stopped');
    // the app is told why when it asks the computer to do anything
    for (const [m, p] of [['POST', '/v1/computer/start'], ['POST', '/v1/computer/desktop'], ['POST', '/v1/computer/pair']] as const) {
      const r = await h.call(m, p, { token, body: m === 'POST' && p.endsWith('pair') ? { device: { name: 'x', platform: 'macos' } } : {} });
      expect(r.status, p).toBe(409);
      expect(r.json.error.code, p).toBe('on_hold');
    }
    expect((await h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'pro', interval: 'monthly' } })).json.error.code).toBe('on_hold');
    // a new payment (a new card) restores it
    h.payments.declineCharges = false;
    const co = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } });
    expect(co.status).toBe(200);
    await h.pay(co.json.sessionId);
    await h.work();
    expect(await account(h, token)).toMatchObject({ status: 'active', subscription: { status: 'active' } });
    expect((await computer(h, token)).state).toBe('running');
    expect([...h.compute.boxes.values()][0]!.status).toBe('running');
  });

  it('takes a new card while the last payment is still owed, before anything stops', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    h.payments.declineCharges = true;
    h.advance(30 * DAY + 1000);
    await renew(h);
    expect((await account(h, token)).status).toBe('past_due');
    const co = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } });
    expect(co.status).toBe(200);
    h.payments.declineCharges = false;
    await h.pay(co.json.sessionId);
    const sub = (await account(h, token)).subscription!;
    expect(sub).toMatchObject({ status: 'active' });
    expect(Math.abs(sub.periodStart - h.now())).toBeLessThan(5000); // a new month from today
    expect(sub.periodEnd - sub.periodStart).toBe(30 * DAY);
    expect(sub.pastDueEndsAt).toBeUndefined();
    // nothing more is taken for the days already paid
    const taken = h.payments.charges.length;
    h.advance(2 * DAY);
    await renew(h);
    expect(h.payments.charges).toHaveLength(taken);
  });

  it('ends a plan cancelled at the period’s end: the computer stops, is kept 60 days, then deleted; subscribing again makes a new one', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    // cancel through the account page the portal link opens
    const portal = CloudPortalResponseSchema.parse((await h.call('POST', '/v1/billing/portal', { token, body: {} })).json);
    expect(portal.url.startsWith('https://api.test/portal?t=')).toBe(true);
    const link = await h.call('GET', portal.url.replace('https://api.test', ''));
    expect(link.status).toBe(302);
    const cookie = link.res.headers.get('set-cookie')!.split(';')[0]!;
    expect(link.res.headers.get('set-cookie')).toMatch(/HttpOnly/i);
    expect(link.res.headers.get('set-cookie')).toMatch(/SameSite=Strict/i);
    expect(link.res.headers.get('location')).toMatch(/^https:\/\/web\.test\/(en\/)?account\/#plan&t=/);
    const pageRes = await h.call('GET', '/account', { headers: { cookie, 'accept-language': 'en' } });
    expect(pageRes.json).toContain('Starter');
    expect(pageRes.json).toContain('Cancel renewal');
    const post = await h.app.request('/account/subscription', { method: 'POST', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: 'do=cancel' });
    expect(post.status).toBe(303);
    expect(await account(h, token)).toMatchObject({ status: 'cancelling', subscription: { cancelAtPeriodEnd: true } });
    expect((await h.call('GET', '/account', { headers: { cookie } })).json).toContain('Keep my plan');
    // not yet ended: the computer runs
    expect((await computer(h, token)).state).toBe('running');
    h.advance(30 * DAY + 1000);
    await h.worker.schedule(); await h.work();
    expect(h.payments.charges).toHaveLength(0);
    expect(await account(h, token)).toMatchObject({ status: 'ended', subscription: { status: 'expired' }, exportUntil: expect.any(Number) });
    expect(await computer(h, token)).toMatchObject({ state: 'export-only', exportUntil: expect.any(Number) });
    expect([...h.compute.boxes.values()][0]!.status).toBe('stopped');
    expect((await h.call('POST', '/v1/computer/start', { token, body: {} })).json.error.code).toBe('export_only');
    // before the 60 days are out: still there. After: deleted
    h.advance(60 * DAY - 60_000);
    await h.worker.schedule(); await h.work();
    expect(h.compute.boxes.size).toBe(1);
    h.advance(120_000);
    await h.worker.schedule(); await h.work();
    expect(h.compute.boxes.size).toBe(0);
    // (sessions last 90 days: signed in again)
    const back = await h.signIn('you@example.com');
    expect((await computer(h, back)).state).toBe('deleted');
    expect(h.compute.calls.filter((c) => c === 'delete')).toHaveLength(1);
    // subscribing again: a new computer
    const co = await h.call('POST', '/v1/billing/checkout', { token: back, body: { plan: 'pro', interval: 'monthly' } });
    await h.pay(co.json.sessionId);
    await h.work();
    expect(await computer(h, back)).toMatchObject({ state: 'running', plan: { id: 'pro' }, computer: { shape: { memory: 8 } } });
    expect(h.compute.boxes.size).toBe(1);
  });

  it('brings an ended plan’s computer back when it is bought again inside the 60 days, without deleting it', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    await h.call('POST', '/v1/billing/portal', { token, body: {} });
    const acc = await account(h, token);
    await h.ctx.repo.subscriptions.update((await h.ctx.repo.subscriptions.one({ ownerId: acc.id }))!.id, { cancelAtPeriodEnd: true });
    h.advance(30 * DAY + 1000);
    await h.worker.schedule(); await h.work();
    expect((await computer(h, token)).state).toBe('export-only');
    const boxId = [...h.compute.boxes.keys()][0];
    const co = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } });
    await h.pay(co.json.sessionId);
    await h.work();
    expect((await computer(h, token)).state).toBe('running');
    expect([...h.compute.boxes.keys()]).toEqual([boxId]);
    // and the old deletion is called off
    h.advance(2 * DAY);
    await h.worker.schedule(); await h.work();
    expect(h.compute.boxes.size).toBe(1);
  });

  it('refunds a payment through the gateway, once', async () => {
    const h = await harness();
    const { orderId } = await subscribe(h);
    expect(await h.services.billing.refund(orderId)).toEqual({ refundId: 'ref_1', amountHalalas: 8_900 });
    expect(h.payments.refunds[0]).toMatchObject({ amountHalalas: 8_900, transactionId: expect.any(String) });
    await expect(h.services.billing.refund('ord_nope')).rejects.toMatchObject({ code: 'conflict' });
  });
});

describe('changing the plan', () => {
  it('previews and applies an upgrade now with proration, resizes the computer, and charges the saved card', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    h.advance(15 * DAY);
    const pv = CloudPlanChangePreviewSchema.parse((await h.call('POST', '/v1/billing/change-plan/preview', { token, body: { plan: 'pro', interval: 'monthly' } })).json);
    // pro 199 less half of starter's 89: 199 − 44.50 = 154.50 SAR
    expect(pv).toMatchObject({ kind: 'upgrade', when: 'immediate', shape: { cpu: 4, memory: 8, disk: 20 }, recurring: { amount: 19_900 }, chargeNow: { currency: 'SAR', interval: 'once', taxInclusive: true } });
    expect(pv.chargeNow!.amount).toBeGreaterThan(15_000);
    expect(pv.chargeNow!.amount).toBeLessThan(15_600);
    expect(h.payments.charges).toHaveLength(0);
    const r = CloudPlanChangeResponseSchema.parse((await h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'pro', interval: 'monthly' } })).json);
    expect(r.subscription).toMatchObject({ plan: 'pro', status: 'active' });
    expect(h.payments.charges).toHaveLength(1);
    expect(h.payments.charges[0]!.amountHalalas).toBeGreaterThan(15_000);
    expect((await computer(h, token)).computer!.resizing).toBe(true);
    await h.work();
    const c = await computer(h, token);
    expect(c.computer!.shape).toEqual({ cpu: 4, memory: 8, disk: 20 });
    expect(c.computer!.resizing).toBeUndefined();
    expect(c.plan).toMatchObject({ id: 'pro' });
    expect(h.compute.calls).toContain('resize');
    // a card that is declined leaves the plan as it was
    h.payments.declineCharges = true;
    const refused = await h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'max', interval: 'monthly' } });
    expect(refused.status).toBe(409);
    expect((await account(h, token)).plan).toBe('pro');
  });

  it('schedules a downgrade for the period’s end, which can be called off, and applies it at renewal', async () => {
    const h = await harness();
    const { token } = await subscribe(h, 'you@example.com', { plan: 'pro', interval: 'monthly' });
    const r = CloudPlanChangeResponseSchema.parse((await h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'starter', interval: 'monthly' } })).json);
    expect(r).toMatchObject({ kind: 'downgrade', when: 'scheduled', subscription: { plan: 'pro', scheduledChange: { plan: 'starter', interval: 'monthly' } } });
    expect(h.payments.charges).toHaveLength(0);
    // the disk never shrinks
    expect(r.shape).toEqual({ cpu: 2, memory: 4, disk: 20 });
    await h.call('POST', '/v1/billing/change-plan/cancel', { token, body: {} });
    expect((await account(h, token)).subscription!.scheduledChange).toBeUndefined();
    expect((await h.call('POST', '/v1/billing/change-plan/cancel', { token, body: {} })).json.error.code).toBe('conflict');
    await h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'starter', interval: 'monthly' } });
    h.advance(30 * DAY + 1000);
    await h.worker.schedule(); await h.work();
    expect(h.payments.charges.at(-1)!.amountHalalas).toBe(8_900);
    expect(await account(h, token)).toMatchObject({ plan: 'starter', subscription: { plan: 'starter', status: 'active' } });
    expect((await account(h, token)).subscription!.scheduledChange).toBeUndefined();
  });

  it('refuses a change to the same plan, to a Work plan, or without a plan', async () => {
    const h = await harness();
    const none = await h.signIn('x@example.com');
    expect((await h.call('POST', '/v1/billing/change-plan', { token: none, body: { plan: 'pro', interval: 'monthly' } })).json.error.code).toBe('no_subscription');
    const { token } = await subscribe(h);
    expect((await h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'starter', interval: 'monthly' } })).json.error.code).toBe('conflict');
    expect((await h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'team', interval: 'monthly' } })).json.error.code).toBe('invalid_request');
    expect((await h.call('POST', '/v1/billing/portal', { token: none, body: {} })).status).toBe(200);
  });
});

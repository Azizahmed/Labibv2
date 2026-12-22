/**
 * The pre-launch offer on Starter: SAR 44 a month in place of 89 for the first billing month of someone who joins
 * while it is on (default STARTER_OFFER_MONTHS=1). The owner switches it from the server's settings (STARTER_OFFER*);
 * the price charged is decided here, never by what an app sends; plans.ts keeps the real price.
 */
import { describe, expect, it } from 'vitest';
import { CloudAccountSchema, CloudCatalogSchema, CloudComputerSchema, CloudPlanChangePreviewSchema } from '@appubot/protocol';
import { loadConfig, offerEnd } from '../src/config';
import { PLANS } from '../src/plans';
import { DAY } from '../src/util';
import { harness, subscribe, type Harness } from './helpers';

const ON = { STARTER_OFFER: '1' };
const account = async (h: Harness, token: string) => CloudAccountSchema.parse((await h.call('GET', '/v1/account', { token })).json);
const computer = async (h: Harness, token: string) => CloudComputerSchema.parse((await h.call('GET', '/v1/computer', { token })).json);
const catalog = async (h: Harness) => CloudCatalogSchema.parse((await h.call('GET', '/v1/billing/catalog?v=2')).json);
/** a month passes and the worker charges what is due */
async function nextMonth(h: Harness, days = 30): Promise<number> {
  h.advance(days * DAY + 60_000);
  await h.ctx.repo.jobs.deleteWhere({});
  await h.worker.schedule();
  await h.work();
  return h.payments.charges.at(-1)!.amountHalalas;
}
const switchOff = (h: Harness): void => { (h.ctx.config as { starterOffer: unknown }).starterOffer = null; };

describe('the offer in the catalog', () => {
  it('is absent until the owner switches it on, and the real price never changes', async () => {
    const off = await catalog(await harness());
    expect(off.plans[0]).toMatchObject({ id: 'starter', monthly: { amount: 8_900, display: 'SAR 89' } });
    expect(off.plans.some((p) => p.offer)).toBe(false);
    const on = await catalog(await harness(ON));
    expect(on.plans[0]).toMatchObject({ id: 'starter', monthly: { amount: 8_900, display: 'SAR 89' }, yearly: { amount: 89_000 } });
    expect(on.plans[0]!.offer).toEqual({ monthly: { amount: 4_400, currency: 'SAR', display: 'SAR 44', interval: 'month', taxInclusive: true }, months: 1 });
    // Starter alone, and no team plan
    expect(on.plans.slice(1).some((p) => p.offer)).toBe(false);
    expect(PLANS.starter.monthly).toBe(8_900);
  });

  it('may be read by the website’s pricing page from a browser: the catalog is public', async () => {
    const r = await (await harness(ON)).call('GET', '/v1/billing/catalog?v=2', { headers: { origin: 'https://labib.azoz.cloud' } });
    expect(r.res.headers.get('access-control-allow-origin')).toBe('*');
  });

  it('carries the price, the months and the last day the owner set, and goes when that day is over', async () => {
    const day = new Date(Date.now() + 2 * DAY).toISOString().slice(0, 10);
    const h = await harness({ ...ON, STARTER_OFFER_HALALAS: '2900', STARTER_OFFER_MONTHS: '6', STARTER_OFFER_UNTIL: day });
    expect((await catalog(h)).plans[0]!.offer).toEqual({ monthly: expect.objectContaining({ amount: 2_900, display: 'SAR 29' }), months: 6, endsAt: offerEnd(day) });
    h.advance(4 * DAY);
    expect((await catalog(h)).plans[0]!.offer).toBeUndefined();
    // closed: a newcomer pays the plan's price
    const token = await h.signIn('late@example.com');
    await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly' } });
    expect(h.payments.checkouts.at(-1)!.amountHalalas).toBe(8_900);
    // months 0: no limit is promised a number
    expect((await catalog(await harness({ ...ON, STARTER_OFFER_MONTHS: '0' }))).plans[0]!.offer).toEqual({ monthly: expect.objectContaining({ amount: 4_400 }) });
  });

  it('reads a plain date to the end of that day in Riyadh, and refuses a price or a date that makes no sense', () => {
    expect(offerEnd('2027-01-31')).toBe(Date.parse('2027-01-31T20:59:59.999Z'));
    expect(loadConfig({ MEMORY_DB: '1' }).starterOffer).toBeNull();
    expect(loadConfig({ MEMORY_DB: '1', ...ON }).starterOffer).toEqual({ priceHalalas: 4_400, months: 1, endsAt: null });
    expect(() => loadConfig({ MEMORY_DB: '1', ...ON, STARTER_OFFER_HALALAS: '8900' })).toThrow(/STARTER_OFFER_HALALAS/);
    expect(() => loadConfig({ MEMORY_DB: '1', ...ON, STARTER_OFFER_HALALAS: '0' })).toThrow(/STARTER_OFFER_HALALAS/);
    expect(() => loadConfig({ MEMORY_DB: '1', ...ON, STARTER_OFFER_UNTIL: 'next week' })).toThrow(/STARTER_OFFER_UNTIL/);
  });
});

describe('what is charged under the offer', () => {
  it('charges SAR 44 for the first month by default, then SAR 89 on renewal', async () => {
    const h = await harness(ON);
    const { token } = await subscribe(h);
    expect(h.payments.checkouts[0]).toMatchObject({ amountHalalas: 4_400, currency: 'SAR' });
    expect((await account(h, token)).subscription!.offer).toBeUndefined();
    expect(await nextMonth(h)).toBe(8_900);
  });

  it('charges SAR 44 at checkout and for three months when STARTER_OFFER_MONTHS=3, then SAR 89, and says so on the account', async () => {
    const h = await harness({ ...ON, STARTER_OFFER_MONTHS: '3' });
    const { token } = await subscribe(h);
    expect(h.payments.checkouts[0]).toMatchObject({ amountHalalas: 4_400, currency: 'SAR' });
    let sub = (await account(h, token)).subscription!;
    expect(sub.offer).toEqual({ price: expect.objectContaining({ amount: 4_400, display: 'SAR 44', interval: 'month' }), regular: expect.objectContaining({ amount: 8_900, display: 'SAR 89' }), monthsLeft: 2 });
    expect((await computer(h, token)).plan!.price).toMatchObject({ amount: 4_400 });
    expect(await nextMonth(h)).toBe(4_400);
    expect((await account(h, token)).subscription!.offer!.monthsLeft).toBe(1);
    expect(await nextMonth(h)).toBe(4_400);
    // the three months are spent: the plan's own price from here
    sub = (await account(h, token)).subscription!;
    expect(sub.offer).toBeUndefined();
    expect((await computer(h, token)).plan!.price).toMatchObject({ amount: 8_900 });
    expect(await nextMonth(h)).toBe(8_900);
    expect(await nextMonth(h)).toBe(8_900);
    expect(h.payments.charges.map((c) => c.amountHalalas)).toEqual([4_400, 4_400, 8_900, 8_900]);
  });

  it('is decided by the server: nothing an app sends changes the price, and yearly and the other plans cost what they did', async () => {
    const h = await harness(ON);
    const sneaky = await h.signIn('sneaky@example.com');
    await h.call('POST', '/v1/billing/checkout', { token: sneaky, body: { plan: 'starter', interval: 'monthly', amount: 100, offer: { priceHalalas: 1 }, price: 1 } });
    expect(h.payments.checkouts.at(-1)!.amountHalalas).toBe(4_400);
    for (const [body, amount] of [[{ plan: 'starter', interval: 'yearly' }, 89_000], [{ plan: 'pro', interval: 'monthly' }, 19_900], [{ plan: 'team', interval: 'monthly', members: 2 }, 19_900 + 7_500]] as const) {
      const token = await h.signIn(`${body.plan}-${body.interval}@example.com`);
      await h.call('POST', '/v1/billing/checkout', { token, body });
      expect(h.payments.checkouts.at(-1)!.amountHalalas).toBe(amount);
    }
    // a yearly Starter holds no offer
    const { token } = await subscribe(h, 'year@example.com', { plan: 'starter', interval: 'yearly' });
    expect((await account(h, token)).subscription!.offer).toBeUndefined();
    // with the offer off the same checkout is the plan's price
    const off = await harness();
    await subscribe(off);
    expect(off.payments.checkouts[0]!.amountHalalas).toBe(8_900);
  });

  it('starts after the free trial: the trial’s small charge, then the first month at SAR 44, then SAR 89', async () => {
    const h = await harness({ ...ON, TRIAL_DAYS: '3', TRIAL_PRICE_HALALAS: '100' });
    const { token } = await subscribe(h);
    expect(h.payments.checkouts[0]!.amountHalalas).toBe(100);
    expect((await account(h, token)).subscription).toMatchObject({ trialEndsAt: expect.any(Number), offer: { monthsLeft: 1 } });
    expect(await nextMonth(h, 3)).toBe(4_400);
    expect(await nextMonth(h)).toBe(8_900);
  });

  it('keeps the promise when the owner switches the offer off, or it is switched off before the payment lands', async () => {
    const h = await harness({ ...ON, STARTER_OFFER_MONTHS: '3' });
    const { token } = await subscribe(h);
    // an order made while it was on, paid after
    const late = await h.signIn('late@example.com');
    const co = await h.call('POST', '/v1/billing/checkout', { token: late, body: { plan: 'starter', interval: 'monthly' } });
    switchOff(h);
    expect((await catalog(h)).plans[0]!.offer).toBeUndefined();
    await h.pay(co.json.sessionId);
    expect((await account(h, late)).subscription!.offer).toMatchObject({ monthsLeft: 2 });
    expect(await nextMonth(h)).toBe(4_400);
    expect((await account(h, token)).subscription!.offer).toMatchObject({ monthsLeft: 1 });
    // a newcomer now pays the plan's price
    const next = await h.signIn('next@example.com');
    await h.call('POST', '/v1/billing/checkout', { token: next, body: { plan: 'starter', interval: 'monthly' } });
    expect(h.payments.checkouts.at(-1)!.amountHalalas).toBe(8_900);
  });

  it('does not spend a month on a card that is declined', async () => {
    const h = await harness({ ...ON, STARTER_OFFER_MONTHS: '3' });
    const { token } = await subscribe(h);
    h.payments.declineCharges = true;
    await nextMonth(h);
    expect((await account(h, token)).subscription).toMatchObject({ status: 'past_due', offer: { monthsLeft: 2 } });
    h.payments.declineCharges = false;
    expect(await nextMonth(h, 1)).toBe(4_400);
    expect((await account(h, token)).subscription).toMatchObject({ status: 'active', offer: { monthsLeft: 1 } });
  });

  it('with no limit set, holds the price for as long as the plan stays Starter monthly', async () => {
    const h = await harness({ ...ON, STARTER_OFFER_MONTHS: '0' });
    const { token } = await subscribe(h);
    const offer = (await account(h, token)).subscription!.offer!;
    expect(offer.monthsLeft).toBeUndefined();
    for (let i = 0; i < 5; i++) expect(await nextMonth(h)).toBe(4_400);
  });

  it('ends when the plan leaves Starter monthly: an upgrade is credited what was really paid, and coming back costs SAR 89', async () => {
    const h = await harness(ON);
    const { token } = await subscribe(h);
    h.advance(15 * DAY);
    const pv = CloudPlanChangePreviewSchema.parse((await h.call('POST', '/v1/billing/change-plan/preview', { token, body: { plan: 'pro', interval: 'monthly' } })).json);
    // Pro's 199 less half of the 44 paid (not half of 89): about 177
    expect(pv.chargeNow!.amount).toBeGreaterThan(17_600);
    expect(pv.chargeNow!.amount).toBeLessThanOrEqual(17_700);
    await h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'pro', interval: 'monthly' } });
    expect((await account(h, token)).subscription!.offer).toBeUndefined();
    await h.call('POST', '/v1/billing/change-plan', { token, body: { plan: 'starter', interval: 'monthly' } });
    expect(await nextMonth(h)).toBe(8_900);
    expect((await account(h, token)).subscription).toMatchObject({ plan: 'starter' });
    expect((await account(h, token)).subscription!.offer).toBeUndefined();
    // moving to yearly ends it too
    const y = await subscribe(h, 'yearly@example.com');
    await h.call('POST', '/v1/billing/change-plan', { token: y.token, body: { plan: 'starter', interval: 'yearly' } });
    expect((await account(h, y.token)).subscription!.offer).toBeUndefined();
    expect((await computer(h, y.token)).plan!.price).toMatchObject({ amount: 89_000 });
  });
});

describe('where the offer shows on the server’s own pages', () => {
  it('the panel’s income counts what is really charged, not the list price', async () => {
    const h = await harness({ ...ON, STARTER_OFFER_MONTHS: '3', PANEL_OPERATORS: 'owner@example.com' });
    await subscribe(h, 'a@example.com');
    await subscribe(h, 'b@example.com', { plan: 'pro', interval: 'monthly' });
    const o = await h.services.panel.overview();
    expect(o).toMatchObject({ payingCustomers: 2, monthlyHalalas: 4_400 + 19_900, received30Halalas: 4_400 + 19_900 });
    const { rows } = await h.services.panel.customers('a@example.com');
    expect(rows[0]!.plan).toMatchObject({ plan: 'starter', monthlyHalalas: 4_400, offer: true });
    // once the three months are spent it is the plan's price again
    await nextMonth(h); await nextMonth(h);
    expect((await h.services.panel.overview()).monthlyHalalas).toBe(8_900 + 19_900);
    expect((await h.services.panel.customers('a@example.com')).rows[0]!.plan).toMatchObject({ monthlyHalalas: 8_900, offer: false });
  });

  it('the web account page strikes SAR 89 through beside SAR 44, names the offer and says the later price, in both languages', async () => {
    const h = await harness({ ...ON, STARTER_OFFER_MONTHS: '3' });
    const { token } = await subscribe(h, 'web@example.com');
    const acc = (await h.ctx.repo.accounts.one({ email: 'web@example.com' }))!;
    const web = await h.services.auth.createSession(acc, { name: 'Web', platform: 'web' });
    const page = async (lang: string) => (await h.call('GET', `/account?lang=${lang}`, { headers: { cookie: `__Host-labib_web=${web.token}` } })).json as string;
    const en = await page('en');
    expect(en).toContain('<s>SAR 89 a month</s> <strong>SAR 44 a month</strong>');
    expect(en).toContain('Pre-launch offer: This price holds for 2 more months, then SAR 89 a month.');
    const ar = await page('ar');
    expect(ar).toContain('<s>89 ر.س شهريا</s> <strong>44 ر.س شهريا</strong>');
    expect(ar).toContain('عرض ما قبل الإطلاق: يبقى هذا السعر لشهرين آخرين، ثم 89 ر.س شهريا.');
    // without the offer: the plan's price alone
    const off = await harness();
    await subscribe(off, 'web@example.com');
    const a2 = (await off.ctx.repo.accounts.one({ email: 'web@example.com' }))!;
    const w2 = await off.services.auth.createSession(a2, { name: 'Web', platform: 'web' });
    const plain = (await off.call('GET', '/account?lang=en', { headers: { cookie: `__Host-labib_web=${w2.token}` } })).json as string;
    expect(plain).toContain('<dd>SAR 89 a month</dd>');
    expect(plain).not.toContain('<s>');
    expect(plain).not.toContain('Pre-launch');
    void token;
  });
});

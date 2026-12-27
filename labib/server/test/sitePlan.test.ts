import { describe, expect, it } from 'vitest';
import { harness, subscribe } from './helpers';

describe('the way to the plan on the website', () => {
  it('goes there from the app’s link with a pass that signs in once, for two minutes', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    const go = async (path: string, headers: Record<string, string>) => {
      const r = await h.call('GET', path, { headers });
      return { to: r.res.headers.get('location')!, cookie: (r.res.headers.get('set-cookie') ?? '').split(';')[0]! };
    };
    const swap = (to: string) => h.call('POST', '/v1/auth/site', { body: { t: decodeURIComponent(to.split('&t=')[1]!) } });
    const link = new URL((await h.call('POST', '/v1/billing/portal', { token, body: {} })).json.url as string);
    const a = await go(link.pathname + link.search, { 'accept-language': 'ar' });
    expect(a.to).toMatch(/^https:\/\/web\.test\/account\/#plan&t=/);
    const r = await swap(a.to);
    expect((await h.call('GET', '/v1/overview', { token: r.json.token })).json.account.subscription.plan).toBe('starter');
    // once
    expect((await swap(a.to)).status).toBe(400);
    // from the web version, by its cookie; and not after its two minutes
    const b = await go('/account/plan?lang=en', { cookie: a.cookie });
    expect(b.to).toMatch(/^https:\/\/web\.test\/en\/account\/#plan&t=/);
    h.advance(3 * 60_000);
    expect((await swap(b.to)).status).toBe(400);
    // nothing else this server signs passes for one: the app's own link, say
    expect((await h.call('POST', '/v1/auth/site', { body: { t: link.searchParams.get('t') } })).status).toBe(400);
    // signed out: the sign-in first, then on
    expect((await go('/account/plan?lang=ar', {})).to).toBe('/sign-in?next=%2Faccount%2Fplan&lang=ar');
  });

  it('pays what a plan owes from there, and nothing when nothing is owed', async () => {
    const h = await harness();
    const { token } = await subscribe(h);
    expect((await h.call('POST', '/v1/billing/pay', { token, body: {} })).status).toBe(409);
    const [sub] = await h.ctx.repo.subscriptions.find({});
    await h.ctx.repo.subscriptions.update(sub!.id, { status: 'past_due', pastDueEndsAt: h.now() + 86_400_000 });
    const r = await h.call('POST', '/v1/billing/pay', { token, body: {} });
    expect(await h.ctx.repo.payments.get(r.json.sessionId)).toMatchObject({ purpose: 'checkout', amount: 8900, meta: { plan: 'starter' } });
  });
});

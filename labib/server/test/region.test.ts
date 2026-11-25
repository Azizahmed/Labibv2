import { describe, expect, it } from 'vitest';
import { CloudOverviewSchema } from '@appubot/protocol';
import { harness, subscribe } from './helpers';

describe('the region', () => {
  it('is Riyadh (`sa`) for a plan bought without naming one, in the account, the plan and the computer', async () => {
    const h = await harness();
    const { token } = await subscribe(h, 'region@example.com');
    const r = await h.call('GET', '/v1/overview', { token });
    expect(r.status).toBe(200);
    const o = CloudOverviewSchema.parse(r.json);
    expect(o.account.region).toBe('sa');
    expect(o.computer.plan?.region).toBe('sa');
    expect(o.computer.computer?.region).toBe('sa');
  });

  it('keeps the region a client asks for, now that the protocol knows `sa` beside the old three', async () => {
    const h = await harness();
    const token = await h.signIn('region2@example.com');
    const co = await h.call('POST', '/v1/billing/checkout', { token, body: { plan: 'starter', interval: 'monthly', region: 'eu' } });
    expect(co.status).toBe(200);
    await h.pay(co.json.sessionId);
    await h.work();
    const o = CloudOverviewSchema.parse((await h.call('GET', '/v1/overview', { token })).json);
    expect(o.account.region).toBe('eu');
    const bad = await h.call('POST', '/v1/billing/checkout', { token: await h.signIn('region3@example.com'), body: { plan: 'starter', interval: 'monthly', region: 'mars' } });
    expect(bad.status).toBe(400);
  });
});

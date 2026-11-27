import { describe, expect, it } from 'vitest';
import { build } from '../src/build';
import { loadConfig } from '../src/config';
import { FakeComputerProvider, FakeControl } from '../src/adapters/compute/fake';
import { DevMessenger } from '../src/adapters/messaging';
import { FakePaymentProvider } from '../src/adapters/payment/fake';
import { SECRET } from './helpers';

/** the server as deployed for a test (the real payment wiring: derived webhook key, the test checkout) */
async function server(env: Record<string, string> = {}) {
  const config = loadConfig({ MEMORY_DB: '1', SERVER_SECRET: SECRET, PUBLIC_URL: 'https://api.test', TEST_CHECKOUT_EMAILS: 'Aziz@Example.com, other@example.com', ...env });
  const mail = new DevMessenger(() => undefined);
  const logs: string[] = [];
  const b = await build(config, { compute: new FakeComputerProvider(), control: new FakeControl(), messenger: mail, log: (l) => logs.push(l) });
  const req = (method: string, path: string, o: { token?: string; json?: unknown; form?: Record<string, string> } = {}) => b.app.request(path, {
    method,
    headers: { ...(o.token ? { authorization: `Bearer ${o.token}` } : {}), ...(o.json ? { 'content-type': 'application/json' } : {}), ...(o.form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
    body: o.json ? JSON.stringify(o.json) : o.form ? new URLSearchParams(o.form).toString() : undefined,
  });
  const signIn = async (email: string) => {
    await req('POST', '/v1/auth/otp/request', { json: { identifier: email } });
    const v = await req('POST', '/v1/auth/otp/verify', { json: { identifier: email, code: mail.lastCode(email), device: { name: 'Mac', platform: 'macos' } } });
    return ((await v.json()) as { token: string }).token;
  };
  const checkout = async (token: string) => (await (await req('POST', '/v1/billing/checkout', { token, json: { plan: 'starter', interval: 'monthly' } })).json()) as { checkoutUrl: string; sessionId: string };
  return { b, req, signIn, checkout, logs };
}
const tokenIn = (html: string) => /name="token" value="([^"]+)"/.exec(html)?.[1] ?? '';

describe('test checkout', () => {
  it('sends a listed account to the test page; "Pay (test)" activates the plan and queues the computer', async () => {
    const s = await server();
    const token = await s.signIn('aziz@example.com');
    const co = await s.checkout(token);
    expect(co.checkoutUrl).toBe(`https://api.test/test-checkout/${co.sessionId}`);
    const page = await s.req('GET', `/test-checkout/${co.sessionId}`);
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain('aziz@example.com');
    const post = await s.req('POST', `/test-checkout/${co.sessionId}`, { form: { token: tokenIn(html), result: 'approve' } });
    expect(post.status).toBe(303);
    expect(post.headers.get('location')).toBe(`/checkout/return?order=${co.sessionId}&status=success`);
    const me = await (await s.req('GET', '/v1/account', { token })).json() as { subscription?: { status: string } };
    expect(JSON.stringify(me)).toContain('active');
    expect(await s.b.ctx.repo.jobs.count({ kind: 'computer.create' })).toBe(1);
    // paid: the page no longer offers it
    expect((await s.req('GET', `/test-checkout/${co.sessionId}`)).status).toBe(400);
  });

  it('declines too, and refuses an account that is not listed, a wrong token and an unknown order', async () => {
    const s = await server();
    const a = await s.signIn('other@example.com');
    const co = await s.checkout(a);
    const html = await (await s.req('GET', `/test-checkout/${co.sessionId}`)).text();
    expect((await s.req('POST', `/test-checkout/${co.sessionId}`, { form: { token: 'x'.repeat(40), result: 'approve' } })).status).toBe(403);
    const d = await s.req('POST', `/test-checkout/${co.sessionId}`, { form: { token: tokenIn(html), result: 'decline' } });
    expect(d.headers.get('location')).toContain('status=failure');
    expect((await s.b.ctx.repo.payments.get(co.sessionId))!.status).toBe('declined');

    const stranger = await s.signIn('stranger@example.com');
    const co2 = await s.checkout(stranger);
    expect((await s.req('GET', `/test-checkout/${co2.sessionId}`)).status).toBe(403);
    expect((await s.req('GET', '/test-checkout/ord_nope')).status).toBe(403);
  });

  it('is off without a list, with a real gateway, and in production', async () => {
    const s = await server({ TEST_CHECKOUT_EMAILS: '' });
    const token = await s.signIn('aziz@example.com');
    const co = await s.checkout(token);
    expect(co.checkoutUrl).toMatch(/^https:\/\/pay\.fake\.test\//);
    expect((await s.req('GET', `/test-checkout/${co.sessionId}`)).status).toBe(404);
    expect(loadConfig({ MEMORY_DB: '1', TEST_CHECKOUT_EMAILS: 'a@b.co', PAYMENT_PROVIDER: 'edfapay', EDFAPAY_API_KEY: 'k', EDFAPAY_WEBHOOK_SECRET: 's' }).testCheckout).toBe(false);
    expect(loadConfig({ MEMORY_DB: '1', TEST_CHECKOUT_EMAILS: 'a@b.co' }).testCheckout).toBe(true);
  });

  it('a "paid" webhook signed with the old public fake key is refused: only the server can sign one', async () => {
    const s = await server();
    const token = await s.signIn('aziz@example.com');
    const co = await s.checkout(token);
    const forged = new FakePaymentProvider().webhookForOrder({ orderId: co.sessionId, amountHalalas: 1, saveCard: true });
    const r = await s.b.app.request('/v1/webhooks/edfapay', { method: 'POST', headers: forged.headers, body: forged.body });
    expect(r.status).toBe(401);
    expect((await s.b.ctx.repo.payments.get(co.sessionId))!.status).toBe('pending');
  });
});

import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CranlProvider, RateGate } from '../src/adapters/compute/cranl';
import { HttpControl } from '../src/adapters/compute/control';
import { EdfaPayProvider } from '../src/adapters/payment/edfapay';
import { WebhookSignatureError } from '../src/adapters/payment/types';

type Call = { url: string; method: string; headers: Record<string, string>; body: any };
/** a fetch that answers from a script and records what it was asked */
function scripted(answers: ((c: Call) => { status?: number; json?: unknown; headers?: Record<string, string> })[]) {
  const calls: Call[] = [];
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const call: Call = { url: String(input), method: init?.method ?? 'GET', headers: Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v])), body: init?.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call);
    const a = (answers[calls.length - 1] ?? answers[answers.length - 1]!)(call);
    return new Response(JSON.stringify(a.json ?? {}), { status: a.status ?? 200, headers: { 'content-type': 'application/json', ...(a.headers ?? {}) } });
  }) as typeof fetch;
  return { f, calls };
}

describe('EdfaPay', () => {
  const secret = 'whsec_test';
  const sign = (body: string, s = secret) => createHmac('sha256', s).update(body).digest('hex');
  const hdr = (sig?: string) => ({ get: (n: string) => (n.toLowerCase() === 'x-edfapay-signature' ? sig : undefined) });

  it('starts a hosted checkout the way the initiate page documents', async () => {
    const s = scripted([() => ({ json: { code: 200, message: 'Success', errorCode: null, data: { redirectUrl: 'https://pay.edfapay.com/merchant/abc' } } })]);
    const p = new EdfaPayProvider({ apiKey: 'key-1', webhookSecret: secret, fetch: s.f });
    const r = await p.createCheckout({ orderId: 'ord_1', amountHalalas: 8_900, currency: 'SAR', saveCard: true, customer: { name: 'Ada', email: 'ada@example.com' }, successUrl: 'https://api/ok', failureUrl: 'https://api/no' });
    expect(r).toEqual({ redirectUrl: 'https://pay.edfapay.com/merchant/abc' });
    expect(s.calls[0]).toMatchObject({
      url: 'https://app-api.edfapay.com/api/v1/payment-gateway/initiate', method: 'POST', headers: { 'x-api-key': 'key-1', 'content-type': 'application/json' },
      body: { orderId: 'ord_1', currency: 'SAR', amount: 89, auth: 'N', recurringInit: 'Y', successUrl: 'https://api/ok', failureUrl: 'https://api/no', customerDetails: { name: 'Ada', email: 'ada@example.com' } },
    });
    // no card kept: no recurringInit
    const s2 = scripted([() => ({ json: { data: { redirectUrl: 'https://pay.edfapay.com/x' } } })]);
    await new EdfaPayProvider({ apiKey: 'k', webhookSecret: secret, fetch: s2.f }).createCheckout({ orderId: 'o', amountHalalas: 150, currency: 'SAR', saveCard: false, customer: { name: 'A', email: 'a@b.co' }, successUrl: 'u', failureUrl: 'u' });
    expect(s2.calls[0]!.body).not.toHaveProperty('recurringInit');
    expect(s2.calls[0]!.body.amount).toBe(1.5);
  });

  it('turns a refusal or an unreachable gateway into a provider error', async () => {
    const bad = scripted([() => ({ status: 400, json: { code: 400, message: 'Invalid request body: amount: Amount must be greater than 0;', errorCode: '400', data: null } })]);
    await expect(new EdfaPayProvider({ apiKey: 'k', webhookSecret: secret, fetch: bad.f }).createCheckout({ orderId: 'o', amountHalalas: 0, currency: 'SAR', saveCard: false, customer: { name: 'A', email: 'a@b.co' }, successUrl: 'u', failureUrl: 'u' })).rejects.toMatchObject({ code: 'provider_error', message: expect.stringContaining('Amount must be greater than 0') });
    const down = (async () => { throw new Error('ECONNRESET'); }) as unknown as typeof fetch;
    await expect(new EdfaPayProvider({ apiKey: 'k', webhookSecret: secret, fetch: down }).createCheckout({ orderId: 'o', amountHalalas: 100, currency: 'SAR', saveCard: false, customer: { name: 'A', email: 'a@b.co' }, successUrl: 'u', failureUrl: 'u' })).rejects.toMatchObject({ code: 'provider_error' });
  });

  it('verifies the webhook signature over the raw body and reads the documented payload', () => {
    const p = new EdfaPayProvider({ apiKey: 'k', webhookSecret: secret });
    const body = JSON.stringify({ transactionId: 'tx-1', orderId: 'ord_1', amount: 89, currencyCode: '682', status: 'Approved', channel: 'Payment Gateway', type: 'Purchase', cardToken: 'tok_abc', pgDetails: { reason: null }, rrn: '123' });
    expect(p.parseWebhook(body, hdr(sign(body)))).toEqual({ id: 'tx-1:approved:purchase', transactionId: 'tx-1', orderId: 'ord_1', status: 'approved', rawStatus: 'Approved', type: 'purchase', amountHalalas: 8_900, recurringToken: 'tok_abc' });
    expect(p.parseWebhook(body, hdr(sign(body).toUpperCase()))).toMatchObject({ status: 'approved' });
    expect(() => p.parseWebhook(body, hdr(sign(body, 'other')))).toThrow(WebhookSignatureError);
    expect(() => p.parseWebhook(body, hdr(undefined))).toThrow(WebhookSignatureError);
    expect(() => p.parseWebhook(body + ' ', hdr(sign(body)))).toThrow(WebhookSignatureError);
    const declined = JSON.stringify({ transactionId: 'tx-2', orderId: 'ord_2', amount: 10.5, status: 'Declined', type: 'Purchase', pgDetails: { reason: 'Insufficient funds' } });
    expect(p.parseWebhook(declined, hdr(sign(declined)))).toMatchObject({ status: 'declined', amountHalalas: 1_050, reason: 'Insufficient funds' });
    for (const status of ['Redirect', 'Pending']) {
      const b = JSON.stringify({ transactionId: 'tx-3', orderId: 'o', amount: 1, status, type: 'Purchase' });
      expect(p.parseWebhook(b, hdr(sign(b)))!.status).toBe('pending');
    }
    // not about a payment we can read: acknowledged and ignored
    const other = JSON.stringify({ event: 'invoice.paid' });
    expect(p.parseWebhook(other, hdr(sign(other)))).toBeNull();
    expect(p.parseWebhook('not json', hdr(sign('not json')))).toBeNull();
  });

  it('charges a saved card, refunds, and reads a transaction back', async () => {
    const s = scripted([
      () => ({ json: { statusCode: 200, responseBody: { result: 'SUCCESS', status: 'SUCCESS', payment_id: 'pay-9' } } }),
      () => ({ json: { statusCode: 200, responseBody: { result: 'DECLINED', status: 'FAILED' } } }),
      () => ({ json: { code: 200, message: 'ok', errorCode: null, data: { result: 'accepted', refundId: 'rf-1' } } }),
      () => ({ status: 400, json: { code: 400, message: 'Refund amount exceeds the sale', errorCode: '400', data: null } }),
      () => ({ json: { code: 200, data: { content: [{ transactionId: 'tx-1', orderId: 'ord_1', amount: 89, paymentStatus: 'APPROVED' }] } } }),
      () => ({ json: { code: 200, data: { content: [] } } }),
    ]);
    const p = new EdfaPayProvider({ apiKey: 'k', webhookSecret: secret, fetch: s.f });
    expect(await p.chargeRecurring({ orderId: 'ord_r1', recurringToken: 'tok', amountHalalas: 8_900, currency: 'SAR', description: 'renewal' })).toEqual({ status: 'approved', transactionId: 'pay-9' });
    expect(s.calls[0]).toMatchObject({ url: 'https://app-api.edfapay.com/api/v1/payment-gateway/recurring', body: { transactionId: 'ord_r1', recurringToken: 'tok', amount: 89, order: { number: 'ord_r1', amount: 89, currency: 'SAR', description: 'renewal' } } });
    expect(await p.chargeRecurring({ orderId: 'ord_r2', recurringToken: 'tok', amountHalalas: 100, currency: 'SAR', description: 'x' })).toMatchObject({ status: 'declined' });
    expect(await p.refund({ transactionId: 'tx-1', amountHalalas: 8_900 })).toEqual({ refundId: 'rf-1' });
    expect(s.calls[2]).toMatchObject({ url: 'https://app-api.edfapay.com/api/v1/payment/refund', body: { transactionId: 'tx-1', amount: '89' } });
    await expect(p.refund({ transactionId: 'tx-1', amountHalalas: 9_900 })).rejects.toMatchObject({ code: 'provider_error' });
    expect(await p.getTransaction('tx-1')).toEqual({ status: 'approved', orderId: 'ord_1', amountHalalas: 8_900 });
    expect(s.calls[4]!.url).toBe('https://app-api.edfapay.com/api/v1/transactions/filterTransaction?id=tx-1');
    expect(await p.getTransaction('nope')).toBeNull();
  });

  const charge = (f: typeof fetch) => new EdfaPayProvider({ apiKey: 'k', webhookSecret: secret, fetch: f }).chargeRecurring({ orderId: 'ord_r', recurringToken: 'tok', amountHalalas: 8_900, currency: 'SAR', description: 'renewal' });

  it('says a charge was declined only when it was refused, and unknown when nobody can tell', async () => {
    const answers: [{ status?: number; json?: unknown }, string][] = [
      [{ json: { statusCode: 200, responseBody: { status: 'DECLINED', result: 'DECLINED' } } }, 'declined'],
      [{ json: { statusCode: 200, responseBody: { result: 'REJECTED' } } }, 'declined'],
      [{ status: 400, json: { code: 400, message: 'Invalid token', errorCode: '400' } }, 'declined'],
      // told to wait, no words at all, a success and a refusal in one
      [{ json: { statusCode: 200, responseBody: { status: 'PENDING' } } }, 'unknown'],
      [{ json: {} }, 'unknown'],
      [{ json: { statusCode: 200, responseBody: { status: 'SUCCESS', result: 'DECLINED' } } }, 'unknown'],
      [{ status: 500, json: { message: 'Internal error' } }, 'unknown'],
      [{ status: 502 }, 'unknown'],
      [{ status: 504, json: { statusCode: 200, responseBody: { status: 'FAILED' } } }, 'unknown'],
      // never reached the payment
      [{ status: 401, json: { message: 'Unauthorized' } }, 'unsent'],
      [{ status: 429, json: { message: 'Too many requests' } }, 'unsent'],
    ];
    for (const [a, want] of answers) expect((await charge(scripted([() => a]).f)).status, JSON.stringify(a)).toBe(want);
    // a page instead of an answer, and one that breaks off
    expect((await charge((async () => new Response('<html>Bad gateway</html>', { status: 200 })) as unknown as typeof fetch)).status).toBe('unknown');
    expect((await charge((async () => new Response(new ReadableStream({ start: (c) => c.error(new Error('reset')) }), { status: 200 })) as unknown as typeof fetch)).status).toBe('unknown');
  });

  it('tells a request that never left from one that got no answer', async () => {
    const fails = (code?: string) => (async () => { throw Object.assign(new TypeError('fetch failed'), code ? { cause: Object.assign(new Error(code), { code }) } : {}); }) as unknown as typeof fetch;
    for (const code of ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT']) expect((await charge(fails(code))).status, code).toBe('unsent');
    for (const code of ['ECONNRESET', 'UND_ERR_HEADERS_TIMEOUT', 'EPIPE', undefined]) expect((await charge(fails(code))).status, code).toBe('unknown');
  });

  it('looks an order up in the list, and reads only the rows that are its own payment', async () => {
    const look = async (content: unknown, o: { status?: number } = {}) => {
      const s = scripted([() => ({ ...o, json: { code: 200, data: { content } } })]);
      return { calls: s.calls, found: await new EdfaPayProvider({ apiKey: 'k', webhookSecret: secret, fetch: s.f }).findByOrder('ord_1') };
    };
    const row = (paymentStatus: string | undefined, o: object = {}) => ({ transactionId: 'tx-1', orderId: 'ord_1', amount: 89, transactionStatus: 'SUCCESS', ...(paymentStatus ? { paymentStatus } : {}), ...o });
    const paid = await look([row('APPROVED')]);
    expect(paid.calls[0]!.url).toBe('https://app-api.edfapay.com/api/v1/transactions/filterTransaction?orderId=ord_1');
    expect(paid.found).toEqual({ status: 'approved', transactionId: 'tx-1', amountHalalas: 8_900 });
    for (const no of ['DECLINED', 'FAILED', 'REJECTED', 'CANCELLED']) expect((await look([row(no)])).found!.status, no).toBe('declined');
    for (const open of ['REDIRECT', 'PENDING', undefined]) expect((await look([row(open)])).found!.status, open).toBe('pending');
    // a list that wasn't filtered, nothing yet, and a refund of it
    expect((await look([row('APPROVED', { orderId: 'ord_2' })])).found).toBeNull();
    expect((await look([])).found).toBeNull();
    expect((await look([row('DECLINED', { transactionType: 'REFUND' })])).found).toBeNull();
    // one refused and one taken: it was paid
    expect((await look([row('DECLINED'), row('APPROVED', { transactionId: 'tx-2' })])).found).toMatchObject({ status: 'approved', transactionId: 'tx-2' });
    // the card's token when the row has it, a payment given back since, and one paid twice
    expect((await look([row('APPROVED', { recurringToken: 'tok-9', totalRefundAmount: '0' })])).found).toEqual({ status: 'approved', transactionId: 'tx-1', amountHalalas: 8_900, recurringToken: 'tok-9' });
    expect((await look([row('APPROVED', { recurringToken: null, totalRefundAmount: null })])).found).toEqual({ status: 'approved', transactionId: 'tx-1', amountHalalas: 8_900 });
    expect((await look([row('APPROVED', { totalRefundAmount: '89.00' })])).found).toMatchObject({ refunded: true });
    expect((await look([row('APPROVED'), row('APPROVED', { transactionId: 'tx-r', transactionType: 'REFUND' })])).found).toMatchObject({ transactionId: 'tx-1', refunded: true });
    expect((await look([row('APPROVED', { totalRefundAmount: '89' }), row('APPROVED', { transactionId: 'tx-2' })])).found).toEqual({ status: 'approved', transactionId: 'tx-2', amountHalalas: 8_900 });
    expect((await look([row('APPROVED'), row('APPROVED', { transactionId: 'tx-2' })])).found).toMatchObject({ transactionId: 'tx-1', others: [{ transactionId: 'tx-2', amountHalalas: 8_900 }] });
    await expect(look([], { status: 500 })).rejects.toMatchObject({ code: 'provider_error' });
    // something else answered: that isn't "no payment"
    for (const body of ['<html>One moment</html>', '', '{"code":200}']) {
      await expect(new EdfaPayProvider({ apiKey: 'k', webhookSecret: secret, fetch: async () => new Response(body, { status: 200 }) }).findByOrder('ord_1'), body).rejects.toMatchObject({ code: 'provider_error' });
    }
  });

  it('a refund that didn’t work: refused and never sent mean nothing went back, anything else means nobody knows', async () => {
    const refund = (f: typeof fetch) => new EdfaPayProvider({ apiKey: 'k', webhookSecret: secret, fetch: f }).refund({ transactionId: 'tx-1', amountHalalas: 8_900 }).then(
      () => 'made', (e: { refused?: boolean; unsent?: boolean }) => (e.refused ? 'refused' : e.unsent ? 'unsent' : 'unknown'));
    const says = (status: number, json: unknown): typeof fetch => async () => new Response(typeof json === 'string' ? json : JSON.stringify(json), { status });
    const fails = (code: string): typeof fetch => async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code } }); };
    expect(await refund(says(200, { code: 200, data: { refundId: 'rf-1' } }))).toBe('made');
    for (const [status, json] of [[400, { code: 400, message: 'too much' }], [422, {}], [200, { code: 400, message: 'refunded before' }]] as const) expect(await refund(says(status, json)), JSON.stringify(json)).toBe('refused');
    for (const status of [401, 403, 429]) expect(await refund(says(status, {})), String(status)).toBe('unsent');
    for (const code of ['ECONNREFUSED', 'ENOTFOUND']) expect(await refund(fails(code)), code).toBe('unsent');
    for (const code of ['ECONNRESET', 'UND_ERR_HEADERS_TIMEOUT']) expect(await refund(fails(code)), code).toBe('unknown');
    for (const [status, json] of [[500, { code: 400 }], [502, '<html>'], [408, {}], [200, {}], [200, { code: 200, data: {} }], [200, { code: 500 }], [200, 'ok']] as const) expect(await refund(says(status, json)), `${status} ${JSON.stringify(json)}`).toBe('unknown');
  });
});

describe('CranL', () => {
  const spec = { name: 'labib-cmp_x', image: 'ghcr.io/azizahmed/labib-computer:1', shape: { cpu: 4, memory: 8, disk: 20 }, env: { A: '1' }, port: 7443, labels: { app: 'labib' }, idempotencyKey: 'create-1' };

  it('creates a persistent sandbox from the public image and publishes the gateway port', async () => {
    const s = scripted([() => ({ json: { id: 'sbx_abc', status: 'running' } }), () => ({ json: { port: 7443, url: 'https://7443-sbx_abc.sandbox.cranl.net' } })]);
    const p = new CranlProvider({ apiKey: 'cranl_sk_test', projectId: 'prj_1', fetch: s.f });
    const box = await p.create(spec);
    expect(box).toEqual({ id: 'sbx_abc', status: 'running', publicUrl: 'https://7443-sbx_abc.sandbox.cranl.net' });
    expect(s.calls[0]).toMatchObject({
      url: 'https://app.cranl.com/api/v1/sandboxes', method: 'POST', headers: { authorization: 'Bearer cranl_sk_test' },
      body: { name: 'labib-cmp_x', image: spec.image, vcpu: 4, ram_gb: 8, disk_gb: 20, env: { A: '1' }, keep: true, wait: true, idempotency_key: 'create-1', project_id: 'prj_1' },
    });
    expect(s.calls[1]).toMatchObject({ url: 'https://app.cranl.com/api/v1/sandboxes/sbx_abc/ports', method: 'POST', body: { port: 7443, public: true } });
  });

  it('starts, pauses, stops, resizes, takes checkpoints and restores them, mapping the answers', async () => {
    const s = scripted([
      () => ({ json: { sandbox: { id: 'sbx_1', status: 'sleeping' } } }), () => ({ json: { id: 'sbx_1', status: 'running' } }), () => ({ json: { id: 'sbx_1', status: 'paused' } }), () => ({ json: { id: 'sbx_1', status: 'stopped' } }),
      () => ({ json: {} }), () => ({ json: { id: 'ckp_1', name: 'labib-nightly-20261125', created_at: '2026-11-25T02:10:00Z', size_bytes: 5 } }),
      () => ({ json: { checkpoints: [{ id: 'ckp_1', name: 'labib-nightly-20261125', created_at: 1000 }, { id: 'ckp_2', name: 'labib-manual-x', created_at: 2000 }] } }), () => ({ json: {} }), () => ({ json: {} }),
    ]);
    const p = new CranlProvider({ apiKey: 'k', fetch: s.f });
    expect((await p.get('sbx_1'))!.status).toBe('sleeping');
    expect((await p.start('sbx_1')).status).toBe('running');
    expect((await p.pause('sbx_1')).status).toBe('paused');
    expect((await p.stop('sbx_1')).status).toBe('stopped');
    await p.resize('sbx_1', { cpu: 4, memory: 16, disk: 40 });
    expect((await p.createBackup('sbx_1', 'nightly')).id).toBe('ckp_1');
    expect((await p.listBackups('sbx_1')).map((b) => [b.id, b.kind])).toEqual([['ckp_2', 'manual'], ['ckp_1', 'nightly']]);
    await p.restoreBackup('sbx_1', 'ckp_1');
    await p.deleteBackup('sbx_1', 'ckp_1');
    expect(s.calls.map((c) => `${c.method} ${c.url.replace('https://app.cranl.com/api/v1', '')}`)).toEqual([
      'GET /sandboxes/sbx_1', 'POST /sandboxes/sbx_1/start', 'POST /sandboxes/sbx_1/pause', 'POST /sandboxes/sbx_1/stop', 'POST /sandboxes/sbx_1/resize', 'POST /sandboxes/sbx_1/checkpoints',
      'GET /sandboxes/checkpoints?sandbox_id=sbx_1', 'POST /sandboxes/sbx_1/restore', 'DELETE /sandboxes/checkpoints/ckp_1',
    ]);
    expect(s.calls[4]!.body).toMatchObject({ vcpu: 4, ram_gb: 16, disk_gb: 40 });
    expect(s.calls[7]!.body).toMatchObject({ checkpoint_id: 'ckp_1' });
  });

  it('asks the confirmation a delete needs, then sends its token back', async () => {
    const s = scripted([
      () => ({ status: 409, json: { error: { code: 'confirmation_required', message: 'Confirm', details: { confirm_token: 'cfm_123' } } } }),
      () => ({ json: { deleted: true } }),
    ]);
    await new CranlProvider({ apiKey: 'k', fetch: s.f }).delete('sbx_9');
    expect(s.calls.map((c) => `${c.method} ${c.url.replace('https://app.cranl.com/api/v1', '')}`)).toEqual(['DELETE /sandboxes/sbx_9', 'DELETE /sandboxes/sbx_9?confirm=cfm_123']);
  });

  it('treats an absent sandbox as gone, and a refusal as a provider error with CranL’s own code', async () => {
    const s = scripted([() => ({ status: 404, json: { error: { code: 'not_found', message: 'no' } } }), () => ({ status: 402, json: { error: { code: 'insufficient_credit', message: 'Top up your credit' } } })]);
    const p = new CranlProvider({ apiKey: 'k', fetch: s.f });
    expect(await p.get('sbx_gone')).toBeNull();
    await expect(p.create(spec)).rejects.toMatchObject({ code: 'provider_error', message: expect.stringContaining('insufficient_credit') });
  });

  it('waits out a 429 (Retry-After) and tries again', async () => {
    const waits: number[] = [];
    const s = scripted([() => ({ status: 429, headers: { 'retry-after': '7' }, json: { error: { code: 'rate_limited', message: 'slow down' } } }), () => ({ json: { id: 'sbx_1', status: 'running' } })]);
    const p = new CranlProvider({ apiKey: 'k', fetch: s.f, sleep: async (ms) => { waits.push(ms); } });
    expect((await p.start('sbx_1')).status).toBe('running');
    expect(waits).toEqual([7000]);
    expect(s.calls).toHaveLength(2);
  });

  it('never makes more creates than the limit in a minute (30 an account: it stays under)', async () => {
    let t = 0;
    const waits: number[] = [];
    const gate = new RateGate(25, 60_000, () => t, async (ms) => { waits.push(ms); t += ms; });
    for (let i = 0; i < 25; i++) await gate.take();
    expect(waits).toEqual([]);
    await gate.take(); // the 26th must wait for the first to leave the window
    expect(waits).toHaveLength(1);
    expect(waits[0]).toBeGreaterThanOrEqual(60_000);
    const stamps: number[] = [];
    t = 0;
    const g2 = new RateGate(25, 60_000, () => t, async (ms) => { t += ms; });
    for (let i = 0; i < 80; i++) { await g2.take(); stamps.push(t); }
    for (let i = 25; i < stamps.length; i++) expect(stamps[i]! - stamps[i - 25]!).toBeGreaterThanOrEqual(60_000);
  });

  it('keeps creates under the limit when many are asked at once', async () => {
    const s = scripted([() => ({ json: { id: 'sbx_1', status: 'running' } })]);
    let t = 0;
    const slept: number[] = [];
    const p = new CranlProvider({ apiKey: 'k', fetch: s.f, createsPerMinute: 3, now: () => t, sleep: async (ms) => { slept.push(ms); t += ms; } });
    for (let i = 0; i < 5; i++) await p.create({ ...spec, idempotencyKey: `k${i}` });
    expect(slept.length).toBeGreaterThan(0);
    expect(s.calls.filter((c) => c.url.endsWith('/sandboxes'))).toHaveLength(5);
  });

  it('reads the credit', async () => {
    const s = scripted([() => ({ json: { balance_usd: 12.5, hours_left: 40 } })]);
    expect(await new CranlProvider({ apiKey: 'k', fetch: s.f }).credit()).toEqual({ balanceUsd: 12.5, hoursLeft: 40 });
  });
});

describe('the computer’s control API', () => {
  it('posts to /control/... with the control token and checks the answers against the protocol', async () => {
    const key = Buffer.alloc(32, 1).toString('base64url');
    const s = scripted([
      () => ({ json: { key, version: '1.0.0', revision: 2, publicUrl: 'https://7443-sbx.sandbox.cranl.net' } }),
      () => ({ json: { code: '123456', key, hosts: ['7443-sbx.sandbox.cranl.net'], port: 443, hostName: 'Labib Cloud', expiresAt: 1234 } }),
      () => ({ status: 500, json: {} }),
    ]);
    const c = new HttpControl(s.f);
    const t = { computerId: 'cmp_1', publicUrl: 'https://7443-sbx.sandbox.cranl.net/', controlToken: 'ctl_x' };
    expect((await c.bootstrap(t, { publicUrl: t.publicUrl, backendUrl: 'https://run.labib.bot', hostName: 'Labib Cloud' })).revision).toBe(2);
    expect(s.calls[0]).toMatchObject({ url: 'https://7443-sbx.sandbox.cranl.net/control/bootstrap', headers: { authorization: 'Bearer ctl_x' } });
    expect((await c.pairing(t, { role: 'owner', device: { name: 'Mac', platform: 'macos' }, member: { id: 'acc_1', email: 'a@b.co' } })).code).toBe('123456');
    expect(s.calls[1]!.body).toEqual({ role: 'owner', device: { name: 'Mac', platform: 'macos' }, member: { id: 'acc_1', email: 'a@b.co' } });
    await expect(c.prepare(t, { reason: 'stop', graceMs: 1000 })).rejects.toMatchObject({ code: 'provider_error' });
  });

  it('passes the high-definition page link (voxl) on only when it is https', async () => {
    const s = scripted([
      () => ({ json: { websocketUrl: 'wss://h/websockify?token=a', pageUrl: 'https://h/screen/?token=b' } }),
      () => ({ json: { websocketUrl: 'wss://h/websockify?token=a', pageUrl: 'http://h/screen/?token=b' } }),
      () => ({ json: { websocketUrl: 'wss://h/websockify?token=a' } }),
    ]);
    const c = new HttpControl(s.f);
    const t = { computerId: 'cmp_1', publicUrl: 'https://h/', controlToken: 'ctl_x' };
    expect(await c.desktop(t, 60)).toEqual({ websocketUrl: 'wss://h/websockify?token=a', pageUrl: 'https://h/screen/?token=b' });
    expect(await c.desktop(t, 60)).toEqual({ websocketUrl: 'wss://h/websockify?token=a' });
    expect(await c.desktop(t, 60)).toEqual({ websocketUrl: 'wss://h/websockify?token=a' });
  });
});

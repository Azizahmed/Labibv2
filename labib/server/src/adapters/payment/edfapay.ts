import { createHmac } from 'node:crypto';
import { E } from '../../errors';
import { safeEqual } from '../../util';
import {
  WebhookSignatureError, type ChargeRequest, type ChargeResult, type CheckoutRequest, type CheckoutSession, type PaymentEvent, type PaymentProvider, type PaymentStatus,
} from './types';

/**
 * EdfaPay (Saudi payment gateway), as its public documentation describes it (https://docs.edfapay.com, read 2026-11-25):
 *
 *  - Initiate a hosted checkout: `POST {base}/api/v1/payment-gateway/initiate`, JSON, header `X-API-KEY`.
 *    Body: orderId, currency, amount (decimal), customerDetails{name,email,phone}, auth ('Y'|'N'), recurringInit ('Y'),
 *    successUrl, failureUrl. Answer: `{ code, message, errorCode, data: { redirectUrl } }`.
 *    https://docs.edfapay.com/reference/initiate
 *  - Webhook: `POST` to the URL set in the EdfaPay dashboard (Configuration > Webhook), `text/plain` body holding JSON
 *    (transactionId, orderId, amount, currencyCode, status Redirect|Pending|Approved|Declined, type Purchase|...,
 *    cardToken on saved-card payments). Signed with `X-EdfaPay-Signature` = hex HMAC-SHA256(secret, RAW body), sent only
 *    when a webhook secret is set. EdfaPay retries up to 3 times: duplicates must be harmless.
 *    https://docs.edfapay.com/docs/webhook-validation  https://docs.edfapay.com/docs/webhook-payloads  https://docs.edfapay.com/docs/webhook
 *  - Recurring charge: `POST {base}/api/v1/payment-gateway/recurring` {transactionId, recurringToken, order{number,amount,currency,description}, amount}.
 *    https://docs.edfapay.com/reference/recurring
 *  - Refund: `POST {base}/api/v1/payment/refund` {transactionId, amount}; one refund per transaction. https://docs.edfapay.com/reference/refund-2
 *  - Transaction status: `GET {base}/api/v1/transactions/filterTransaction?id=`. https://docs.edfapay.com/reference/transaction-status
 *
 * ASSUMPTIONS (the documentation does not settle them; verify with EdfaPay before going live):
 *  1. The card token reaches the webhook as `cardToken` (the payload page) or `recurringToken` (the recurring page); both are read.
 *  2. The recurring endpoint answers `{ statusCode: 200, responseBody: { status: 'SUCCESS' | ... } }` as its page shows; any other shape is a decline.
 *  3. Amounts are decimals in SAR (`amount: 89.00`), as the initiate page says "decimal"; webhook `amount` likewise.
 *  4. The documentation covers two API generations (v2 JSON with X-API-KEY, an older form-post one with a request hash). This is the v2 one.
 *  5. The webhook URL (`{PUBLIC_URL}/v1/webhooks/edfapay`) and the secret are set in EdfaPay's dashboard by the owner; no per-request notification URL is documented.
 *  6. A trial is "charge a small amount with saveCard": EdfaPay has no documented zero-amount card verification.
 *
 * VAT invoices (#44, the owner's decision 2026-12-01: EdfaPay calculates and issues them; Labib builds no ZATCA invoicing).
 * Checked 2026-12-01: the webhook payload, the transaction status and initiate's answer have no invoice, receipt or ZATCA
 * field (only `rrn`, a payment reference); initiate takes `issueDate`, `expireDate` and `customerDetails.taxNumber`. So
 * there is nothing to store or link on the account page yet. For that, EdfaPay would need to give, per approved
 * transaction, the invoice's URL or id (in the webhook, or from a documented `GET` by transactionId), and say whether it
 * emails the customer the invoice itself. When it does, the URL goes in `PaymentRow.meta` and the account page links it.
 */
export interface EdfaPayOptions { apiKey: string; webhookSecret: string; baseUrl?: string; fetch?: typeof fetch }

export class EdfaPayProvider implements PaymentProvider {
  readonly name = 'edfapay';
  private base: string;
  private f: typeof fetch;
  constructor(private o: EdfaPayOptions) {
    this.base = (o.baseUrl ?? 'https://app-api.edfapay.com').replace(/\/+$/, '');
    this.f = o.fetch ?? ((i, init) => fetch(i, init));
  }

  private async call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
    let res: Response;
    try {
      res = await this.f(`${this.base}${path}`, {
        method, headers: { 'X-API-KEY': this.o.apiKey, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), accept: 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20_000),
      });
    } catch (e) { throw E.providerError(`EdfaPay is unreachable: ${(e as Error).message}`); }
    const text = await res.text();
    let json: Record<string, unknown> = {};
    try { json = text ? (JSON.parse(text) as Record<string, unknown>) : {}; } catch { json = { message: text.slice(0, 200) }; }
    return { status: res.status, json };
  }

  async createCheckout(req: CheckoutRequest): Promise<CheckoutSession> {
    const { status, json } = await this.call('POST', '/api/v1/payment-gateway/initiate', {
      orderId: req.orderId, currency: req.currency, amount: req.amountHalalas / 100,
      customerDetails: { name: req.customer.name, email: req.customer.email, phone: req.customer.phone ?? '0000000000' },
      auth: 'N', ...(req.saveCard ? { recurringInit: 'Y' } : {}), successUrl: req.successUrl, failureUrl: req.failureUrl,
    });
    const data = json.data as { redirectUrl?: string } | null | undefined;
    if (status >= 400 || !data?.redirectUrl) throw E.providerError(`EdfaPay refused the checkout: ${String(json.message ?? status)}`);
    return { redirectUrl: data.redirectUrl };
  }

  parseWebhook(rawBody: string, headers: { get(name: string): string | null | undefined }): PaymentEvent | null {
    const sig = headers.get('x-edfapay-signature');
    if (!sig) throw new WebhookSignatureError('missing X-EdfaPay-Signature');
    const expected = createHmac('sha256', this.o.webhookSecret).update(rawBody).digest('hex');
    if (!safeEqual(expected, sig.trim().toLowerCase())) throw new WebhookSignatureError();
    let j: Record<string, unknown>;
    try { j = JSON.parse(rawBody) as Record<string, unknown>; } catch { return null; }
    const transactionId = typeof j.transactionId === 'string' ? j.transactionId : '';
    const orderId = typeof j.orderId === 'string' ? j.orderId : '';
    if (!transactionId || !orderId) return null;
    const rawStatus = String(j.status ?? '');
    const status: PaymentStatus = /^approved$/i.test(rawStatus) ? 'approved' : /^declined$/i.test(rawStatus) ? 'declined' : 'pending';
    const t = String(j.type ?? '').toLowerCase();
    const type = (['purchase', 'authorization', 'capture', 'refund', 'void'] as const).find((x) => x === t) ?? 'other';
    const token = typeof j.cardToken === 'string' ? j.cardToken : typeof j.recurringToken === 'string' ? j.recurringToken : undefined;
    const reason = (j.pgDetails as { reason?: string | null } | undefined)?.reason ?? undefined;
    return {
      id: `${transactionId}:${rawStatus.toLowerCase()}:${t}`, transactionId, orderId, status, rawStatus, type,
      amountHalalas: Math.round(Number(j.amount ?? 0) * 100), ...(token ? { recurringToken: token } : {}), ...(reason ? { reason } : {}),
    };
  }

  async chargeRecurring(req: ChargeRequest): Promise<ChargeResult> {
    const { json } = await this.call('POST', '/api/v1/payment-gateway/recurring', {
      transactionId: req.orderId, recurringToken: req.recurringToken, amount: req.amountHalalas / 100,
      order: { number: req.orderId, amount: req.amountHalalas / 100, currency: req.currency, description: req.description },
    });
    const body = json.responseBody as { status?: string; result?: string; payment_id?: string } | undefined;
    if (json.statusCode === 200 && body?.status === 'SUCCESS') return { status: 'approved', ...(body.payment_id ? { transactionId: body.payment_id } : {}) };
    return { status: 'declined', reason: String(body?.result ?? json.message ?? 'declined') };
  }

  async refund(req: { transactionId: string; amountHalalas: number }): Promise<{ refundId: string }> {
    const { json } = await this.call('POST', '/api/v1/payment/refund', { transactionId: req.transactionId, amount: String(req.amountHalalas / 100) });
    const data = json.data as { refundId?: string } | null | undefined;
    if (json.code !== 200 || !data?.refundId) throw E.providerError(`EdfaPay refused the refund: ${String(json.message ?? 'unknown')}`);
    return { refundId: data.refundId };
  }

  async getTransaction(transactionId: string): Promise<{ status: PaymentStatus; orderId: string; amountHalalas: number } | null> {
    const { json } = await this.call('GET', `/api/v1/transactions/filterTransaction?id=${encodeURIComponent(transactionId)}`);
    const row = ((json.data as { content?: Record<string, unknown>[] } | null | undefined)?.content ?? [])[0];
    if (!row) return null;
    const ps = String(row.paymentStatus ?? '').toUpperCase();
    return { status: ps === 'APPROVED' || ps === 'SUCCESS' ? 'approved' : ps === 'DECLINED' || ps === 'FAILED' ? 'declined' : 'pending', orderId: String(row.orderId ?? ''), amountHalalas: Math.round(Number(row.amount ?? 0) * 100) };
  }
}

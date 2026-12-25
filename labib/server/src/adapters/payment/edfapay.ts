import { createHmac } from 'node:crypto';
import { E } from '../../errors';
import { errMessage, safeEqual } from '../../util';
import {
  WebhookSignatureError, type ChargeRequest, type ChargeResult, type CheckoutRequest, type CheckoutSession, type FoundOrder, type PaymentEvent, type PaymentProvider, type PaymentStatus,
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
 *  - The same list by our own order id (read 2026-12-25; docs.edfapay.com itself now asks for a sign-in, so this is from
 *    EdfaPay's public SDK repository, https://github.com/edfapay/edfapay-spm-distribution, README sections 3.1, 7 and 11, and the
 *    published SDK, which calls `/api/v1/transactions/filterTransaction`): it can be filtered by `orderId`, one identifier per
 *    call; `paymentStatus` is the outcome (APPROVED paid; DECLINED, FAILED, REJECTED, CANCELLED not; REDIRECT, PENDING or none
 *    not settled) and `transactionStatus` must not be used, since it is SUCCESS for a declined payment too; the list lags a few
 *    seconds and is rate-limited per key. `recurring` is "not idempotent": after a time-out the order is looked up before
 *    anything is charged again, and a new payment takes a new order id.
 *  - What a row of that list can hold (read 2026-12-25 from the type `TransactionContentDto` in the header of the same published
 *    SDK, 1.0.0-beta): transactionId, orderId, amount, paymentStatus, transactionType, totalRefundAmount, refundStatus and
 *    `recurringToken`, each of them text or null. Its README names no token among the list's keys, and says of the page's
 *    return address that the success one "also loads after a failed 3-D Secure": coming back there proves no payment.
 *
 * ASSUMPTIONS (the documentation does not settle them; verify with EdfaPay before going live):
 *  1. The card token reaches the webhook as `cardToken` (the payload page) or `recurringToken` (the recurring page); both are read.
 *  2. The recurring endpoint answers `{ statusCode: 200, responseBody: { status: 'SUCCESS' | ... } }` as its page shows. Only a word for
 *     no, or a request refused as wrong (400, 402, 422), is a decline; any other answer is `unknown`.
 *  3. Amounts are decimals in SAR (`amount: 89.00`), as the initiate page says "decimal"; webhook `amount` likewise.
 *  4. The documentation covers two API generations (v2 JSON with X-API-KEY, an older form-post one with a request hash). This is the v2 one.
 *  5. The webhook URL (`{PUBLIC_URL}/v1/webhooks/edfapay`) and the secret are set in EdfaPay's dashboard by the owner; no per-request notification URL is documented.
 *  6. A trial is "charge a small amount with saveCard": EdfaPay has no documented zero-amount card verification.
 *  7. The query parameter of the lookup by order is named `orderId`, as the SDK's filter and the rows' own field are. A server that
 *     ignored it would answer other orders' rows: only rows that name ours are read, so that finds nothing and proves nothing.
 *  8. A recurring charge's webhook carries the `orderId` we send as `order.number`.
 *  9. NOT SETTLED: `transactionId` in the recurring request. We send our new order id; EdfaPay's Android example sends the id of
 *     the transaction that saved the card, to `/api/v2/...` where this uses v1. Ask EdfaPay before real renewals.
 *
 * 10. A payment page's row in the list, found by our order id when its webhook is lost: that the row is there for a hosted
 *     payment as for an SDK's, and that its `transactionId` is the webhook's. Were it another, a webhook that comes after the
 *     look would be told to the owner as a second payment; nothing would be charged or started twice.
 * 11. That `recurringToken` in that row is filled for a payment made with `recurringInit: 'Y'`, and is the token the webhook
 *     carries. Nothing depends on it: without it the plan starts, and no card is kept until the webhook or the customer brings one.
 * 12. `totalRefundAmount` above 0 means the payment was given back: such an order starts nothing when it is found late.
 *
 * VAT invoices (#44, the owner's decision 2026-12-01: EdfaPay calculates and issues them; Labib builds no ZATCA invoicing).
 * Checked 2026-12-01: the webhook payload, the transaction status and initiate's answer have no invoice, receipt or ZATCA
 * field (only `rrn`, a payment reference); initiate takes `issueDate`, `expireDate` and `customerDetails.taxNumber`. So
 * there is nothing to store or link on the account page yet. For that, EdfaPay would need to give, per approved
 * transaction, the invoice's URL or id (in the webhook, or from a documented `GET` by transactionId), and say whether it
 * emails the customer the invoice itself. When it does, the URL goes in `PaymentRow.meta` and the account page links it.
 */
export interface EdfaPayOptions { apiKey: string; webhookSecret: string; baseUrl?: string; fetch?: typeof fetch }

/** what EdfaPay's words for a payment mean; any other word: not settled */
const saysYes = (w: unknown): boolean => /^(approved|success)$/i.test(String(w ?? ''));
const saysNo = (w: unknown): boolean => /^(declined|failed|rejected|cancell?ed)$/i.test(String(w ?? ''));
/** no connection was made, so the request never left */
const NEVER_LEFT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT']);
const errorCode = (e: unknown): string => String((e as { cause?: { code?: string } } | undefined)?.cause?.code ?? (e as { code?: string } | undefined)?.code ?? '');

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
    } catch (e) { throw Object.assign(E.providerError(`EdfaPay is unreachable: ${(e as Error).message}`), { unsent: NEVER_LEFT.has(errorCode(e)) }); }
    let text: string;
    try { text = await res.text(); } catch (e) { throw E.providerError(`EdfaPay's answer broke off: ${(e as Error).message}`); }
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
    let r: { status: number; json: Record<string, unknown> };
    try { r = await this.call('POST', '/api/v1/payment-gateway/recurring', {
      transactionId: req.orderId, recurringToken: req.recurringToken, amount: req.amountHalalas / 100,
      order: { number: req.orderId, amount: req.amountHalalas / 100, currency: req.currency, description: req.description },
    }); } catch (e) {
      return { status: (e as { unsent?: boolean }).unsent ? 'unsent' : 'unknown', reason: errMessage(e) };
    }
    const { status, json } = r;
    const body = json.responseBody as { status?: string; result?: string; payment_id?: string } | null | undefined;
    const id = body?.payment_id ? { transactionId: String(body.payment_id) } : {};
    const reason = String(body?.result ?? json.message ?? status);
    if (status >= 500) return { status: 'unknown', reason };
    // turned away at the door (our key, the address, too many requests): no payment was made, and it isn't the card's fault
    if ([401, 403, 404, 429].includes(status) && !body?.status) return { status: 'unsent', reason: `EdfaPay answered ${status}: ${reason}` };
    if (saysNo(body?.status) || (!body?.status && saysNo(body?.result))) return { status: 'declined', ...id, reason };
    if (json.statusCode === 200 && saysYes(body?.status) && !saysNo(body?.result)) return { status: 'approved', ...id };
    // refused as a wrong request: nothing was charged
    if (!body?.status && [400, 402, 422].includes(status) && (json.message !== undefined || json.errorCode !== undefined)) return { status: 'declined', reason };
    return { status: 'unknown', reason };
  }

  async findByOrder(orderId: string): Promise<FoundOrder | null> {
    const { status, json } = await this.call('GET', `/api/v1/transactions/filterTransaction?orderId=${encodeURIComponent(orderId)}`);
    // (an answer that isn't the list, such as a web page of something in between, isn't "no payment")
    if (status >= 400 || !('data' in json)) throw E.providerError(`EdfaPay's list can't be read: ${String(json.message ?? status)}`);
    const list = (json.data as { content?: unknown } | null | undefined)?.content;
    // ours alone, and payments alone: a refund of an order is in the list under its id too
    const ours = (Array.isArray(list) ? (list as Record<string, unknown>[]) : []).filter((x) => x.orderId === orderId && typeof x.transactionId === 'string');
    const isBack = (x: Record<string, unknown>): boolean => /refund|void|reversal/i.test(String(x.transactionType ?? ''));
    const rows = ours.filter((x) => !isBack(x)).map((x): FoundOrder => ({
      status: saysYes(x.paymentStatus) ? 'approved' : saysNo(x.paymentStatus) ? 'declined' : 'pending', transactionId: x.transactionId as string, amountHalalas: Math.round(Number(x.amount ?? 0) * 100),
      ...(typeof x.recurringToken === 'string' && x.recurringToken ? { recurringToken: x.recurringToken } : {}), ...(Number(x.totalRefundAmount ?? 0) > 0 ? { refunded: true } : {}),
    }));
    // of several, money that was taken says most (and wasn't given back), then one that may still be
    const paid = rows.filter((x) => x.status === 'approved').sort((a, b) => Number(!!a.refunded) - Number(!!b.refunded));
    if (!paid[0]) return rows.find((x) => x.status === 'pending') ?? rows[0] ?? null;
    if (paid.length === 1) return { ...paid[0], ...(ours.some((x) => isBack(x) && saysYes(x.paymentStatus)) ? { refunded: true } : {}) };
    const others = paid.slice(1).filter((x) => !x.refunded).map(({ transactionId, amountHalalas }) => ({ transactionId, amountHalalas }));
    return { ...paid[0], ...(others.length ? { others } : {}) };
  }

  async refund(req: { transactionId: string; amountHalalas: number }): Promise<{ refundId: string }> {
    const { status, json } = await this.call('POST', '/api/v1/payment/refund', { transactionId: req.transactionId, amount: String(req.amountHalalas / 100) });
    const data = json.data as { refundId?: string } | null | undefined;
    if (status < 400 && json.code === 200 && data?.refundId) return { refundId: data.refundId };
    const said = String(json.message ?? status);
    // turned away at the door (our key, too many requests): it was never asked
    if ([401, 403, 429].includes(status)) throw Object.assign(E.providerError(`EdfaPay answered ${status}: ${said}`), { unsent: true });
    // a no is a request refused as wrong, in the answer's status or its own code. A broken or late answer is neither yes nor no
    const no = (n: unknown): boolean => typeof n === 'number' && n >= 400 && n < 500 && n !== 408;
    if (status < 500 && (no(status) || no(json.code))) throw E.providerRefused(`EdfaPay refused the refund: ${said}`);
    throw E.providerError(`EdfaPay didn't say whether the refund was made: ${said}`);
  }

  async getTransaction(transactionId: string): Promise<{ status: PaymentStatus; orderId: string; amountHalalas: number } | null> {
    const { json } = await this.call('GET', `/api/v1/transactions/filterTransaction?id=${encodeURIComponent(transactionId)}`);
    const row = ((json.data as { content?: Record<string, unknown>[] } | null | undefined)?.content ?? [])[0];
    if (!row) return null;
    const ps = String(row.paymentStatus ?? '').toUpperCase();
    return { status: ps === 'APPROVED' || ps === 'SUCCESS' ? 'approved' : ps === 'DECLINED' || ps === 'FAILED' ? 'declined' : 'pending', orderId: String(row.orderId ?? ''), amountHalalas: Math.round(Number(row.amount ?? 0) * 100) };
  }
}

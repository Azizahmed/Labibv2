import { createHmac, randomUUID } from 'node:crypto';
import { E } from '../../errors';
import { safeEqual } from '../../util';
import {
  WebhookSignatureError, type ChargeRequest, type ChargeResult, type CheckoutRequest, type CheckoutSession, type FoundOrder, type PaymentEvent, type PaymentProvider, type PaymentStatus,
} from './types';

/**
 * A payment gateway that lives in memory: the dev server's default and the tests'. It signs and checks webhooks exactly
 * like EdfaPay's (HMAC-SHA256 over the raw body in `x-edfapay-signature`), so a test can play "the customer paid" by
 * posting `webhookFor(orderId)` to the real webhook route.
 */
export class FakePaymentProvider implements PaymentProvider {
  readonly name = 'fake';
  readonly checkouts: CheckoutRequest[] = [];
  readonly charges: ChargeRequest[] = [];
  readonly refunds: { transactionId: string; amountHalalas: number }[] = [];
  /** the next recurring charges decline (a card that ran out) */
  declineCharges = false;
  /** can an order be looked up (`findByOrder`), and which ones were */
  lookup = true;
  readonly asked: string[] = [];
  /** the list can't be read (`findByOrder` throws) */
  listDown = false;
  /** what becomes of the next refunds: refused, never sent, not made and not answered, or made and not answered */
  refundFails: 'refused' | 'unsent' | 'unknown' | 'lost' | null = null;
  private txns = new Map<string, { orderId: string; amountHalalas: number; status: PaymentStatus; recurringToken?: string; refunded?: boolean }>();
  /**
   * `secret` signs the webhooks: a deployed server passes one derived from its SERVER_SECRET, so nobody can post a "paid"
   * webhook it did not make. `checkoutBase`: the test checkout page (`<base>/test-checkout/<order>`) instead of a made-up
   * address nobody can open.
   */
  constructor(public secret = 'fake-webhook-secret', private o: { checkoutBase?: string } = {}) {}

  async createCheckout(req: CheckoutRequest): Promise<CheckoutSession> {
    this.checkouts.push(req);
    const base = this.o.checkoutBase ? `${this.o.checkoutBase.replace(/\/+$/, '')}/test-checkout` : 'https://pay.fake.test/checkout';
    return { redirectUrl: `${base}/${encodeURIComponent(req.orderId)}` };
  }

  /** what the gateway would POST when the customer finished (or failed) paying `orderId` */
  webhookFor(orderId: string, o: { status?: 'Approved' | 'Declined' | 'Pending'; transactionId?: string; token?: string | null; type?: string } = {}): { body: string; headers: Record<string, string> } {
    const co = this.checkouts.find((c) => c.orderId === orderId);
    return this.webhookForOrder({ orderId, amountHalalas: co?.amountHalalas ?? 0, saveCard: !!co?.saveCard }, o);
  }

  /** the same, from the order itself (the test checkout page reads it from the database: the server may have restarted) */
  webhookForOrder(order: { orderId: string; amountHalalas: number; saveCard: boolean }, o: { status?: 'Approved' | 'Declined' | 'Pending'; transactionId?: string; token?: string | null; type?: string } = {}): { body: string; headers: Record<string, string> } {
    const { orderId, amountHalalas } = order;
    const transactionId = o.transactionId ?? randomUUID();
    const status = o.status ?? 'Approved';
    this.txns.set(transactionId, { orderId, amountHalalas, status: status === 'Approved' ? 'approved' : status === 'Declined' ? 'declined' : 'pending' });
    const payload = {
      transactionId, orderId, amount: amountHalalas / 100, currencyCode: '682', status, channel: 'Payment Gateway', type: o.type ?? 'Purchase',
      createdAt: new Date().toISOString(), finishedAt: new Date().toISOString(), pgDetails: { reason: status === 'Declined' ? 'insufficient funds' : null },
      ...(o.token === null ? {} : order.saveCard ? { cardToken: o.token ?? `tok_${orderId}` } : {}),
    };
    const body = JSON.stringify(payload);
    return { body, headers: { 'content-type': 'text/plain', 'x-edfapay-signature': createHmac('sha256', this.secret).update(body).digest('hex') } };
  }

  parseWebhook(rawBody: string, headers: { get(name: string): string | null | undefined }): PaymentEvent | null {
    const sig = headers.get('x-edfapay-signature');
    if (!sig || !safeEqual(createHmac('sha256', this.secret).update(rawBody).digest('hex'), sig)) throw new WebhookSignatureError();
    const j = JSON.parse(rawBody) as { transactionId: string; orderId: string; status: string; type: string; amount: number; cardToken?: string; pgDetails?: { reason?: string | null } };
    const status: PaymentStatus = j.status === 'Approved' ? 'approved' : j.status === 'Declined' ? 'declined' : 'pending';
    const t = j.type.toLowerCase();
    return {
      id: `${j.transactionId}:${j.status.toLowerCase()}:${t}`, transactionId: j.transactionId, orderId: j.orderId, status, rawStatus: j.status,
      type: (['purchase', 'authorization', 'capture', 'refund', 'void'] as const).find((x) => x === t) ?? 'other', amountHalalas: Math.round(j.amount * 100),
      ...(j.cardToken ? { recurringToken: j.cardToken } : {}), ...(j.pgDetails?.reason ? { reason: j.pgDetails.reason } : {}),
    };
  }

  async chargeRecurring(req: ChargeRequest): Promise<ChargeResult> {
    this.charges.push(req);
    if (this.declineCharges) return { status: 'declined', reason: 'insufficient funds' };
    const transactionId = randomUUID();
    this.txns.set(transactionId, { orderId: req.orderId, amountHalalas: req.amountHalalas, status: 'approved' });
    return { status: 'approved', transactionId };
  }

  /** a payment the gateway has in its books, whatever its answer was (tests: an answer or a webhook that got lost) */
  book(orderId: string, amountHalalas: number, status: PaymentStatus, more: { recurringToken?: string; refunded?: boolean } = {}): string {
    const transactionId = randomUUID();
    this.txns.set(transactionId, { orderId, amountHalalas, status, ...more });
    return transactionId;
  }

  async findByOrder(orderId: string): Promise<FoundOrder | null> {
    this.asked.push(orderId);
    if (this.listDown) throw new Error('the list can’t be read');
    if (!this.lookup) return null;
    const rows = [...this.txns].filter(([, t]) => t.orderId === orderId);
    const paid = rows.filter(([, t]) => t.status === 'approved').sort(([, a], [, b]) => Number(!!a.refunded) - Number(!!b.refunded));
    const row = paid[0] ?? rows.at(-1);
    if (!row) return null;
    const [transactionId, { status, amountHalalas, recurringToken, refunded }] = row;
    return {
      status, transactionId, amountHalalas, ...(recurringToken ? { recurringToken } : {}), ...(refunded ? { refunded } : {}),
      ...(paid.length > 1 ? { others: paid.slice(1).map(([id, t]) => ({ transactionId: id, amountHalalas: t.amountHalalas })) } : {}),
    };
  }

  async refund(req: { transactionId: string; amountHalalas: number }): Promise<{ refundId: string }> {
    const how = this.refundFails;
    if (how === 'unsent') throw Object.assign(new Error('the payment service could not be reached'), { unsent: true });
    if (how === 'unknown') throw new Error('no answer');
    const txn = this.txns.get(req.transactionId);
    if (how === 'refused' || txn?.refunded) throw E.providerRefused('the refund was refused');
    this.refunds.push(req);
    if (txn) txn.refunded = true;
    if (how === 'lost') throw new Error('no answer');
    return { refundId: `ref_${this.refunds.length}` };
  }

  async getTransaction(transactionId: string): Promise<{ status: PaymentStatus; orderId: string; amountHalalas: number } | null> {
    return this.txns.get(transactionId) ?? null;
  }
}

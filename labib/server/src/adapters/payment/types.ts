/**
 * What the billing code needs from a payment gateway, and nothing about EdfaPay in particular (`edfapay.ts` is one
 * implementation, `fake.ts` the one the tests use). Amounts are halalas (SAR minor units), VAT included.
 */
export interface CheckoutRequest {
  /** our unique order id (`PaymentRow.id`); comes back in the webhook */
  orderId: string;
  amountHalalas: number;
  currency: 'SAR';
  customer: { name: string; email: string; phone?: string };
  /** where the gateway sends the customer after 3-D Secure: our own return page, which hands back to the app */
  successUrl: string;
  failureUrl: string;
  /** keep the card for later charges (renewals, upgrades): the token arrives in the webhook */
  saveCard: boolean;
}
export interface CheckoutSession { redirectUrl: string }

export type PaymentStatus = 'approved' | 'declined' | 'pending';
export interface PaymentEvent {
  /** unique per delivery content: `<transactionId>:<status>:<type>`, the idempotency key */
  id: string;
  transactionId: string;
  orderId: string;
  status: PaymentStatus;
  /** the gateway's own word for the status, for logs */
  rawStatus: string;
  type: 'purchase' | 'authorization' | 'capture' | 'refund' | 'void' | 'other';
  amountHalalas: number;
  /** the token that charges the same card again, present once a `saveCard` payment succeeded */
  recurringToken?: string;
  reason?: string;
}

export interface ChargeRequest { orderId: string; recurringToken: string; amountHalalas: number; currency: 'SAR'; description: string }
/**
 * `declined`: the gateway said no, in so many words. `unknown`: it may have been charged (no answer in time, or one that
 * can't be read): never charged again before that is known. `unsent`: the request never left, so nothing was charged.
 */
export interface ChargeResult { status: 'approved' | 'declined' | 'unknown' | 'unsent'; transactionId?: string; reason?: string }
export interface FoundOrder {
  status: PaymentStatus; transactionId: string; amountHalalas: number;
  /** the saved card's token, when the gateway's list gives it (the webhook is where it is sure to be) */
  recurringToken?: string;
  /** paid, and given back since */
  refunded?: boolean;
  /** the same order paid more than once: the other payments */
  others?: { transactionId: string; amountHalalas: number }[];
}

export class WebhookSignatureError extends Error {
  constructor(message = 'bad webhook signature') { super(message); this.name = 'WebhookSignatureError'; }
}

export interface PaymentProvider {
  readonly name: string;
  createCheckout(req: CheckoutRequest): Promise<CheckoutSession>;
  /**
   * Check the signature of a webhook delivery over its RAW body, then read it. Throws `WebhookSignatureError`.
   * Returns null for a delivery that is not about a payment (an invoice event, say): acknowledge and ignore.
   */
  parseWebhook(rawBody: string, headers: { get(name: string): string | null | undefined }): PaymentEvent | null;
  /** charge a saved card now (renewals, upgrades). An error thrown is an `unknown` result */
  chargeRecurring(req: ChargeRequest): Promise<ChargeResult>;
  /** what became of our order, by its own id. Null: the gateway lists no payment for it, which isn't proof that there is none */
  findByOrder(orderId: string): Promise<FoundOrder | null>;
  /**
   * Return money for a transaction (a full or partial refund; the gateway allows one per transaction). What it throws says
   * what is known: `refused` (the gateway said no) and `unsent` (it was never asked) mean that nothing went back; anything
   * else means nobody knows, so the refund isn't asked for again before the transaction was looked up.
   */
  refund(req: { transactionId: string; amountHalalas: number }): Promise<{ refundId: string }>;
  /** read a transaction back (reconciliation: when a webhook never came) */
  getTransaction(transactionId: string): Promise<{ status: PaymentStatus; orderId: string; amountHalalas: number } | null>;
}

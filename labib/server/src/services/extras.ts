import type { Ctx } from '../context';
import type { AccountRow, PaymentRow } from '../db/tables';

/** an order for something extra (an hour of voice, a pack of photos) and its payment page */
export async function extraCheckout(ctx: Ctx, account: AccountRow, order: PaymentRow): Promise<{ checkoutUrl: string; sessionId: string }> {
  await ctx.repo.payments.insert(order);
  const back = (status: 'success' | 'failure') => `${ctx.config.publicUrl}/checkout/return?order=${encodeURIComponent(order.id)}&status=${status}${order.meta.web ? '&to=web' : ''}`;
  try {
    const s = await ctx.payments.createCheckout({
      orderId: order.id, amountHalalas: order.amount, currency: 'SAR', saveCard: false,
      customer: { name: account.name ?? account.email.split('@')[0]!, email: account.email, ...(account.phone ? { phone: account.phone } : {}) },
      successUrl: back('success'), failureUrl: back('failure'),
    });
    return { checkoutUrl: s.redirectUrl, sessionId: order.id };
  } catch (e) {
    await ctx.repo.payments.update(order.id, { status: 'declined', updatedAt: ctx.clock() });
    throw e;
  }
}

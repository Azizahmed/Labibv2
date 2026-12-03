import { describe, expect, it } from 'vitest';
import { CloudNoticesSchema } from '@appubot/protocol';
import { refundCommand } from '../src/admin/refund';
import { backendTokenFor } from '../src/context';
import { DAY } from '../src/util';
import { harness, subscribe, type Harness } from './helpers';

const computerOf = async (h: Harness, email: string) => {
  const a = (await h.ctx.repo.accounts.one({ email }))!;
  return (await h.ctx.repo.computers.one({ ownerKind: 'account', ownerId: a.id }))!;
};
const notices = async (h: Harness, token: string) => CloudNoticesSchema.parse((await h.call('GET', '/v1/computer/notices?after=0', { token })).json);
const lowCredit = async (h: Harness) => { h.compute.credits = { balanceUsd: 3, hoursLeft: 20 }; await h.worker.checkCredit(); };

describe('the low-credit warning', () => {
  it('reaches the operators’ own computers as a notice, never a customer’s, at most once a day', async () => {
    const h = await harness({ ALERT_ACCOUNTS: 'Ops@Labib.test' });
    const ops = await subscribe(h, 'ops@labib.test');
    const customer = await subscribe(h, 'customer@example.com');
    await lowCredit(h);
    expect(h.logs.some((l) => l.includes('ALERT') && l.includes('credit is low'))).toBe(true);
    const mine = await notices(h, ops.token);
    expect(mine.items).toEqual([expect.objectContaining({ kind: 'credit_low', bot: 'Labib', seq: 1 })]);
    expect(mine.seq).toBe(1);
    expect((await notices(h, customer.token)).items).toEqual([]);
    // the next check the same day: no second notice; a day later: one more
    await lowCredit(h);
    expect((await notices(h, ops.token)).items).toHaveLength(1);
    h.advance(DAY + 1000);
    await lowCredit(h);
    expect((await notices(h, ops.token)).items).toHaveLength(2);
  });

  it('CranL’s own credit webhook raises it too', async () => {
    const h = await harness({ ALERT_ACCOUNTS: 'ops@labib.test' });
    const ops = await subscribe(h, 'ops@labib.test');
    await h.services.computers.providerEvent('credit.low', {});
    expect((await notices(h, ops.token)).items.map((n) => n.kind)).toEqual(['credit_low']);
  });

  it('a computer notice that arrives with the same number is kept, after it, and the computer is told to number past it', async () => {
    const h = await harness({ ALERT_ACCOUNTS: 'ops@labib.test' });
    const ops = await subscribe(h, 'ops@labib.test');
    await lowCredit(h);
    const c = await computerOf(h, 'ops@labib.test');
    // the computer hadn't heard of the backend's notice 1 and sends its own 1
    const hb = await h.call('POST', '/v1/computer/heartbeat', {
      token: backendTokenFor(h.ctx, c.id), body: { busy: false, clients: 0, takeover: false, noticeSeq: 1, notices: [{ seq: 1, at: h.now(), bot: 'Ada', kind: 'done' }] },
    });
    expect(hb.json.noticeSeq).toBe(2);
    expect((await notices(h, ops.token)).items.map((n) => [n.seq, n.kind, n.bot])).toEqual([[1, 'credit_low', 'Labib'], [2, 'done', 'Ada']]);
  });

  it('nothing without ALERT_ACCOUNTS but the log line', async () => {
    const h = await harness();
    const ops = await subscribe(h, 'ops@labib.test');
    await lowCredit(h);
    expect((await notices(h, ops.token)).items).toEqual([]);
  });
});

describe('the operator’s refund', () => {
  it('refunds an approved payment once, all of it or part, through the gateway', async () => {
    const h = await harness();
    const { orderId } = await subscribe(h);
    await expect(refundCommand(h.services, [orderId, '0'])).rejects.toThrow(/between 1 and/);
    const pay = (await h.ctx.repo.payments.get(orderId))!;
    await expect(refundCommand(h.services, [orderId, String(pay.amount + 1)])).rejects.toThrow(/between 1 and/);
    expect(await refundCommand(h.services, [orderId, '500'])).toMatch(/^refunded 500 halalas of ord_/);
    expect(h.payments.refunds).toEqual([{ transactionId: pay.providerTxnId, amountHalalas: 500 }]);
    expect((await h.ctx.repo.payments.get(orderId))!.meta.refund).toMatchObject({ amountHalalas: 500 });
    // the gateway allows one refund per transaction
    await expect(refundCommand(h.services, [orderId])).rejects.toThrow(/refunded already/);
    expect(h.payments.refunds).toHaveLength(1);
  });

  it('refuses what isn’t an approved order, and junk arguments', async () => {
    const h = await harness();
    await expect(refundCommand(h.services, [])).rejects.toThrow(/usage/);
    await expect(refundCommand(h.services, ['ord_x', '-5'])).rejects.toThrow(/usage/);
    await expect(refundCommand(h.services, ['ord_unknown'])).rejects.toThrow(/can’t be refunded/);
  });

  it('has no HTTP route: only someone with the server’s settings can refund', async () => {
    const h = await harness();
    const token = await h.signIn('a@example.com');
    for (const p of ['/v1/billing/refund', '/v1/admin/refund', '/refund']) expect((await h.call('POST', p, { token, body: { orderId: 'ord_x' } })).status).toBe(404);
  });
});

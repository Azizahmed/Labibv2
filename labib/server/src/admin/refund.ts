import { pathToFileURL } from 'node:url';
import { build } from '../build';
import { loadConfig } from '../config';
import type { Services } from '../services';
import { errMessage } from '../util';

/**
 * The operator's refund (docs/PLAN.md, 5.3): `pnpm --filter @labib/server refund <order id> [halalas]`, run where the
 * server runs, with its environment. There is no HTTP route on purpose: only someone with the server's own settings can
 * refund. All of the payment by default; one refund per payment (the gateway's rule).
 */
export async function refundCommand(s: Services, args: string[]): Promise<string> {
  const [order, amount] = args;
  if (!order || !/^ord_[A-Za-z0-9_-]{1,80}$/.test(order) || (amount !== undefined && !/^\d+$/.test(amount))) {
    throw new Error('usage: refund <order id: ord_…> [amount in halalas, default: all of it]');
  }
  const r = await s.billing.refund(order, amount === undefined ? undefined : Number(amount));
  return `refunded ${r.amountHalalas} halalas of ${order} (refund ${r.refundId})`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = loadConfig();
  const b = await build(config);
  try {
    console.log(await refundCommand(b.services, process.argv.slice(2)));
  } catch (e) {
    console.error(errMessage(e));
    process.exitCode = 1;
  } finally { await b.close(); }
}

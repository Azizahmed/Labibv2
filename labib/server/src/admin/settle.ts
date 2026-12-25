import { pathToFileURL } from 'node:url';
import { build } from '../build';
import { loadConfig } from '../config';
import type { Services } from '../services';
import { errMessage } from '../util';

/**
 * The operator settles a charge nobody answered (the alert `billing.open`), once they have looked its order up at the
 * payment service: `pnpm --filter @labib/server settle <order id> paid <the payment's transaction id>`, or `… unpaid`.
 * Run where the server runs, like the refund. Nothing is charged by it.
 */
export async function settleCommand(s: Services, args: string[]): Promise<string> {
  const [order, what, txn, more] = args;
  const right = what === 'paid' ? !!txn && /^[A-Za-z0-9_-]{3,100}$/.test(txn) && more === undefined : what === 'unpaid' && txn === undefined;
  if (!order || !/^ord_[A-Za-z0-9_-]{1,80}$/.test(order) || !right) throw new Error('usage: settle <order id: ord_…> paid <transaction id at the payment service> | settle <order id> unpaid');
  return s.billing.settleByHand(order, txn ?? null);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = loadConfig();
  const b = await build(config);
  try {
    console.log(await settleCommand(b.services, process.argv.slice(2)));
  } catch (e) {
    console.error(errMessage(e));
    process.exitCode = 1;
  } finally { await b.close(); }
}

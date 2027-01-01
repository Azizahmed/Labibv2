import { pathToFileURL } from 'node:url';
import { build } from '../build';
import { loadConfig } from '../config';
import type { Services } from '../services';
import { errMessage } from '../util';

/**
 * The operator's refund (docs/PLAN.md, 5.3): `pnpm --filter @labib/server refund <order id> [halalas]`, run where the
 * server runs, with its environment. An owner can also refund from the panel (ops/acts.ts, by the same rules, with a reason and
 * an authenticator code); what the gateway never answered is settled here alone. All of the payment by default; one refund per payment (the gateway's rule). For a refund that was asked for and
 * never answered, after looking it up at the gateway: `refund <order id> again` when nothing went back, `refund <order id> done`
 * when it did (also one made in the gateway's own dashboard). `done` sends nothing, but the plan ends by it too.
 *
 * All of what a plan's current period was paid with, given back, ends the plan. `say` gets what will happen to the plan
 * before the refund is asked for; the answer says whether it ended.
 */
export async function refundCommand(s: Services, args: string[], say: (line: string) => void = () => undefined): Promise<string> {
  const seen = args.length > 1 && (args.at(-1) === 'again' || args.at(-1) === 'done') ? (args.at(-1) as 'again' | 'done') : undefined;
  const [order, amount, ...more] = seen ? args.slice(0, -1) : args;
  if (!order || !/^ord_[A-Za-z0-9_-]{1,80}$/.test(order) || (amount !== undefined && !/^\d+$/.test(amount)) || more.length) {
    throw new Error('usage: refund <order id: ord_…> [amount in halalas, default: all of it] [again | done]');
  }
  const halalas = amount === undefined ? undefined : Number(amount);
  const means = await s.billing.refundMeans(order, halalas);
  if (means) say(means);
  const r = await s.billing.refund(order, halalas, seen);
  const ended = await s.billing.endedBy(order);
  return [
    `${seen === 'done' ? 'written down as refunded:' : 'refunded'} ${r.amountHalalas} halalas of ${order} (refund ${r.refundId})`,
    ...(ended ? [`the plan has ended${ended.keptUntil ? `; its files are kept until ${new Date(ended.keptUntil).toISOString().slice(0, 10)}` : ''}`] : []),
  ].join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = loadConfig();
  const b = await build(config);
  try {
    console.log(await refundCommand(b.services, process.argv.slice(2), (line) => console.log(line)));
  } catch (e) {
    console.error(errMessage(e));
    process.exitCode = 1;
  } finally { await b.close(); }
}

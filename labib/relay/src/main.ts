/**
 * The relay process: `pnpm --filter @labib/relay start` (settings from the environment, see .env.example).
 * SIGTERM and SIGINT drain it: computers are told to come back spread over a few seconds (close 1012) before it exits.
 */
import { loadRelayConfig } from './config';
import { FcmSender } from './fcm';
import { Relay } from './relay';
import { HttpWaker, type Waker } from './wake';

const stamp = (line: string): void => console.log(`${new Date().toISOString()} ${line}`);

let config;
try {
  config = loadRelayConfig();
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}

const b = config.backend;
const waker: Waker | null = b.url && b.token
  ? new HttpWaker({ url: b.url, token: b.token, cooldownMs: b.cooldownMs, unknownMs: b.unknownMs, timeoutMs: b.timeoutMs, concurrency: b.concurrency, log: stamp })
  : null;

// phone notifications: off without a Firebase key, or with one that can't be used (the relay does everything else)
const push = config.push.account && config.ticketPublicKey ? new FcmSender({ account: config.push.account, inFlight: config.limits.pushesInFlight, log: stamp }) : null;
if (config.push.problem) stamp(`push: FIREBASE_SERVICE_ACCOUNT can't be used: ${config.push.problem}. Notifications are off.`);
else if (config.push.account && !push) stamp('push: CONNECT_TICKET_PUBLIC_KEY_HEX is needed to know who may send. Notifications are off.');

const relay = new Relay(config, { waker, push, log: stamp });
const port = await relay.listen();
stamp(`relay listening on ${config.host}:${port} (tickets: ${config.tickets}, wake: ${waker ? b.url : 'off'}, push: ${push ? 'on' : 'off'}, proxies trusted: ${config.trustProxy})`);
// asked now rather than at the first notice, so /health tells the truth from the start (nothing is sent)
void push?.check().then((r) => stamp(r === 'ok' ? 'push: Google takes the Firebase key' : r === 'busy' ? 'push: Google could not be asked about the key yet' : 'push: notifications are off until Google takes the key'));

let stopping = false;
for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.on(sig, () => {
    if (stopping) process.exit(1);
    stopping = true;
    stamp(`${sig}: draining`);
    relay.drain().then(() => process.exit(0), () => process.exit(1));
  });
}
process.on('unhandledRejection', (e) => stamp(`unhandled rejection: ${e instanceof Error ? e.message : String(e)}`));

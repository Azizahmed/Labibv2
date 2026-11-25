/**
 * The relay process: `pnpm --filter @labib/relay start` (settings from the environment, see .env.example).
 * SIGTERM and SIGINT drain it: computers are told to come back spread over a few seconds (close 1012) before it exits.
 */
import { loadRelayConfig } from './config';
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

const relay = new Relay(config, { waker, log: stamp });
const port = await relay.listen();
stamp(`relay listening on ${config.host}:${port} (tickets: ${config.tickets}, wake: ${waker ? b.url : 'off'}, proxies trusted: ${config.trustProxy})`);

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

/**
 * `labib-headless --data <dir> --bots <dir>`: Labib's core on a cloud computer. See `config.ts` for what it reads.
 * Exit codes: 0 stopped by a signal, 1 failed to start, 2 bad configuration.
 */
// first: with LABIB_AGENT_USER, every program this core starts runs as the agents' user (before any other module loads)
import './agentGuard';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ConfigError, parseConfig, usage } from './config';
import { applyEnvironment, takeEnvFile } from './env';
import { startHeadless, stdLogger } from './start';

const STOP_GRACE_MS = 8000;

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) { console.log(usage()); return; }
  takeEnvFile();
  let cfg;
  try {
    cfg = parseConfig(argv, process.env, dirname(fileURLToPath(import.meta.url)));
  } catch (e) {
    if (!(e instanceof ConfigError)) throw e;
    console.error(`labib-headless: ${e.message}\n\n${usage()}`);
    process.exit(2);
  }
  applyEnvironment(cfg);
  const log = stdLogger(process.env.LABIB_DEBUG === '1');
  let h: Awaited<ReturnType<typeof startHeadless>>;
  try {
    h = await startHeadless(cfg, { log });
  } catch (e) {
    log.error('labib-headless failed to start', e instanceof Error ? e.stack ?? e.message : String(e));
    process.exit(1);
  }
  let stopping = false;
  const stop = (sig: string): void => {
    if (stopping) return;
    stopping = true;
    log.info(`labib-headless: ${sig}, stopping`);
    void Promise.race([h.stop(), new Promise((r) => setTimeout(r, STOP_GRACE_MS))]).finally(() => process.exit(0));
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('unhandledRejection', (e) => log.error('unhandled rejection', e instanceof Error ? e.stack ?? e.message : String(e)));
  process.on('uncaughtException', (e) => log.error('uncaught exception', e.stack ?? e.message));
}

void main();

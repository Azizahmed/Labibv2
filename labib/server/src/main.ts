import { serve } from '@hono/node-server';
import { build } from './build';
import { loadConfig } from './config';
import { attachVoiceLive } from './http/live';
import type { Server } from 'node:http';

/** `pnpm --filter @labib/server start`: the API and (unless RUN_WORKER=0) the provisioning worker in one process. */
async function main(): Promise<void> {
  const config = loadConfig();
  const b = await build(config, { trustProxy: config.trustProxy });
  if (config.RUN_WORKER) b.worker.start();
  const server = serve({ fetch: b.app.fetch, port: config.PORT, hostname: config.HOST }, (i) => b.ctx.log(`labib-server listening on ${i.address}:${i.port} (payments: ${b.ctx.payments.name}, computers: ${b.ctx.compute.name}, worker: ${config.RUN_WORKER})`));
  // live calls: the WebSocket upgrades of /v1/voice/live (http/live.ts)
  const live = attachVoiceLive(server as Server, b.services);
  const stop = (): void => {
    b.ctx.log('shutting down');
    void live.close();
    server.close(() => { void b.close().then(() => process.exit(0)); });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });

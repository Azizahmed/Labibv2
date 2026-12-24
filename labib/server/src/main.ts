import { serve } from '@hono/node-server';
import { build } from './build';
import { loadConfig } from './config';
import { attachVoiceLive } from './http/live';
import type { Server } from 'node:http';
import { errMessage } from './util';

/** `pnpm --filter @labib/server start`: the API and (unless RUN_WORKER=0) the provisioning worker in one process. */
async function main(): Promise<void> {
  const config = loadConfig();
  const b = await build(config, { trustProxy: config.trustProxy });
  // A promise nobody waited for failed: Node would end the process, and with it every job and live call under way. One
  // such failure says nothing about the rest, so it is logged and told, as the relay and hostd do. (A thrown error nobody
  // caught still ends the process: its state isn't known, and the platform starts a new one.)
  process.on('unhandledRejection', (e) => {
    b.ctx.log(`unhandled rejection: ${e instanceof Error ? e.stack ?? e.message : String(e)}`);
    void b.ctx.alerts.event('process:unhandled', 'The backend has an error nobody handles', { key: errMessage(e).slice(0, 80), text: errMessage(e) });
  });
  b.ctx.log(config.alertEmails.length && b.ctx.keptMailer.configured ? `alerts are emailed to ${config.alertEmails.length} address(es)` : `alerts are in the log only: set ${b.ctx.keptMailer.configured ? 'ALERT_EMAILS' : 'SNDR_API_KEY (or EMAIL_API_KEY)'}`);
  if (!config.otpSignIn && !config.google) b.ctx.log('NOBODY CAN SIGN IN: OTP_SENDER is none and Google isn’t set up. Set OTP_SENDER=email (or leave it out)');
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

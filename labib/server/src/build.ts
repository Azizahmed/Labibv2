import { createHash, createHmac } from 'node:crypto';
import type { Hono } from 'hono';
import { CranlProvider } from './adapters/compute/cranl';
import { HttpControl } from './adapters/compute/control';
import { HostProvider } from './adapters/compute/host';
import { FakeComputerProvider, FakeControl } from './adapters/compute/fake';
import { DevMessenger, NoResetMailer, UnconfiguredMessenger } from './adapters/messaging';
import { GoogleOidc } from './adapters/google';
import { EdfaPayProvider } from './adapters/payment/edfapay';
import { FakePaymentProvider } from './adapters/payment/fake';
import { FakeLiveProvider, FakeSpeechProvider } from './adapters/speech/fake';
import { GeminiSpeechProvider } from './adapters/speech/gemini';
import { GeminiLiveProvider } from './adapters/speech/geminiLive';
import type { Config } from './config';
import type { Ctx } from './context';
import { memoryRepo, pgRepo, type Repo } from './db/repo';
import { createApp } from './http/app';
import { createServices, type Services } from './services';
import { sleep, systemClock } from './util';
import { Worker } from './worker/worker';

export interface Built { app: Hono<any>; services: Services; worker: Worker; ctx: Ctx; close(): Promise<void> }

/** Wire the configured adapters (or the ones a test passes in) into the context, services, HTTP app and worker. */
export async function build(config: Config, over: Partial<Ctx> & { repo?: Repo; trustProxy?: number } = {}): Promise<Built> {
  const repo = over.repo ?? (config.DATABASE_URL ? await pgRepo(config.DATABASE_URL) : memoryRepo());
  const log = over.log ?? ((l: string) => console.log(`${new Date().toISOString()} ${l}`));
  const ctx: Ctx = {
    config, repo, log, clock: systemClock, sleep,
    payments: config.PAYMENT_PROVIDER === 'edfapay'
      ? new EdfaPayProvider({ apiKey: config.EDFAPAY_API_KEY!, webhookSecret: config.EDFAPAY_WEBHOOK_SECRET!, baseUrl: config.EDFAPAY_BASE_URL })
      // its webhooks are signed with a key derived from the server secret: nobody else can post a "paid" one
      : new FakePaymentProvider(createHmac('sha256', config.serverSecret).update('fake-payment-webhook').digest('hex'), config.testCheckout ? { checkoutBase: config.publicUrl } : {}),
    compute: config.COMPUTE_PROVIDER === 'cranl'
      ? new CranlProvider({ apiKey: config.CRANL_API_KEY!, baseUrl: config.CRANL_BASE_URL, ...(config.CRANL_PROJECT_ID ? { projectId: config.CRANL_PROJECT_ID } : {}) })
      : config.COMPUTE_PROVIDER === 'host' ? new HostProvider(config.computeHosts)
      : new FakeComputerProvider(),
    speech: config.SPEECH_PROVIDER === 'gemini'
      ? new GeminiSpeechProvider({ apiKey: config.GEMINI_API_KEY!, model: config.GEMINI_LIVE_MODEL, voice: config.GEMINI_VOICE, baseUrl: config.GEMINI_BASE_URL })
      : config.SPEECH_PROVIDER === 'fake' ? new FakeSpeechProvider() : null,
    live: config.SPEECH_PROVIDER === 'gemini'
      ? new GeminiLiveProvider({ apiKey: config.GEMINI_API_KEY!, model: config.GEMINI_LIVE_MODEL, voice: config.GEMINI_VOICE, baseUrl: config.GEMINI_BASE_URL })
      : config.SPEECH_PROVIDER === 'fake' ? new FakeLiveProvider() : null,
    control: config.COMPUTE_PROVIDER === 'fake' ? new FakeControl() : new HttpControl(),
    messenger: config.OTP_SENDER === 'dev' ? new DevMessenger(log) : new UnconfiguredMessenger(),
    resetMailer: new NoResetMailer(),
    google: config.google ? new GoogleOidc(config.google) : null,
    connectTicketSecret: config.CONNECT_TICKET_SECRET_HEX
      ? Uint8Array.from(Buffer.from(config.CONNECT_TICKET_SECRET_HEX, 'hex'))
      // development: a stable key derived from the server secret, so tickets survive a restart
      : config.production ? null : Uint8Array.from(createHash('sha256').update(`ticket:${config.serverSecret}`).digest()),
    ...over,
  };
  const services = createServices(ctx);
  const app = createApp(services, { trustProxy: over.trustProxy ?? config.trustProxy });
  const worker = new Worker(services);
  return { app, services, worker, ctx, close: async () => { worker.stop(); await repo.close(); } };
}

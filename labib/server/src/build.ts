import { createHash, createHmac } from 'node:crypto';
import type { Hono } from 'hono';
import { CranlProvider } from './adapters/compute/cranl';
import { HttpControl } from './adapters/compute/control';
import { HostProvider, type ComputeHost } from './adapters/compute/host';
import { openSecret, sealSecret } from './panel/totp';
import { FakeComputerProvider, FakeControl } from './adapters/compute/fake';
import { DevMessenger, NoKeptMailer, NoResetMailer, UnconfiguredMessenger } from './adapters/messaging';
import { CranlMailer } from './adapters/messaging/cranl';
import { BackedMailer, EmailMessenger } from './adapters/messaging/mailer';
import { SndrMailer } from './adapters/messaging/sndr';
import { GoogleOidc } from './adapters/google';
import { EdfaPayProvider } from './adapters/payment/edfapay';
import { FakePaymentProvider } from './adapters/payment/fake';
import { FakePhotos } from './adapters/photo/fake';
import { OpenRouterPhotos } from './adapters/photo/openrouter';
import { FakeLiveProvider, FakeSpeechProvider } from './adapters/speech/fake';
import { GeminiSpeechProvider } from './adapters/speech/gemini';
import { GeminiLiveProvider } from './adapters/speech/geminiLive';
import { S3Store } from './adapters/store/s3';
import type { Config } from './config';
import type { Ctx } from './context';
import { memoryRepo, pgRepo, type Repo } from './db/repo';
import { createApp } from './http/app';
import { createServices, type Services } from './services';
import { Alerts } from './services/alerts';
import { sleep, systemClock } from './util';
import { Worker } from './worker/worker';

export interface Built { app: Hono<any>; services: Services; worker: Worker; ctx: Ctx; close(): Promise<void> }

/** Wire the configured adapters (or the ones a test passes in) into the context, services, HTTP app and worker. */
export async function build(config: Config, over: Partial<Ctx> & { repo?: Repo; trustProxy?: number } = {}): Promise<Built> {
  const repo = over.repo ?? (config.DATABASE_URL ? await pgRepo(config.DATABASE_URL) : memoryRepo());
  const log = over.log ?? ((l: string) => console.log(`${new Date().toISOString()} ${l}`));
  const loadHosts = async (): Promise<ComputeHost[]> => {
    const rows = await repo.computeHosts.find({});
    const byId = new Map<string, ComputeHost>();
    for (const r of rows) {
      if (r.state === 'removed') continue;
      const tok = openSecret(config.serverSecret, r.token);
      if (!tok) continue;
      byId.set(r.id, { name: r.id, url: r.url, token: tok, state: r.state });
    }
    // Bootstrap any host from COMPUTE_HOSTS env var that is not yet in Postgres
    for (const h of config.computeHosts) {
      if (byId.has(h.name) || rows.some((r) => r.id === h.name)) continue;
      const now = (over.clock ?? systemClock)();
      await repo.computeHosts.insert({
        id: h.name, url: h.url, token: sealSecret(config.serverSecret, h.token), state: 'active',
        region: 'riyadh-1', provider: 'vps', computerDomain: h.name === 'host1' ? 'c.labib.bot' : `${h.name}.c.labib.bot`,
        createdAt: now, createdBy: 'env',
      }).catch(() => undefined);
      byId.set(h.name, { name: h.name, url: h.url, token: h.token, state: 'active' });
    }
    return [...byId.values()];
  };
  // Seed env hosts immediately on boot when using the host compute provider
  if (config.COMPUTE_PROVIDER === 'host') await loadHosts().catch(() => undefined);

  const mail = config.email && { ...config.email, site: config.webUrl, support: config.SUPPORT_EMAIL };
  const second = config.emailSecond && new CranlMailer({ ...config.emailSecond, site: config.webUrl, support: config.SUPPORT_EMAIL });
  const first = !mail ? null : mail.service === 'sndr' ? new SndrMailer(mail) : new CranlMailer(mail);
  // (through `ctx.log`, once there is one: that is how the operators are told)
  const mailer = mail && first && second ? new BackedMailer(mail, first, second, (l) => ctx.log(l)) : first;
  const signInCodes = config.OTP_SENDER === 'dev' ? new DevMessenger(log) : new UnconfiguredMessenger();
  const ctx: Ctx = {
    config, repo, log, clock: systemClock, sleep,
    payments: config.PAYMENT_PROVIDER === 'edfapay'
      ? new EdfaPayProvider({ apiKey: config.EDFAPAY_API_KEY!, webhookSecret: config.EDFAPAY_WEBHOOK_SECRET!, baseUrl: config.EDFAPAY_BASE_URL })
      // its webhooks are signed with a key derived from the server secret: nobody else can post a "paid" one
      : new FakePaymentProvider(createHmac('sha256', config.serverSecret).update('fake-payment-webhook').digest('hex'), config.testCheckout ? { checkoutBase: config.publicUrl } : {}),
    compute: config.COMPUTE_PROVIDER === 'cranl'
      ? new CranlProvider({ apiKey: config.CRANL_API_KEY!, baseUrl: config.CRANL_BASE_URL, ...(config.CRANL_PROJECT_ID ? { projectId: config.CRANL_PROJECT_ID } : {}) })
      : config.COMPUTE_PROVIDER === 'host' ? new HostProvider(loadHosts, { ...(over.hostFetch ? { fetch: over.hostFetch } : {}) })
      : new FakeComputerProvider(),
    speech: config.SPEECH_PROVIDER === 'gemini'
      ? new GeminiSpeechProvider({ apiKey: config.GEMINI_API_KEY!, model: config.GEMINI_LIVE_MODEL, voice: config.GEMINI_VOICE, baseUrl: config.GEMINI_BASE_URL })
      : config.SPEECH_PROVIDER === 'fake' ? new FakeSpeechProvider() : null,
    live: config.SPEECH_PROVIDER === 'gemini'
      ? new GeminiLiveProvider({ apiKey: config.GEMINI_API_KEY!, model: config.GEMINI_LIVE_MODEL, voice: config.GEMINI_VOICE, baseUrl: config.GEMINI_BASE_URL })
      : config.SPEECH_PROVIDER === 'fake' ? new FakeLiveProvider() : null,
    photo: config.PHOTO_PROVIDER === 'openrouter' ? new OpenRouterPhotos({ apiKey: config.OPENROUTER_API_KEY!, model: config.PHOTO_MODEL }) : config.PHOTO_PROVIDER === 'fake' ? new FakePhotos() : null,
    control: config.COMPUTE_PROVIDER === 'fake' ? new FakeControl() : new HttpControl(),
    // with the email service set, invites and the codes that confirm an email are real even while sign-in codes are only logged
    messenger: mailer ? new EmailMessenger(mailer, config.OTP_SENDER === 'email' ? undefined : signInCodes) : signInCodes,
    resetMailer: mailer ?? new NoResetMailer(),
    keptMailer: mailer ?? new NoKeptMailer(),
    google: config.google ? new GoogleOidc(config.google) : null,
    connectTicketSecret: config.CONNECT_TICKET_SECRET_HEX
      ? Uint8Array.from(Buffer.from(config.CONNECT_TICKET_SECRET_HEX, 'hex'))
      // development: a stable key derived from the server secret, so tickets survive a restart
      : config.production ? null : Uint8Array.from(createHash('sha256').update(`ticket:${config.serverSecret}`).digest()),
    store: config.offsite ? new S3Store(config.offsite, over.clock ?? systemClock) : null,
    alerts: null as unknown as Alerts, // it needs the rest: set right below
    ...over,
  };
  ctx.alerts ??= new Alerts(ctx);
  const write = ctx.log;
  ctx.log = (l) => { write(l); ctx.alerts.fromLog(l); };
  const services = createServices(ctx);
  const app = createApp(services, { trustProxy: over.trustProxy ?? config.trustProxy });
  const worker = new Worker(services);
  const prevOnEnqueue = ctx.onEnqueue;
  ctx.onEnqueue = (kind) => { prevOnEnqueue?.(kind); worker.nudge(kind); };
  return { app, services, worker, ctx, close: async () => { worker.stop(); await ctx.alerts.settled(); await repo.close(); } };
}

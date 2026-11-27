import { SITE, APP } from '@labib/brand';
import { z } from 'zod';
import { parseComputeHosts, type ComputeHost } from './adapters/compute/host';

/**
 * Everything the server reads from its environment (labib/server/README.md lists them with what they do). Secrets only
 * ever come from here, never from a file in the repository.
 */
const bool = (d: boolean) => z.enum(['1', '0', 'true', 'false', '']).optional().transform((v) => (v === undefined || v === '' ? d : v === '1' || v === 'true'));
const int = (d: number) => z.string().optional().transform((v) => (v === undefined || v === '' ? d : Number(v))).pipe(z.number().int().nonnegative());

const EnvSchema = z.object({
  PORT: int(8080),
  HOST: z.string().default('0.0.0.0'),
  /** this server's own public origin (links in checkout returns, portal links) */
  PUBLIC_URL: z.string().url().default(SITE.api),
  /** the website (invite links, legal pages) */
  WEB_URL: z.string().url().default(SITE.web),
  /** the app's URL scheme for the links the server sends the browser back to (checkout-done, invite) */
  APP_SCHEME: z.string().regex(/^[a-z][a-z0-9+.-]*$/).default(APP.scheme),
  /** where a sign-in may return to (prefix match), comma separated */
  ALLOWED_REDIRECTS: z.string().default('appubot://cloud/signed-in,labib://cloud/signed-in,exp://'),

  DATABASE_URL: z.string().optional(),
  /** run without Postgres (an in-memory repository): development and tests only, refused in production */
  MEMORY_DB: bool(false),
  NODE_ENV: z.string().default('development'),
  /** read the client address from X-Forwarded-For (behind CranL's proxy). Unset: on in production only */
  TRUST_PROXY: z.enum(['1', '0', 'true', 'false']).optional(),

  /** HMAC key for one-time codes, portal links and the tokens a cloud computer authenticates with (>= 32 chars) */
  SERVER_SECRET: z.string().min(32).optional(),
  /** 32-byte Ed25519 secret (hex) the relay passes are signed with; the relay is given its public key */
  CONNECT_TICKET_SECRET_HEX: z.string().regex(/^[0-9a-fA-F]{64}$/).optional(),
  /** the secret the relay shows when it asks `POST /v1/relay/wake` to wake a sleeping computer (>= 32 chars; unset: that route is closed) */
  RELAY_TOKEN: z.string().min(32).optional(),

  PAYMENT_PROVIDER: z.enum(['edfapay', 'fake']).default('fake'),
  EDFAPAY_API_KEY: z.string().optional(),
  EDFAPAY_BASE_URL: z.string().url().default('https://app-api.edfapay.com'),
  EDFAPAY_WEBHOOK_SECRET: z.string().optional(),

  COMPUTE_PROVIDER: z.enum(['cranl', 'host', 'fake']).default('fake'),
  /** COMPUTE_PROVIDER=host: the hosts running labib-hostd, a JSON array of {"name","url","token"} (the tokens are secrets) */
  COMPUTE_HOSTS: z.string().optional(),
  CRANL_API_KEY: z.string().optional(),
  CRANL_BASE_URL: z.string().url().default('https://app.cranl.com/api/v1'),
  CRANL_PROJECT_ID: z.string().optional(),
  /** the public Docker image of the Labib computer (docs/PLAN.md, phase 6.1) */
  CRANL_IMAGE: z.string().default('ghcr.io/azizahmed/labib-computer:latest'),
  /** the port the computer's gateway listens on inside the sandbox (its `/secure` channel and `/control`) */
  COMPUTER_PORT: int(7443),
  /** the revision of the computer image being rolled out: a computer below it is offered "Update" (Fix your computer) */
  COMPUTER_IMAGE_REVISION: int(1),
  CRANL_WEBHOOK_SECRET: z.string().optional(),

  OTP_SENDER: z.enum(['dev', 'none']).default('dev'),
  /**
   * the test checkout page (`/test-checkout/<order>`, a "pay (test)" button): only with PAYMENT_PROVIDER=fake, outside
   * production, and only for these accounts (emails, comma separated). Empty: off.
   */
  TEST_CHECKOUT_EMAILS: z.string().default(''),
  SIGNUPS_OPEN: bool(true),
  /** a first plan's free trial in days (0: none); `TRIAL_PRICE_HALALAS` is charged to put the card on file */
  TRIAL_DAYS: int(0),
  TRIAL_PRICE_HALALAS: int(100),
  /** a running computer with no heartbeat saying busy and no client for this long is paused */
  IDLE_MINUTES: int(15),
  /** the days a plan's stopped computer is kept before it is deleted (docs/PLAN.md, 5.5: one day) */
  KEEP_DAYS_AFTER_END: int(1),
  /** days a failed renewal may be retried before the computer goes on hold */
  GRACE_DAYS: int(3),
  RUN_WORKER: bool(true),
  /** API rate limit: requests per minute per client address, and per signed-in account */
  RATE_LIMIT_IP_PER_MIN: int(300),
  RATE_LIMIT_ACCOUNT_PER_MIN: int(240),
});

export type Config = ReturnType<typeof loadConfig>;

export function loadConfig(env: Record<string, string | undefined> = process.env) {
  const e = EnvSchema.parse(env);
  const production = e.NODE_ENV === 'production';
  const problems: string[] = [];
  if (production) {
    if (!e.SERVER_SECRET) problems.push('SERVER_SECRET is required');
    if (!e.DATABASE_URL) problems.push('DATABASE_URL is required');
    if (e.MEMORY_DB) problems.push('MEMORY_DB is for development only');
    if (!e.CONNECT_TICKET_SECRET_HEX) problems.push('CONNECT_TICKET_SECRET_HEX is required');
    if (e.PAYMENT_PROVIDER === 'fake') problems.push('PAYMENT_PROVIDER=fake is for development only');
    if (e.COMPUTE_PROVIDER === 'fake') problems.push('COMPUTE_PROVIDER=fake is for development only');
    if (e.OTP_SENDER === 'dev') problems.push('OTP_SENDER=dev only logs codes; configure a real sender');
  }
  if (e.PAYMENT_PROVIDER === 'edfapay' && (!e.EDFAPAY_API_KEY || !e.EDFAPAY_WEBHOOK_SECRET)) problems.push('EDFAPAY_API_KEY and EDFAPAY_WEBHOOK_SECRET are required for PAYMENT_PROVIDER=edfapay');
  if (e.COMPUTE_PROVIDER === 'cranl' && !e.CRANL_API_KEY) problems.push('CRANL_API_KEY is required for COMPUTE_PROVIDER=cranl');
  let computeHosts: ComputeHost[] = [];
  try { computeHosts = parseComputeHosts(e.COMPUTE_HOSTS); } catch (err) { problems.push((err as Error).message); }
  if (e.COMPUTE_PROVIDER === 'host' && !computeHosts.length) problems.push('COMPUTE_HOSTS is required for COMPUTE_PROVIDER=host');
  if (!e.DATABASE_URL && !e.MEMORY_DB) problems.push('set DATABASE_URL (or MEMORY_DB=1 for development)');
  if (problems.length) throw new Error(`Bad configuration:\n - ${problems.join('\n - ')}`);
  return {
    ...e,
    production,
    computeHosts,
    testCheckoutEmails: e.TEST_CHECKOUT_EMAILS.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean),
    /** the test checkout page is served (never in production, never with a real gateway) */
    testCheckout: !production && e.PAYMENT_PROVIDER === 'fake' && e.TEST_CHECKOUT_EMAILS.split(',').some((x) => x.trim()),
    trustProxy: e.TRUST_PROXY === undefined ? production : e.TRUST_PROXY === '1' || e.TRUST_PROXY === 'true',
    /** cookies are Secure whenever the server is reached over HTTPS (a test deploy runs in development mode) */
    secureCookies: production || e.PUBLIC_URL.startsWith('https://'),
    publicUrl: e.PUBLIC_URL.replace(/\/+$/, ''),
    webUrl: e.WEB_URL.replace(/\/+$/, ''),
    allowedRedirects: e.ALLOWED_REDIRECTS.split(',').map((s) => s.trim()).filter(Boolean),
    // a development default: never used in production (refused above)
    serverSecret: e.SERVER_SECRET ?? 'dev-only-secret-dev-only-secret-dev-only',
  };
}

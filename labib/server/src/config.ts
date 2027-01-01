import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { SITE, SITE_ROOT, APP, EXTENSION } from '@labib/brand';
import { z } from 'zod';
import { parseStore } from './adapters/store/s3';
import { parseComputeHosts, type ComputeHost } from './adapters/compute/host';
import { SNDR_BASE_URL } from './adapters/messaging/sndr';
import { OFFER_PLAN, PLANS } from './plans';
import { parseSyncAccounts, type SyncAccounts } from './services/oneLabib';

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
  /** the built web version of the app, served at /app (apps/desktop, `vite build --config vite.web.config.ts`). Unset: apps/desktop/out/web */
  WEB_APP_DIR: z.string().optional(),
  /** the website (invite links, legal pages) */
  WEB_URL: z.string().url().default(SITE.web),
  /** the app's URL scheme for the links the server sends the browser back to (checkout-done, invite) */
  APP_SCHEME: z.string().regex(/^[a-z][a-z0-9+.-]*$/).default(APP.scheme),
  /** where invite and join links point (`<JOIN_URL>/j/<code>`, `<JOIN_URL>/invite`): this server serves both. Unset: PUBLIC_URL */
  JOIN_URL: z.string().url().optional(),
  /**
   * where a sign-in may return to, comma separated: the app's own deep link. Outside production an Expo dev client may
   * add one `exp://<host>:<port>/--/cloud/signed-in` with its exact host; production refuses any `exp://` entry.
   */
  ALLOWED_REDIRECTS: z.string().default('labib://cloud/signed-in'),
  /** the ids of Labib in Chrome whose sign-in returns to it (`https://<id>.chromiumapp.org/signed-in`), comma separated; empty: none */
  EXTENSION_IDS: z.string().default(EXTENSION.id),

  DATABASE_URL: z.string().optional(),
  /** run without Postgres (an in-memory repository): development and tests only, refused in production */
  MEMORY_DB: bool(false),
  NODE_ENV: z.string().default('development'),
  /**
   * how many proxies in front of this server append to X-Forwarded-For (CranL's: 1). The client address is read that
   * many entries from the right, as the relay does; everything left of it is the client's to forge. `true` is 1,
   * `false` 0. Unset: 1 in production, 0 (the socket's address) elsewhere.
   */
  TRUST_PROXY: z.string().regex(/^(\d{1,2}|true|false)$/).optional(),

  /** HMAC key for one-time codes, portal links and the tokens a cloud computer authenticates with (>= 32 chars) */
  SERVER_SECRET: z.string().min(32).optional(),
  /** 32-byte Ed25519 secret (hex) the relay passes are signed with; the relay is given its public key */
  CONNECT_TICKET_SECRET_HEX: z.string().regex(/^[0-9a-fA-F]{64}$/).optional(),
  /**
   * 32-byte Ed25519 secret (hex) the passes for Jadawel are signed with (services/jadawel.ts); Jadawel is given its public
   * key. Unset: connecting Jadawel asks the person there, as before. A key of its own, not the relay's.
   */
  JADAWEL_LINK_SECRET_HEX: z.string().regex(/^[0-9a-fA-F]{64}$/).optional(),
  JADAWEL_URL: z.string().url().default('https://app.jadawl.site'),
  /** the secret the relay shows when it asks `POST /v1/relay/wake` to wake a sleeping computer (>= 32 chars; unset: that route is closed) */
  RELAY_TOKEN: z.string().min(32).optional(),

  PAYMENT_PROVIDER: z.enum(['edfapay', 'fake']).default('fake'),
  EDFAPAY_API_KEY: z.string().optional(),
  EDFAPAY_BASE_URL: z.string().url().default('https://app-api.edfapay.com'),
  EDFAPAY_WEBHOOK_SECRET: z.string().optional(),

  /**
   * Spoken replies: who reads a reply aloud. `gemini`: Google's Gemini Live API with GEMINI_API_KEY (the key stays
   * here; the apps never hold one). `fake`: a tone as long as the words would take (development and tests). `none`:
   * no speech, replies stay text.
   */
  SPEECH_PROVIDER: z.enum(['gemini', 'fake', 'none']).default('none'),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_LIVE_MODEL: z.string().default('gemini-4-live'),
  /** one of Google's prebuilt voices (Sulafat: Warm) */
  GEMINI_VOICE: z.string().default('Sulafat'),
  GEMINI_BASE_URL: z.string().url().default('https://generativelanguage.googleapis.com'),
  /** the spoken replies every account gets once, in seconds (15 minutes) */
  VOICE_FREE_SECONDS: int(900),
  /** what one more hour of spoken replies costs, in halalas, VAT included (SAR 10) */
  VOICE_HOUR_HALALAS: int(1_000),

  /**
   * Included photos: who makes them. `openrouter`: PHOTO_MODEL through OpenRouter with OPENROUTER_API_KEY (the key stays
   * here; the apps never hold it). `fake`: a small grey picture (development and tests). `none`: no included photos.
   */
  PHOTO_PROVIDER: z.enum(['openrouter', 'fake', 'none']).default('none'),
  OPENROUTER_API_KEY: z.string().optional(),
  /** USD 0.01 a photo (2026-12-27). A dearer model costs more than a pack brings in: Nano Banana 2 is about USD 0.067 */
  PHOTO_MODEL: z.string().default('meta/muse-image-2'),
  /** the photos every account gets once */
  PHOTO_FREE_COUNT: int(10),
  /** a pack bought on top: its photos, and its price in halalas, VAT included (100 for SAR 10) */
  PHOTO_PACK_COUNT: int(100),
  PHOTO_PACK_HALALAS: int(1_000),

  COMPUTE_PROVIDER: z.enum(['cranl', 'host', 'fake']).default('fake'),
  /** COMPUTE_PROVIDER=host: the hosts running labib-hostd, a JSON array of {"name","url","token"} (the tokens are secrets) */
  COMPUTE_HOSTS: z.string().optional(),
  /**
   * a store that speaks S3, for encrypted copies of the computers off their servers (services/offsite.ts): the endpoint, the
   * bucket and the two keys together, or none (the default: no such copies). COMPUTE_PROVIDER=host only
   */
  OFFSITE_S3_ENDPOINT: z.string().optional(), OFFSITE_S3_REGION: z.string().optional(), OFFSITE_S3_BUCKET: z.string().optional(),
  OFFSITE_S3_ACCESS_KEY: z.string().optional(), OFFSITE_S3_SECRET_KEY: z.string().optional(), OFFSITE_S3_PATH_STYLE: z.string().optional(),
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

  /**
   * the one-time sign-in code. `dev` logs the code (development only); `email` sends it to email addresses with the email
   * service below (SNDR_API_KEY or EMAIL_API_KEY); `none`: the code's routes aren't there, and without Google nobody can
   * sign in. Unset: `dev` outside production, `email` in it
   */
  OTP_SENDER: z.enum(['dev', 'email', 'none']).optional(),
  /**
   * Email: a key that may only send, and the address it is from, on a domain verified with the service. SNDR_API_KEY is
   * SNDR's (scope `send`); EMAIL_API_KEY is CranL's (scope `email:send`), used when there is no SNDR key; with both, an email SNDR can't send goes through CranL. Team invites,
   * password resets, the code that confirms an email, the reminders before a kept computer is deleted and
   * (OTP_SENDER=email) sign-in codes go through it. Neither set: none is sent; production needs one.
   */
  SNDR_API_KEY: z.string().optional(),
  EMAIL_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default(`Labib <support@${SITE_ROOT}>`),
  /** Sign in with Google (OpenID Connect): both, or neither (then the button isn't shown). The redirect URI to register is {PUBLIC_URL}/auth/google/callback */
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  /** where people write when they can't reset a password themselves (no email service: no reset email) */
  SUPPORT_EMAIL: z.string().email().default(`support@${SITE_ROOT}`),
  /**
   * the test checkout page (`/test-checkout/<order>`, a "pay (test)" button): only with PAYMENT_PROVIDER=fake, outside
   * production, and only for these accounts (emails, comma separated). Empty: off.
   */
  TEST_CHECKOUT_EMAILS: z.string().default(''),
  SIGNUPS_OPEN: bool(true),
  /**
   * Company plans (Work): `soon` shows them as "coming soon" everywhere and refuses their first checkout; `open` sells
   * them. Closed until a real company has been through it whole (the hands-on review of 2027-01-01, decision 2). Teams
   * there already are untouched: they pay, change seats and come back as ever.
   */
  COMPANY_PLANS: z.enum(['open', 'soon']).default('soon'),
  /** a first plan's free trial in days (0: none), on the plans that have one (plans.ts `TRIAL_PLANS`: Starter); `TRIAL_PRICE_HALALAS` is charged to put the card on file */
  TRIAL_DAYS: int(0),
  TRIAL_PRICE_HALALAS: int(100),
  /**
   * The pre-launch offer on Starter, monthly (the owner's decisions, 2026-12-10). On: Starter's catalog entry carries the
   * offer, and a Starter monthly checkout is charged STARTER_OFFER_HALALAS in place of the plan's price (plans.ts keeps
   * the real one, SAR 89). Off (the default): everything reads and charges the plan's price again; people who joined
   * during the offer keep what they were promised.
   */
  STARTER_OFFER: bool(false),
  /** the offer's monthly price in halalas, VAT included (SAR 44) */
  STARTER_OFFER_HALALAS: int(4_400),
  /** how many billing months someone who joins during the offer is charged its price before the plan's own (1); 0: for as long as they stay on Starter monthly */
  STARTER_OFFER_MONTHS: int(1),
  /** the offer's last day, `YYYY-MM-DD` (to the end of that day in Riyadh), or a full ISO time; unset: until STARTER_OFFER is switched off */
  STARTER_OFFER_UNTIL: z.string().trim().optional(),
  /** a running computer with no heartbeat saying busy and no client for this long is paused */
  IDLE_MINUTES: int(15),
  /** the days a plan's stopped computer is kept before it is deleted, a person's and a team's (docs/HOME-PLAN.md) */
  KEEP_DAYS_AFTER_END: int(60),
  /** days a failed renewal may be retried before the computer goes on hold */
  GRACE_DAYS: int(3),
  RUN_WORKER: bool(true),
  /** API rate limit: requests per minute per client address, and per signed-in account */
  RATE_LIMIT_IP_PER_MIN: int(300),
  RATE_LIMIT_ACCOUNT_PER_MIN: int(240),
  /**
   * Labib's own operator accounts (emails, comma separated): their computers get the `credit_low` notice when the
   * compute provider's prepaid credit runs low (docs/PLAN.md, 5.5). Customers never see it. Empty: the log line only.
   */
  ALERT_ACCOUNTS: z.string().default(''),
  /**
   * who gets an email when something breaks (services/alerts.ts): addresses, comma separated, 5 at most;
   * they need no Labib account. Empty: the addresses of ALERT_ACCOUNTS. Neither, or no email key: alerts are lines in the log only.
   */
  ALERT_EMAILS: z.string().default(''),
  /** the relay's health address, looked at every minute. Unset: the brand's relay in production, none elsewhere; `none`: not looked at */
  RELAY_HEALTH_URL: z.string().optional(),
  /** who has one synced Labib (services/oneLabib.ts): `all`, or `since:2027-01-31` (accounts made from that day) and emails, comma separated; empty: nobody begins */
  SYNC_ACCOUNTS: z.string().default(''),
  /**
   * who may sign in to the operators' panel (`<WEB_URL>/admin/`): emails, comma separated, each optionally `=owner`
   * (everything; the default) `=viewer` (reads only), `=support`, `=finance` or `=tech` (their own part). Empty: there is no panel (every `/v1/admin` and `/panel` address
   * answers 404). Being listed is not enough: its password comes first, then a code from the authenticator enrolled with
   * `panel-enrol`; without an authenticator there is no way in.
   */
  /** additional web origins allowed to call /v1/* from the browser (comma separated) */
  CORS_ORIGINS: z.string().default(''),
  PANEL_OPERATORS: z.string().default(''),
});

/** `support`, `finance` and `tech` are for staff: each sees and changes its own part (ops/kinds.ts, panel/service.ts) */
export const PANEL_ROLES = ['owner', 'viewer', 'support', 'finance', 'tech'] as const;
export type PanelRole = (typeof PANEL_ROLES)[number];
export const ALERT_EMAILS_MAX = 5;
export interface PanelOperator { email: string; role: PanelRole }
/** parse PANEL_OPERATORS: `a@x.com,b@x.com=viewer` */
export function parsePanelOperators(raw: string): PanelOperator[] {
  const out: PanelOperator[] = [];
  for (const part of raw.split(',').map((x) => x.trim()).filter(Boolean)) {
    const [email = '', role = 'owner', ...rest] = part.toLowerCase().split('=').map((x) => x.trim());
    if (rest.length || !/^[^\s@=,]+@[^\s@=,]+\.[^\s@=,]+$/.test(email)) throw new Error(`PANEL_OPERATORS: "${part.slice(0, 60)}" is not an email (or email=role)`);
    if (!(PANEL_ROLES as readonly string[]).includes(role)) throw new Error(`PANEL_OPERATORS: ${email} has the role "${role.slice(0, 20)}" (${PANEL_ROLES.join(', ')})`);
    if (out.some((o) => o.email === email)) throw new Error(`PANEL_OPERATORS: ${email} is listed twice`);
    out.push({ email, role: role as PanelRole });
  }
  return out;
}

/** when an offer's last day ends: `YYYY-MM-DD` runs to the end of that day in Riyadh (UTC+3); anything else is read as a time. NaN: unreadable */
export function offerEnd(raw: string): number {
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? Date.parse(`${raw}T23:59:59.999+03:00`) : Date.parse(raw);
}

/** a redirect entry is an exp:// one (an Expo dev client) */
const isExpo = (r: string): boolean => /^exp:\/\//i.test(r);

let warnedSecret = false;
/** the per-process secret a development server signs with when SERVER_SECRET is unset (never a fixed string) */
const devSecret = randomBytes(32).toString('base64url');

export type Config = ReturnType<typeof loadConfig>;

export function loadConfig(env: Record<string, string | undefined> = process.env) {
  const e = EnvSchema.parse(env);
  const production = e.NODE_ENV === 'production';
  const canEmail = !!(e.SNDR_API_KEY || e.EMAIL_API_KEY);
  const problems: string[] = [];
  if (production) {
    if (!e.SERVER_SECRET) problems.push('SERVER_SECRET is required');
    if (!e.DATABASE_URL) problems.push('DATABASE_URL is required');
    if (e.MEMORY_DB) problems.push('MEMORY_DB is for development only');
    if (!e.CONNECT_TICKET_SECRET_HEX) problems.push('CONNECT_TICKET_SECRET_HEX is required');
    if (e.PAYMENT_PROVIDER === 'fake') problems.push('PAYMENT_PROVIDER=fake is for development only');
    if (e.COMPUTE_PROVIDER === 'fake') problems.push('COMPUTE_PROVIDER=fake is for development only');
    if (e.OTP_SENDER === 'dev') problems.push('OTP_SENDER=dev logs sign-in codes: for development only');
    if (!canEmail) problems.push('SNDR_API_KEY or EMAIL_API_KEY is required: sign-in codes and team invites go by email');
    if (e.SPEECH_PROVIDER === 'fake') problems.push('SPEECH_PROVIDER=fake is for development only');
    if (e.PHOTO_PROVIDER === 'fake') problems.push('PHOTO_PROVIDER=fake is for development only');
  }
  if (e.SPEECH_PROVIDER === 'gemini' && !e.GEMINI_API_KEY) problems.push('GEMINI_API_KEY is required for SPEECH_PROVIDER=gemini');
  if (e.PHOTO_PROVIDER === 'openrouter' && !e.OPENROUTER_API_KEY) problems.push('OPENROUTER_API_KEY is required for PHOTO_PROVIDER=openrouter');
  if (!!e.GOOGLE_CLIENT_ID !== !!e.GOOGLE_CLIENT_SECRET) problems.push('GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET go together');
  // customers have no password: without codes (and without Google) nobody could sign in, so production sends them unless told not to
  const otpSender = e.OTP_SENDER ?? (production ? 'email' : 'dev');
  if (e.OTP_SENDER === 'email' && !canEmail) problems.push('SNDR_API_KEY or EMAIL_API_KEY is required for OTP_SENDER=email');
  const allowedRedirects = e.ALLOWED_REDIRECTS.split(',').map((s) => s.trim()).filter(Boolean);
  for (const r of allowedRedirects) {
    if (/^appubot:/i.test(r)) problems.push(`ALLOWED_REDIRECTS: ${r} is AppuBot's app, not Labib's`);
    else if (isExpo(r)) {
      if (production) problems.push(`ALLOWED_REDIRECTS: ${r}: exp:// (an Expo dev client) is for development only`);
      else if (!expoHost(r)) problems.push(`ALLOWED_REDIRECTS: ${r}: an exp:// entry needs its exact host and port (exp://192.168.1.5:8081/--/cloud/signed-in)`);
    }
  }
  for (const id of e.EXTENSION_IDS.split(',').map((s) => s.trim()).filter(Boolean)) {
    if (/^[a-p]{32}$/.test(id)) allowedRedirects.push(`https://${id}.chromiumapp.org/signed-in`);
    else problems.push(`EXTENSION_IDS: "${id.slice(0, 40)}" is not an extension's id (32 letters, a to p)`);
  }
  if (e.PAYMENT_PROVIDER === 'edfapay' && (!e.EDFAPAY_API_KEY || !e.EDFAPAY_WEBHOOK_SECRET)) problems.push('EDFAPAY_API_KEY and EDFAPAY_WEBHOOK_SECRET are required for PAYMENT_PROVIDER=edfapay');
  if (e.COMPUTE_PROVIDER === 'cranl' && !e.CRANL_API_KEY) problems.push('CRANL_API_KEY is required for COMPUTE_PROVIDER=cranl');
  let computeHosts: ComputeHost[] = [];
  try { computeHosts = parseComputeHosts(e.COMPUTE_HOSTS); } catch (err) { problems.push((err as Error).message); }
  const offsite = parseStore(e, problems);
  let panelOperators: PanelOperator[] = [];
  try { panelOperators = parsePanelOperators(e.PANEL_OPERATORS); } catch (err) { problems.push((err as Error).message); }
  let syncAccounts: SyncAccounts = { all: false, since: null, emails: [] };
  try { syncAccounts = parseSyncAccounts(e.SYNC_ACCOUNTS); } catch (err) { problems.push((err as Error).message); }
  if (e.COMPUTE_PROVIDER === 'host' && !computeHosts.length) problems.push('COMPUTE_HOSTS is required for COMPUTE_PROVIDER=host');
  const list = (raw: string) => raw.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  // each address is an email of its own, of an allowance shared with sign-in codes: a few at most
  const alertEmails = [...new Set(list(e.ALERT_EMAILS).length ? list(e.ALERT_EMAILS) : list(e.ALERT_ACCOUNTS))].slice(0, ALERT_EMAILS_MAX);
  if (new Set(list(e.ALERT_EMAILS)).size > ALERT_EMAILS_MAX) problems.push(`ALERT_EMAILS: ${ALERT_EMAILS_MAX} addresses at most`);
  for (const a of list(e.ALERT_EMAILS)) if (!/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(a)) problems.push(`ALERT_EMAILS: "${a.slice(0, 60)}" is not an email`);
  const relayHealth = e.RELAY_HEALTH_URL?.trim() || (production ? `${SITE.relay.replace(/^ws/, 'http').replace(/\/+$/, '')}/health` : 'none');
  if (relayHealth !== 'none' && !/^https?:\/\/[^\s/]+/.test(relayHealth)) problems.push('RELAY_HEALTH_URL is an http(s) address, or none');
  const offerEndsAt = e.STARTER_OFFER_UNTIL ? offerEnd(e.STARTER_OFFER_UNTIL) : null;
  if (offerEndsAt !== null && Number.isNaN(offerEndsAt)) problems.push('STARTER_OFFER_UNTIL is a date like 2027-01-31 (or a full ISO time)');
  if (e.STARTER_OFFER && (e.STARTER_OFFER_HALALAS <= 0 || e.STARTER_OFFER_HALALAS >= PLANS[OFFER_PLAN].monthly)) problems.push(`STARTER_OFFER_HALALAS is more than 0 and less than Starter's price (${PLANS[OFFER_PLAN].monthly})`);
  if (!e.DATABASE_URL && !e.MEMORY_DB) problems.push('set DATABASE_URL (or MEMORY_DB=1 for development)');
  if (problems.length) throw new Error(`Bad configuration:\n - ${problems.join('\n - ')}`);
  return {
    ...e,
    production,
    computeHosts,
    /** the store for copies off the servers; null: none */
    offsite,
    /** the pre-launch offer on Starter monthly as set (null: off); whether it is still open at a given moment is plans.ts `offerAt` */
    starterOffer: e.STARTER_OFFER && !Number.isNaN(offerEndsAt) ? { priceHalalas: e.STARTER_OFFER_HALALAS, months: e.STARTER_OFFER_MONTHS, endsAt: offerEndsAt } : null,
    /** the operator panel's allow-list (empty: no panel) */
    panelOperators,
    OTP_SENDER: otpSender,
    /** the one-time code's sign-in routes are served */
    otpSignIn: otpSender === 'email' || (!production && otpSender === 'dev'),
    /** codes go by email alone: a phone number is told so, whoever's it is */
    otpEmailOnly: otpSender === 'email',
    /**
     * a code can be sent to confirm an account's email: by the email service, or in the log of a server on the developer's
     * own computer (a hosted test server's log is out of its people's reach: nothing is offered there without email)
     */
    verifyByCode: canEmail || (!production && otpSender === 'dev' && /^http:\/\/|^https:\/\/[^/:]+\.test(?:[/:]|$)/.test(e.PUBLIC_URL)),
    email: e.SNDR_API_KEY ? { service: 'sndr' as const, apiKey: e.SNDR_API_KEY, from: e.EMAIL_FROM, baseUrl: SNDR_BASE_URL }
      : e.EMAIL_API_KEY ? { service: 'cranl' as const, apiKey: e.EMAIL_API_KEY, from: e.EMAIL_FROM, baseUrl: e.CRANL_BASE_URL } : null,
    /** the other service, when both keys are set: an email the first can't send goes through it */
    emailSecond: e.SNDR_API_KEY && e.EMAIL_API_KEY ? { service: 'cranl' as const, apiKey: e.EMAIL_API_KEY, from: e.EMAIL_FROM, baseUrl: e.CRANL_BASE_URL } : null,
    google: e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET ? { clientId: e.GOOGLE_CLIENT_ID, clientSecret: e.GOOGLE_CLIENT_SECRET } : null,
    testCheckoutEmails: e.TEST_CHECKOUT_EMAILS.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean),
    /** the test checkout page is served (never in production, never with a real gateway) */
    testCheckout: !production && e.PAYMENT_PROVIDER === 'fake' && e.TEST_CHECKOUT_EMAILS.split(',').some((x) => x.trim()),
    /** proxies trusted to append to X-Forwarded-For (0: the socket's address) */
    trustProxy: e.TRUST_PROXY === undefined ? (production ? 1 : 0) : e.TRUST_PROXY === 'true' ? 1 : e.TRUST_PROXY === 'false' ? 0 : Number(e.TRUST_PROXY),
    /** cookies are Secure whenever the server is reached over HTTPS (a test deploy runs in development mode) */
    secureCookies: production || e.PUBLIC_URL.startsWith('https://'),
    publicUrl: e.PUBLIC_URL.replace(/\/+$/, ''),
    webUrl: e.WEB_URL.replace(/\/+$/, ''),
    webAppDir: e.WEB_APP_DIR || fileURLToPath(new URL('../../../apps/desktop/out/web', import.meta.url)),
    /** the origin of invite and join links: JOIN_URL, or this server's own address (it serves `/j/<code>` and `/invite`) */
    joinUrl: (e.JOIN_URL ?? e.PUBLIC_URL).replace(/\/+$/, ''),
    allowedRedirects,
    corsOrigins: e.CORS_ORIGINS.split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean),
    alertAccounts: e.ALERT_ACCOUNTS.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean),
    /** who an alert is emailed to (empty: nobody) */
    alertEmails: [...new Set(alertEmails)],
    /** null: the relay isn't looked at */
    relayHealthUrl: relayHealth === 'none' ? null : relayHealth,
    syncAccounts,
    serverSecret: e.SERVER_SECRET ?? devServerSecret(),
  };
}

/** outside production with SERVER_SECRET unset: a random secret for this process (refused in production above) */
function devServerSecret(): string {
  if (!warnedSecret) {
    warnedSecret = true;
    console.warn('SERVER_SECRET is unset: using a random secret for this process. Sign-in links, portal links and computer tokens stop working on restart.');
  }
  return devSecret;
}

/** the `host:port` of an exp:// redirect, or null when it has none */
export function expoHost(r: string): string | null {
  try { return new URL(r.replace(/^exp:/i, 'http:')).host || null; } catch { return null; }
}

/**
 * May a sign-in return to `redirect`? It must be one of `allowed`: the same deep link (a query may follow), or for an
 * `exp://` entry the same exact host, port and path (a query may follow).
 */
export function redirectMatches(allowed: readonly string[], redirect: string): boolean {
  if (redirect.length > 400 || /[\s\u0000-\u001f\u007f\\]/.test(redirect)) return false;
  return allowed.some((p) => {
    if (isExpo(p)) {
      if (!isExpo(redirect)) return false;
      const host = expoHost(p);
      if (!host || expoHost(redirect) !== host) return false;
      const path = (u: string) => new URL(u.replace(/^exp:/i, 'http:')).pathname;
      try { return path(redirect) === path(p); } catch { return false; }
    }
    if (redirect === p) return true;
    return redirect.startsWith(p) && redirect[p.length] === '?';
  });
}

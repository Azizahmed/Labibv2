import { randomBytes } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import {
  CloudAuthPkceRequestSchema, CloudCheckoutRequestSchema, CloudDeleteRequestSchema, CloudDeviceRemoveRequestSchema, CloudDeviceSchema, CloudHeartbeatSchema, CloudHomeRequestSchema, CloudRunnerRequestSchema, CloudSealedRequestSchema, CloudInviteAcceptRequestSchema, CloudInviteRequestSchema,
  CloudMemberRoleRequestSchema, CloudMemberSuspendRequestSchema, CloudPairRequestSchema, CloudPlanChangeRequestSchema, CloudRepairRequestSchema, CloudSeatDropRequestSchema, CloudSignInQuerySchema, CloudTeamLoginsRequestSchema,
  CloudTeamRenameRequestSchema, ConnectTicketRequestSchema, JadawelPageRequestSchema, JadawelSignInRequestSchema, LANGUAGE_HEADER, ROOM_ID_RE, TIME_ZONE_HEADER,
  CLOUD_PHOTO_PICTURES_MAX_CHARS, CloudPhotoMakeRequestSchema, CloudVoiceSpeakRequestSchema, CloudVoiceWarmRequestSchema, type CloudVoiceStreamLine, CloudJoinAnswerRequestSchema, CloudJoinCodeRequestSchema, CloudJoinRequestSchema, CloudTeamWorkspaceRequestSchema, parseJoinCode, SEALED_MAX,
  type CloudAccount, type CloudOverview,
  APPS_RETURN_PATH,
} from '@appubot/protocol';
import { AnswerRequestSchema, CreateConnectSchema, CreateRequestSchema, PendingQuerySchema, PollRequestSchema, RedeemRequestSchema } from '@labib/bridge';
import { ApiError, E } from '../errors';
import type { AccountRow, SessionRow } from '../db/tables';
import { UniqueViolation } from '../db/table';
import { PLANS, periodAmount } from '../plans';
import { paysTeam } from '../services/leaving';
import { dueAmount, offerOf } from '../services/offer';
import type { Services } from '../services';
import type { Target } from '../services/computers';
import type { VoicePayer } from '../services/voice';
import { accountStatus, accountView, cardMissing, computerOf, confirmEmailOf, computerView, subOf, teamView, teamsOf, type Owner } from '../services/views';
import { DAY, errMessage, hmacHex, newId, openPayload, safeEqual, signPayload } from '../util';
import { FakePaymentProvider } from '../adapters/payment/fake';
import { mountFonts, type Shown } from './look';
import { accountPage, badLinkPage, changeEmailPage, errorPage, inviteGonePage, invitePage, jadawelPage, joinPage, messagePage, pickLang, signInHref, signInPage, testCheckoutPage, tr, type PageText, type SignInFlow } from './pages';
import { randomBytes as rnd } from 'node:crypto';
import { sha256b64url } from '../util';
import { clientAddress } from './clientip';
import { safeNext } from './next';
import { appsReturnLink, mountWebApp, ownForm, webCookie } from './webApp';
import { RateLimiter } from './ratelimit';
import { deleteLinkText, mountDeletionApi, mountDeletionPages } from './deletion';
import { mountOldPanel } from '../panel/routes';
import { mountAdminApi } from '../panel/api';
import { mountPeopleOps, PUBLIC_OPS } from '../ops/api';
import { readiness } from '../services/watch';

interface Auth { account: AccountRow; session: SessionRow; token: string }
// `webToken`: the cookie's session, on /app/v1 only (webApp.ts). `ownHeaders`: the response set its own policy and caching
type Env = { Variables: { auth: Auth; nonce: string; webToken?: string; ownHeaders?: boolean } };
type Ctx0 = Context<Env>;

const LANG_COOKIE = 'labib_lang';
const WEB_SESSION_MS = 30 * 86_400_000;
/**
 * A request's body, at most (bytes). Anyone can send one; it is held in memory whole, and JSON grows many times over as it
 * is read: one of 60 MB ended a server allowed 512 MB. Two kinds of route take more: the sealed shelf's text, and a
 * photo's pictures (with a limit of its own at its route, which first asks who sends it).
 */
const BODY_MAX = 1024 * 1024;
const PHOTO_PATH = '/v1/photos/make';
const PHOTO_BODY_MAX = CLOUD_PHOTO_PICTURES_MAX_CHARS + 64_000;
/** the braces, brackets and commas in a photo's request, at most: its prompt may be 8,000 of them, and the rest has a few dozen */
const PHOTO_PARTS_MAX = 10_000;
/** more than `max` braces, brackets and commas: JSON takes memory by its parts, not its length, so 24 MB of `{},` fills hundreds */
function hasMoreParts(text: string, max: number): boolean {
  let n = 0;
  for (const part of ['{', '[', ',']) for (let at = text.indexOf(part); at >= 0; at = text.indexOf(part, at + 1)) if (++n > max) return true;
  return false;
}
const BODY_MAX_OF: Record<string, number> = { '/v1/sealed': SEALED_MAX + 64_000, '/v1/computer/sealed': SEALED_MAX + 64_000 };
const bearer = (c: Context): string | null => {
  const h = c.req.header('authorization');
  const m = h ? /^Bearer\s+(.+)$/i.exec(h) : null;
  return m ? m[1]!.trim() : null;
};

/** `trustProxy`: how many proxies in front append to X-Forwarded-For (0: the socket's address; config.ts TRUST_PROXY) */
export interface AppOptions { trustProxy?: number }

/** The HTTP surface. `/v1/*` is the contract with the apps (docs/contracts/backend-api.md); the rest are the few web pages. */
export function createApp(s: Services, opts: AppOptions = {}): Hono<Env> {
  // `__Host-` (https only): a cloud computer's page, a neighbour under the same domain, can't plant a session cookie here
  const WEB_COOKIE = webCookie(s.ctx.config.secureCookies);
  const { ctx } = s;
  const app = new Hono<Env>();
  const ipLimit = new RateLimiter(ctx.config.RATE_LIMIT_IP_PER_MIN, 60_000, ctx.clock);
  const accountLimit = new RateLimiter(ctx.config.RATE_LIMIT_ACCOUNT_PER_MIN, 60_000, ctx.clock);
  const signInLimit = new RateLimiter(30, 60_000, ctx.clock);
  // asking to join by code: a few a minute per account, so the codes can't be walked
  const joinLimit = new RateLimiter(10, 60_000, ctx.clock);
  // wrong relay secrets only: the relay's own calls are bounded by its wake cooldown and the address limit above
  const relayDenied = new RateLimiter(30, 60_000, ctx.clock);
  // a password (or a code, from inside an account) tried against one account: ten in ten minutes, wherever the tries come from
  // (the address limit is signInLimit). Customers have no password any more: the admin console and older clients still send one
  const passwordLimit = new RateLimiter(10, 10 * 60_000, ctx.clock);
  const passwordGate = (c: Context, email: unknown) => {
    for (const g of [signInLimit.hit(`pw:${clientIp(c)}`), passwordLimit.hit(`pw:${String(email ?? '').trim().toLowerCase()}`)]) if (!g.ok) throw E.rateLimited(g.retryAfter);
  };
  // whatever sends an email to an address somebody typed: per client address, so one place can't write to many mailboxes
  // (each address has limits of its own: auth.ts, teams.ts)
  const mailLimit = new RateLimiter(30, 15 * 60_000, ctx.clock);
  const mailGate = (c: Context) => { const g = mailLimit.hit(clientIp(c)); if (!g.ok) throw E.rateLimited(g.retryAfter); };
  /** the same count for the code a sign-up sends by itself: over it, the account is made and no email goes */
  const mayMail = (c: Context) => () => mailLimit.hit(clientIp(c)).ok;
  // the one-time code signs in in development (OTP_SENDER=dev), and by email where that is set up (OTP_SENDER=email)
  const otpOnly = () => { if (!ctx.config.otpSignIn) throw E.notFound(); };

  const clientIp = (c: Context): string => {
    const socket = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket?.remoteAddress;
    return clientAddress(c.req.header('x-forwarded-for'), socket ?? 'direct', opts.trustProxy ?? 0);
  };
  const body = async <T extends z.ZodType>(c: Context, schema: T, maxParts?: number): Promise<z.infer<T>> => {
    let raw: unknown = {};
    const text = await c.req.text();
    if (maxParts && hasMoreParts(text, maxParts)) throw E.invalid('That request has too many parts.');
    if (text) { try { raw = JSON.parse(text); } catch { throw E.invalid('The request body isn’t valid JSON.'); } }
    const r = schema.safeParse(raw);
    if (!r.success) throw E.invalid(`${r.error.issues[0]?.path.join('.') || 'body'}: ${r.error.issues[0]?.message ?? 'invalid'}`);
    return r.data;
  };

  /** the language of the page or app that asks for a code, for the email's words. Optional, and never a reason to refuse: older apps don't send it */
  const codeLocale = z.object({ locale: z.enum(['ar', 'en']).optional().catch(undefined) });
  const codeAsked = codeLocale.extend({ identifier: z.string().min(3).max(254) });
  const toldLocale = (c: Context): 'ar' | 'en' | undefined => { const l = c.req.header(LANGUAGE_HEADER); return l === 'ar' || l === 'en' ? l : undefined; };

  /** the page a request gets: its language (asked for, or as last chosen here, or the browser's), and itself in the other one */
  const shown = (c: Ctx0): Shown => {
    const q = c.req.query('lang');
    const lang = pickLang(c.req.header('accept-language'), q === 'ar' || q === 'en' ? q : getCookie(c, LANG_COOKIE));
    const u = new URL(c.req.url);
    u.searchParams.set('lang', lang === 'ar' ? 'en' : 'ar');
    return {
      lang, nonce: c.get('nonce'), webUrl: ctx.config.webUrl, support: ctx.config.SUPPORT_EMAIL,
      // Google's answer is good once: its address can't be opened again
      ...(c.req.method === 'GET' && c.req.path !== '/auth/google/callback' ? { other: `${u.pathname}${u.search}` } : {}),
    };
  };
  /** a person's browser is asking for a page (an app, a script or a page's own fetch gets the API's JSON) */
  const wantsPage = (c: Context): boolean => !/^\/(app\/)?v1\//.test(c.req.path) && !!c.req.header('accept')?.includes('text/html');
  const refusal = (c: Ctx0, e: ApiError): Response => {
    const h: Record<string, string> = e.retryAfter !== undefined ? { 'retry-after': String(e.retryAfter) } : {};
    if (wantsPage(c)) return c.html(errorPage(shown(c), e.status, c.req.method === 'GET' ? `${new URL(c.req.url).pathname}${new URL(c.req.url).search}` : undefined), e.status as 400, h);
    return c.json(e.body(), e.status as 400, h);
  };

  /* ------------------------------------------------------------ middleware */

  const corsAllowed = (origin: string | undefined): string | null => {
    if (!origin) return null;
    const o = origin.trim().replace(/\/+$/, '');
    if (
      o === ctx.config.webUrl ||
      o === ctx.config.publicUrl ||
      o === 'https://labib.bot' ||
      o === 'https://www.labib.bot' ||
      o === 'https://labib.azoz.cloud' ||
      o === 'http://localhost:3000' ||
      o === 'http://127.0.0.1:3000' ||
      /^https:\/\/[a-z0-9-]+\.cranl\.net$/i.test(o) ||
      ctx.config.corsOrigins.includes(o)
    ) return o;
    return null;
  };

  app.use('/v1/*', async (c, next) => {
    const allowed = corsAllowed(c.req.header('origin'));
    if (allowed) {
      c.header('access-control-allow-origin', allowed);
      c.header('vary', 'Origin');
      c.header('access-control-allow-methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      c.header('access-control-allow-headers', 'Authorization, Content-Type, X-Panel-Token, X-Appubot-Time-Zone, X-Labib-Language');
      c.header('access-control-max-age', '86400');
    }
    if (c.req.method === 'OPTIONS') return c.body(null, 204);
    await next();
  });

  app.use('*', async (c, next) => {
    const nonce = randomBytes(12).toString('base64url');
    c.set('nonce', nonce);
    const gate = ipLimit.hit(clientIp(c));
    if (gate.ok) await next(); else c.res = refusal(c, E.rateLimited(gate.retryAfter));
    c.header('x-content-type-options', 'nosniff');
    c.header('referrer-policy', 'no-referrer');
    if (c.get('ownHeaders')) return;
    if (!c.req.path.startsWith('/v1/') && !c.req.path.startsWith('/app/v1/')) {
      // img-src data: only: the tab's icon is Labib's mark inlined as a data URL (look.ts). The font is the one thing a page
      // fetches, from this server (look.ts mountFonts)
      c.header('content-security-policy', `default-src 'none'; img-src data:; font-src 'self'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`);
      c.header('cache-control', 'no-store');
    } else c.header('cache-control', 'no-store');
  });

  // before any route reads a body, and after the address's rate limit
  const tooLarge = () => { throw E.invalid('That request is too large.'); };
  const bodyMax = bodyLimit({ maxSize: BODY_MAX, onError: tooLarge });
  const bodyMaxOf = new Map(Object.entries(BODY_MAX_OF).map(([path, maxSize]) => [path, bodyLimit({ maxSize, onError: tooLarge })]));
  app.use('*', (c, next) => (c.req.method === 'GET' || c.req.method === 'HEAD' || c.req.path === PHOTO_PATH ? next() : (bodyMaxOf.get(c.req.path) ?? bodyMax)(c, next)));

  app.onError((err, c) => {
    if (err instanceof ApiError) return refusal(c, err);
    if (err instanceof UniqueViolation) return refusal(c, E.conflict('That already exists.'));
    ctx.log(`500 ${c.req.method} ${c.req.path}: ${errMessage(err)}`);
    ctx.alerts.serverError(c.req.method, c.req.path);
    return refusal(c, E.internal());
  });
  app.notFound((c) => refusal(c, E.notFound()));

  /** the session a request carries: a bearer token, or on /app/v1 the web app's cookie */
  const sessionToken = (c: Ctx0): string | null => c.get('webToken') ?? bearer(c);
  const authed = async (c: Ctx0): Promise<Auth> => {
    const token = sessionToken(c);
    const { account, session } = await s.auth.authenticate(token);
    const gate = accountLimit.hit(account.id);
    if (!gate.ok) throw E.rateLimited(gate.retryAfter);
    const tz = c.req.header(TIME_ZONE_HEADER);
    const lang = c.req.header(LANGUAGE_HEADER);
    void s.computers.noteLocale(account, {
      ...(tz && /^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/.test(tz) ? { timeZone: tz } : {}),
      ...(lang === 'ar' || lang === 'en' ? { locale: lang } : {}),
    }).catch((e) => ctx.log(`time zone and language: ${errMessage(e)}`));
    return { account, session, token: token! };
  };
  const v1 = new Hono<Env>();
  v1.use('*', async (c, next) => {
    const path = c.req.path.replace(/^\/app\/v1\//, '/v1/');
    // public routes and the computers' own (they carry a backend token, not a session)
    const open = [...PUBLIC_OPS, '/v1/billing/catalog', '/v1/free-models', '/v1/promo', '/v1/auth/token', '/v1/auth/site', '/v1/auth/app/request', '/v1/auth/app/poll', '/v1/auth/app/redeem', '/v1/auth/app/cancel', '/v1/computer/app-requests/list', '/v1/computer/app-requests/answer', '/v1/auth/otp/request', '/v1/auth/otp/verify', '/v1/auth/otp/reset-password', '/v1/auth/password/sign-in', '/v1/auth/password/sign-up', '/v1/health', '/v1/webhooks/edfapay', '/v1/webhooks/cranl', '/v1/computer/heartbeat', '/v1/computer/standing', '/v1/computer/runner', '/v1/computer/sealed', '/v1/connect/ticket', '/v1/relay/wake', '/v1/voice/allowance', '/v1/voice/speak', '/v1/voice/speak/stream', '/v1/voice/warm', '/v1/photos/allowance', '/v1/photos/make'];
    if (open.includes(path)) return next();
    c.set('auth', await authed(c));
    return next();
  });
  const A = (c: Ctx0): Auth => c.get('auth');

  /* ------------------------------------------------------------- public */

  v1.get('/health', (c) => c.json({ ok: true }));
  // public and the same for everyone, so the website's pricing page may read it from the browser (the pre-launch offer shows there while it is on)
  v1.get('/billing/catalog', (c) => { if (c.req.path.startsWith('/v1/')) c.header('Access-Control-Allow-Origin', '*'); return c.json(s.billing.catalog(Number(c.req.query('v') ?? 1) || 1)); });
  // the free models agents start on, for every Labib (services/freeModels.ts): the same for everyone, so it may be kept a while
  v1.get('/free-models', async (c) => {
    const choice = await s.freeModels.choice();
    c.set('ownHeaders', true);
    return c.json(choice, 200, { 'cache-control': 'public, max-age=300' });
  });
  // Labib has no free Claude day: the apps no longer ask (2026-12-09), and older desktops that still do hear "no"
  v1.get('/promo', (c) => c.json({ id: 'none', open: false, model: 'none' }));
  v1.post('/promo/start', (c) => c.json({ enabled: false }));

  /* ------------------------------------------------------------- sign-in */

  // the website's account page, opened from the app: its pass (`toSitePlan`) for a session, once
  v1.post('/auth/site', async (c) => {
    const gate = signInLimit.hit(`site:${clientIp(c)}`);
    if (!gate.ok) throw E.rateLimited(gate.retryAfter);
    const p = openPayload<{ k: string; a: string; v: boolean; n: string; e: number }>(ctx.config.serverSecret, (await body(c, z.object({ t: z.string().max(2000) }))).t);
    const account = p?.k === 'site' && p.e > ctx.clock() ? await ctx.repo.accounts.get(p.a) : undefined;
    // `v`: as with the app's link below
    if (!p || !account || account.deletedAt || account.suspended || (p.v === false && account.emailVerified) || !(await ctx.repo.beat(`site:${p.n}`, ctx.clock(), DAY))) throw E.invalid('That link has been used or is too old. Sign in again.');
    return c.json({ token: (await s.auth.createSession(account, { name: 'Web', platform: 'web' })).token });
  });
  v1.post('/auth/token', async (c) => {
    const gate = signInLimit.hit(`tok:${clientIp(c)}`);
    if (!gate.ok) throw E.rateLimited(gate.retryAfter);
    const b = await body(c, CloudAuthPkceRequestSchema);
    const r = await s.auth.redeemGrant(b.code, b.codeVerifier, b.device);
    return c.json({ token: r.token, session: { account: await accountView(ctx, r.account), device: { name: r.session.deviceName, platform: r.session.devicePlatform }, expiresAt: r.session.expiresAt } });
  });
  // scripts and phones without a browser: the same one-time code, straight for a session (what `/auth/firebase` was upstream)
  v1.post('/auth/otp/request', async (c) => {
    otpOnly();
    const gate = signInLimit.hit(`otp:${clientIp(c)}`);
    if (!gate.ok) throw E.rateLimited(gate.retryAfter);
    mailGate(c);
    const b = await body(c, codeAsked);
    return c.json(await s.auth.requestOtp(b.identifier, b.locale ?? toldLocale(c)));
  });
  v1.post('/auth/otp/verify', async (c) => {
    otpOnly();
    const gate = signInLimit.hit(`otpv:${clientIp(c)}`);
    if (!gate.ok) throw E.rateLimited(gate.retryAfter);
    const b = await body(c, z.object({ identifier: z.string().min(3).max(254), code: z.string().length(6), device: CloudDeviceSchema }));
    const account = await s.auth.verifyOtp(b.identifier, b.code);
    const r = await s.auth.createSession(account, b.device);
    return c.json({ token: r.token, session: { account: await accountView(ctx, account), device: b.device, expiresAt: r.session.expiresAt } });
  });
  v1.post('/auth/otp/reset-password', async (c) => {
    otpOnly();
    const gate = signInLimit.hit(`otpr:${clientIp(c)}`);
    if (!gate.ok) throw E.rateLimited(gate.retryAfter);
    const b = await body(c, z.object({ email: z.string().min(3).max(254), code: z.string().trim().length(6), newPassword: z.string().min(1).max(1024) }));
    const account = await s.auth.verifyOtp(b.email, b.code);
    await s.auth.setPasswordAfterOtp(account.id, b.newPassword);
    return c.json({ ok: true });
  });
  // "Send to my Labib apps" (services/appRequests.ts): a browser asks, the account's apps answer, the browser takes its session
  const appGate = (c: Context, what: string) => { const gate = signInLimit.hit(`${what}:${clientIp(c)}`); if (!gate.ok) throw E.rateLimited(gate.retryAfter); };
  v1.post('/auth/app/request', async (c) => {
    appGate(c, 'app');
    const { identifier, ...b } = await body(c, CreateRequestSchema);
    return c.json(await s.appRequests.create(identifier, b));
  });
  v1.post('/auth/app/poll', async (c) => {
    const b = await body(c, PollRequestSchema);
    return c.json(await s.appRequests.poll(b.id, b.wait, c.req.raw.signal));
  });
  v1.post('/auth/app/redeem', async (c) => {
    appGate(c, 'appr');
    const b = await body(c, RedeemRequestSchema);
    const r = await s.appRequests.redeem(b.id, b.verifier);
    if (r.kind === 'connect') return c.json({ sealed: r.sealed });
    // the session is named as the request was: what the person approved is what their list of devices shows
    const n = await s.auth.createSession(r.account, { name: r.device.name, platform: 'web' });
    return c.json({ token: n.token, session: { account: await accountView(ctx, r.account), device: { name: n.session.deviceName, platform: n.session.devicePlatform }, expiresAt: n.session.expiresAt }, sealed: r.sealed });
  });
  v1.post('/auth/app/cancel', async (c) => {
    appGate(c, 'appc');
    const b = await body(c, RedeemRequestSchema);
    await s.appRequests.cancel(b.id, b.verifier);
    return c.json({ ok: true });
  });
  v1.post('/app-requests/connect', async (c) => c.json(await s.appRequests.connect(A(c).account, await body(c, CreateConnectSchema))));
  /** the apps that answer: a computer's session. A browser's (the extension's own, the website's) can't let another one in */
  const answers = (c: Ctx0): string => {
    const { account, session } = A(c);
    if (c.get('webToken') || session.devicePlatform === 'web') throw E.unauthorized('Answer this from Labib on your computer or phone.');
    return account.id;
  };
  v1.post('/app-requests/list', async (c) => { const b = await body(c, PendingQuerySchema); return c.json(await s.appRequests.list(answers(c), b.rev, b.wait, c.req.raw.signal)); });
  v1.post('/app-requests/answer', async (c) => { const b = await body(c, AnswerRequestSchema); await s.appRequests.answer(answers(c), b.id, b.approve, b.sealed); return c.json({ ok: true }); });
  v1.post('/computer/app-requests/list', async (c) => { const id = await s.appRequests.accountOfComputer(bearer(c)); const b = await body(c, PendingQuerySchema); return c.json(await s.appRequests.list(id, b.rev, b.wait, c.req.raw.signal)); });
  v1.post('/computer/app-requests/answer', async (c) => { const id = await s.appRequests.accountOfComputer(bearer(c)); const b = await body(c, AnswerRequestSchema); await s.appRequests.answer(id, b.id, b.approve, b.sealed); return c.json({ ok: true }); });
  // scripts and phones without a browser: an email and a password, straight for a session
  const pwBody = z.object({ email: z.string().min(3).max(254), password: z.string().min(1).max(1024), name: z.string().max(120).nullish(), device: CloudDeviceSchema });
  v1.post('/auth/password/sign-in', async (c) => {
    const b = await body(c, pwBody);
    passwordGate(c, b.email);
    const account = await s.auth.signInPassword(b.email, b.password);
    const r = await s.auth.createSession(account, b.device);
    return c.json({ token: r.token, session: { account: await accountView(ctx, account), device: b.device, expiresAt: r.session.expiresAt } });
  });
  v1.post('/auth/password/sign-up', async (c) => {
    const b = await body(c, pwBody);
    passwordGate(c, b.email);
    const account = await s.auth.signUpPassword(b.email, b.password, b.name, mayMail(c));
    const r = await s.auth.createSession(account, b.device);
    return c.json({ token: r.token, session: { account: await accountView(ctx, account), device: b.device, expiresAt: r.session.expiresAt } });
  });
  v1.get('/auth/session', async (c) => {
    const { account, session } = A(c);
    return c.json({ account: await accountView(ctx, account), device: { name: session.deviceName, platform: session.devicePlatform }, expiresAt: session.expiresAt });
  });
  v1.post('/auth/signout', async (c) => { await s.auth.signOut(A(c).token); return c.json({ ok: true }); });

  /* --------------------------------------------------- account and overview */

  v1.get('/account', async (c) => c.json(await accountView(ctx, A(c).account)));
  mountDeletionApi(v1, s, { account: (c) => A(c as Ctx0).account, codeGate: passwordGate });
  v1.patch('/account/profile', async (c) => {
    const b = await body(c, z.object({ name: z.string().max(120).nullish(), phone: z.string().max(40).nullish() }));
    const updated = await s.auth.updateProfile(A(c).account.id, b);
    return c.json(await accountView(ctx, updated));
  });
  v1.post('/account/password', async (c) => {
    const { account } = A(c);
    passwordGate(c, account.email);
    const b = await body(c, z.object({ currentPassword: z.string().max(1024).optional(), newPassword: z.string().min(1).max(1024) }));
    await s.auth.changePassword(account.id, b.currentPassword, b.newPassword);
    return c.json({ ok: true });
  });
  mountPeopleOps(v1, s, { account: (c) => A(c as Ctx0).account, body, codeGate: passwordGate, mailGate, locale: toldLocale });
  // confirming the account's email: a code goes to it, and comes back here (with the password, when the account has one)
  const verifyBody = z.object({ code: z.string().trim().length(6), password: z.string().max(1024).nullish() });
  const askEmailCode = async (c: Context, account: AccountRow) => { mailGate(c); return s.auth.requestEmailCode(account, (await body(c, codeLocale)).locale ?? toldLocale(c)); };
  const confirmEmail = async (c: Context, account: AccountRow) => {
    passwordGate(c, account.email);
    const b = await body(c, verifyBody);
    return s.auth.verifyEmail(account, b.code, b.password);
  };
  v1.post('/account/verify-email/request', async (c) => c.json(await askEmailCode(c, A(c).account)));
  v1.post('/account/verify-email', async (c) => c.json(await accountView(ctx, await confirmEmail(c, A(c).account))));
  v1.get('/overview', async (c) => {
    const { account } = A(c);
    const acc: CloudAccount = await accountView(ctx, account);
    const failedTeams: string[] = [];
    const teams: CloudOverview['teams'] = [];
    for (const t of await teamsOf(ctx, account.id)) {
      // a suspended member reads the team, never its computer (`TeamService.target` refuses them the same)
      try { const team = await teamView(ctx, t.team, account.id); teams.push({ team, ...(team.suspended ? {} : { computer: await computerView(ctx, { kind: 'team', id: t.team.id }) }) }); } catch (e) { ctx.log(`overview: team ${t.team.id}: ${errMessage(e)}`); failedTeams.push(t.team.id); }
    }
    return c.json({ account: acc, computer: await computerView(ctx, { kind: 'account', id: account.id }), teams, ...(failedTeams.length ? { failedTeams } : {}) });
  });

  /* ------------------------------------------- relay pass and the heartbeat */

  v1.post('/connect/ticket', async (c) => {
    const token = bearer(c);
    const b = await body(c, ConnectTicketRequestSchema);
    if (token?.startsWith('bk_')) return c.json(await s.computers.ticketForComputer(token, b.publicKey));
    const { account } = await authed(c);
    return c.json(s.computers.makeTicket(b.publicKey, account.id));
  });
  // Jadawel connected in one step: its page for the sign-in one of the person's computers waits on (a session only, never a computer's token)
  v1.post('/jadawel/page', async (c) => {
    const { account } = A(c);
    const gate = signInLimit.hit(`jadawel:${account.id}`);
    if (!gate.ok) throw E.rateLimited(gate.retryAfter);
    const { url } = await body(c, JadawelPageRequestSchema);
    return c.json({ url: s.jadawel.connectPage(account, url, toldLocale(c) ?? (account.locale === 'en' ? 'en' : 'ar')) });
  });
  // one of their apps in Jadawel, opened inside Labib's own window: signed in there first (the same rules)
  v1.post('/jadawel/sign-in', async (c) => {
    const { account } = A(c);
    const gate = signInLimit.hit(`jadawel:${account.id}`);
    if (!gate.ok) throw E.rateLimited(gate.retryAfter);
    const { next } = await body(c, JadawelSignInRequestSchema);
    return c.json({ url: s.jadawel.signInPage(account, next, toldLocale(c) ?? (account.locale === 'en' ? 'en' : 'ar')) });
  });
  // the relay's own call (a shared secret, not a session): a phone joined a room whose computer isn't there
  v1.post('/relay/wake', async (c) => {
    const secret = ctx.config.RELAY_TOKEN;
    if (!secret) throw E.notFound();
    const given = bearer(c);
    if (!given || !safeEqual(given, secret)) {
      const gate = relayDenied.hit(clientIp(c));
      if (!gate.ok) throw E.rateLimited(gate.retryAfter);
      throw E.unauthorized('Not the relay.');
    }
    const b = await body(c, z.object({ room: z.string().regex(ROOM_ID_RE) }));
    return c.json(await s.computers.wakeForRoom(b.room));
  });
  v1.post('/computer/heartbeat', async (c) => {
    const hb = await body(c, CloudHeartbeatSchema);
    return c.json(await s.computers.heartbeat(bearer(c), hb));
  });
  // a cloud computer that is starting: whether it may work, before it starts anything
  v1.get('/computer/standing', async (c) => c.json(await s.computers.standing(bearer(c))));
  // the runner lease (docs/SYNC-PLAN.md, Phase 3): the cloud computer asks with its backend token, a computer with its session
  v1.post('/computer/runner', async (c) => {
    const b = await body(c, CloudRunnerRequestSchema);
    return c.json(await s.runner.cloud(bearer(c), b));
  });
  v1.post('/runner', async (c) => c.json(await s.runner.computer(A(c).account.id, await body(c, CloudRunnerRequestSchema))));
  // the home (docs/HOME-DESIGN.md): a computer asks for the one place this account's Labib works to move
  v1.post('/home', async (c) => c.json(await s.runner.home(A(c).account.id, await body(c, CloudHomeRequestSchema))));
  // the sealed shelf (Phase 4): secrets this server keeps and can't read
  v1.post('/computer/sealed', async (c) => {
    const b = await body(c, CloudSealedRequestSchema);
    return c.json(await s.sealed.cloud(bearer(c), b));
  });
  v1.post('/sealed', async (c) => c.json(await s.sealed.computer(A(c).account.id, await body(c, CloudSealedRequestSchema))));

  /* ------------------------------------- a computer: the person's own, or a team's */

  const personal = (c: Ctx0): Target => ({ owner: { kind: 'account', id: A(c).account.id }, role: 'owner' });
  const teamTarget = (adminOnly = false) => (c: Ctx0): Promise<Target> => s.teams.target(A(c).account, c.req.param('id')!, adminOnly);
  const computerRoutes = (r: Hono<Env>, base: string, target: (c: Ctx0) => Target | Promise<Target>, adminTarget: (c: Ctx0) => Target | Promise<Target>) => {
    r.get(`${base}/computer`, async (c) => c.json(await computerView(ctx, (await target(c)).owner)));
    r.post(`${base}/computer/start`, async (c) => c.json(await s.computers.start((await target(c)).owner)));
    r.post(`${base}/computer/pair`, async (c) => {
      const b = await body(c, CloudPairRequestSchema);
      return c.json(await s.computers.pair(A(c).account, await target(c), { device: b.device, ...(b.role ? { role: b.role } : {}), ...(b.identity ? { identity: b.identity } : {}), ...(b.keep ? { keep: b.keep } : {}) }));
    });
    r.get(`${base}/computer/devices`, async (c) => c.json(await s.computers.devices(A(c).account, (await target(c)).owner)));
    r.post(`${base}/computer/devices/remove`, async (c) => c.json(await s.computers.removeDevice(A(c).account, (await target(c)).owner, (await body(c, CloudDeviceRemoveRequestSchema)).id)));
    // a company's computer has one screen, and whoever holds it acts there as the computer itself: its admins only
    r.post(`${base}/computer/desktop`, async (c) => c.json(await s.computers.desktop((await adminTarget(c)).owner)));
    r.get(`${base}/computer/notices`, async (c) => c.json(await s.computers.notices((await target(c)).owner, Math.max(0, Number(c.req.query('after') ?? 0) || 0), (c.req.query('kinds') ?? '').split(','))));
    r.get(`${base}/computer/access-log`, async (c) => c.json(await s.computers.accessLog((await target(c)).owner)));
    r.post(`${base}/computer/export-start`, async (c) => c.json(await s.computers.exportStart(await target(c))));
    r.get(`${base}/computer/backups`, async (c) => c.json(await s.computers.backups((await adminTarget(c)).owner)));
    r.post(`${base}/computer/repair`, async (c) => {
      const b = await body(c, CloudRepairRequestSchema);
      return c.json(await s.computers.repair((await adminTarget(c)).owner, b));
    });
  };
  computerRoutes(v1, '', personal, personal);
  // "Delete now", of a computer kept after its plan ended (a team's goes with its workspace instead)
  v1.post('/computer/delete', async (c) => { await body(c, CloudDeleteRequestSchema); return c.json(await s.computers.deleteNow(personal(c).owner)); });
  computerRoutes(v1, '/teams/:id', teamTarget(), teamTarget(true));

  /* ------------------------------------------------------------- billing */

  v1.post('/billing/checkout', async (c) => c.json(await s.billing.checkout(A(c).account, await body(c, CloudCheckoutRequestSchema), c.get('webToken') ? { web: true } : {})));
  v1.get('/billing/payments', async (c) => {
    const rows = await ctx.repo.payments.find({ accountId: A(c).account.id }, { orderBy: ['createdAt', 'desc'], limit: 100 });
    const invoices = await s.reports.invoicesOf(A(c).account.id);
    return c.json({
      items: rows.map((p) => ({
        id: p.id, at: p.createdAt, purpose: p.purpose, amount: p.amount, currency: p.currency, status: p.status,
        plan: p.meta.change?.plan ?? p.meta.plan ?? null,
        refundedHalalas: p.meta.refund?.amountHalalas ?? 0, invoice: invoices.get(p.id) ?? null,
      })),
    });
  });
  v1.post('/billing/subscription', async (c) => {
    const b = await body(c, z.object({ cancelAtPeriodEnd: z.boolean(), team: z.string().min(1).max(80).optional() }));
    const owner: Owner = b.team
      ? (await s.teams.target(A(c).account, b.team, true)).owner
      : { kind: 'account', id: A(c).account.id };
    await s.billing.setCancelAtPeriodEnd(owner, b.cancelAtPeriodEnd);
    return c.json({ ok: true });
  });
  const billingRoutes = (r: Hono<Env>, base: string, owner: (c: Ctx0) => Owner | Promise<Owner>, teamId: (c: Ctx0) => string | undefined) => {
    r.post(`${base}/billing/portal`, async (c) => {
      // whose card pays for a team gets to its page whatever their place on it: they can take the card off there
      const team = teamId(c);
      const pays = !!team && !!(await s.teams.member(A(c).account, team)) && (await paysTeam(ctx, await subOf(ctx, { kind: 'team', id: team }), A(c).account.id));
      if (!pays) await owner(c);
      return c.json(s.billing.portal(A(c).account, team));
    });
    r.post(`${base}/billing/change-plan/preview`, async (c) => c.json(await s.billing.previewPlanChange(await owner(c), await body(c, CloudPlanChangeRequestSchema))));
    r.post(`${base}/billing/change-plan/cancel`, async (c) => { await s.billing.cancelPlanChange(await owner(c)); return c.json({ ok: true }); });
    r.post(`${base}/billing/change-plan`, async (c) => c.json(await s.billing.changePlan(A(c).account, await owner(c), await body(c, CloudPlanChangeRequestSchema))));
  };
  billingRoutes(v1, '', (c) => ({ kind: 'account', id: A(c).account.id }), () => undefined);
  // a team's plan that ended, bought again as it was: the same team, computer and files
  v1.post('/teams/:id/billing/start-again', async (c) => {
    const { team } = await s.teams.admin(A(c).account, c.req.param('id')!);
    return c.json(await s.billing.startAgain(A(c).account, team.id, !!c.get('webToken')));
  });
  billingRoutes(v1, '/teams/:id', async (c) => (await s.teams.target(A(c).account, c.req.param('id')!, true)).owner, (c) => c.req.param('id'));

  // what a personal plan owes, paid on the payment page (the website's account page; a team's is on its own page here)
  v1.post('/billing/pay', async (c) => c.json(await s.billing.payOwed(A(c).account, { kind: 'account', id: A(c).account.id })));

  /* ------------------------------------------------------ spoken replies */

  // a signed-in app, or a cloud computer speaking for its owner (its backend token): the owner's minutes either way.
  // A team's computer spends its team's plan hours, then the minutes of the team's owner (VoiceService.payerOfComputer)
  const speaker = async (c: Ctx0): Promise<VoicePayer> => {
    const token = bearer(c);
    if (!token?.startsWith('bk_')) return { account: (await authed(c)).account };
    const payer = await s.voice.payerOfComputer(token);
    const gate = accountLimit.hit(payer.account.id);
    if (!gate.ok) throw E.rateLimited(gate.retryAfter);
    return payer;
  };
  v1.get('/voice/allowance', async (c) => c.json(await s.voice.allowance(await speaker(c))));
  v1.post('/voice/speak', async (c) => c.json(await s.voice.speak(await speaker(c), await body(c, CloudVoiceSpeakRequestSchema))));
  // the same reading as lines of JSON while its audio is made; the app closing the connection stops it (the person
  // talked over the reply), and what was made until then is counted
  v1.post('/voice/speak/stream', async (c) => {
    const run = await s.voice.speakStream(await speaker(c), await body(c, CloudVoiceSpeakRequestSchema));
    const stop = new AbortController();
    c.req.raw.signal?.addEventListener('abort', () => stop.abort(), { once: true });
    const enc = new TextEncoder();
    const lines = new ReadableStream<Uint8Array>({
      start(out) {
        const line = (o: CloudVoiceStreamLine) => { try { out.enqueue(enc.encode(`${JSON.stringify(o)}\n`)); } catch { stop.abort(); } };
        void run({ signal: stop.signal, onAudio: (pcm, sampleRate) => line({ audio: Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength).toString('base64'), sampleRate }) })
          .then((done) => line(done), (e: unknown) => line({ error: e instanceof ApiError ? { code: e.code, message: e.message } : { code: 'internal', message: 'Something went wrong.' } }))
          .finally(() => { try { out.close(); } catch { /* the app left */ } });
      },
      cancel() { stop.abort(); },
    });
    // `x-accel-buffering`: a proxy in front must hand each line on as it comes
    return new Response(lines, { status: 200, headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' } });
  });
  v1.post('/voice/warm', async (c) => c.json(await s.voice.warm(await speaker(c), await body(c, CloudVoiceWarmRequestSchema))));
  v1.post('/voice/checkout', async (c) => c.json(await s.voice.checkout(A(c).account, !!c.get('webToken'))));

  /* ----------------------------------------------------- included photos */

  // counted against the same payer as the spoken replies: a signed-in app, or a cloud computer for its owner
  v1.get('/photos/allowance', async (c) => c.json(await s.photos.allowance(await speaker(c))));
  // the largest body there is, so nothing of it is read until it is known who sends it and there is room (services/photos.ts)
  const photoTooLarge = () => { throw E.invalid('Those pictures are too large together.'); };
  const photoMax = bodyLimit({ maxSize: PHOTO_BODY_MAX, onError: photoTooLarge });
  v1.post('/photos/make', async (c) => {
    const payer = await speaker(c);
    // no length said: it may be as large as any
    const said = c.req.header('transfer-encoding') ? undefined : c.req.header('content-length');
    const size = said ? Number(said) : PHOTO_BODY_MAX;
    if (size > PHOTO_BODY_MAX) photoTooLarge();
    return c.json(await s.photos.make(payer, {
      size, signal: c.req.raw.signal,
      read: async () => { await photoMax(c, async () => undefined); return body(c, CloudPhotoMakeRequestSchema, PHOTO_PARTS_MAX); },
    }));
  });
  v1.post('/photos/checkout', async (c) => c.json(await s.photos.checkout(A(c).account, !!c.get('webToken'))));

  /* --------------------------------------------------------------- teams */

  const T = (c: Ctx0) => ({ a: A(c).account, id: c.req.param('id')! });
  v1.get('/teams/:id', async (c) => { const { a, id } = T(c); return c.json(await s.teams.view(a, id)); });
  v1.post('/teams/:id/rename', async (c) => { const { a, id } = T(c); return c.json(await s.teams.rename(a, id, (await body(c, CloudTeamRenameRequestSchema)).name)); });
  v1.post('/teams/:id/logins', async (c) => { const { a, id } = T(c); return c.json(await s.teams.setLogins(a, id, (await body(c, CloudTeamLoginsRequestSchema)).logins)); });
  v1.post('/teams/:id/invites', async (c) => { const { a, id } = T(c); const b = await body(c, CloudInviteRequestSchema); return c.json(await s.teams.invite(a, id, b.email, b.role)); });
  v1.post('/teams/:id/invites/:iid/resend', async (c) => { const { a, id } = T(c); return c.json(await s.teams.resendInvite(a, id, c.req.param('iid')!)); });
  v1.post('/teams/:id/invites/:iid/revoke', async (c) => { const { a, id } = T(c); return c.json(await s.teams.revokeInvite(a, id, c.req.param('iid')!, (await body(c, CloudSeatDropRequestSchema)).dropSeat === true)); });
  v1.post('/teams/:id/members/:mid/role', async (c) => { const { a, id } = T(c); return c.json(await s.teams.setMemberRole(a, id, c.req.param('mid')!, (await body(c, CloudMemberRoleRequestSchema)).role)); });
  v1.post('/teams/:id/members/:mid/suspend', async (c) => { const { a, id } = T(c); return c.json(await s.teams.suspendMember(a, id, c.req.param('mid')!, (await body(c, CloudMemberSuspendRequestSchema)).suspended)); });
  v1.post('/teams/:id/members/:mid/remove', async (c) => { const { a, id } = T(c); return c.json(await s.teams.removeMember(a, id, c.req.param('mid')!, (await body(c, CloudSeatDropRequestSchema)).dropSeat === true)); });
  v1.post('/teams/:id/leave', async (c) => { const { a, id } = T(c); await s.teams.leave(a, id); return c.json({ ok: true }); });
  v1.post('/invites/accept', async (c) => c.json(await s.teams.acceptInvite(A(c).account, await body(c, CloudInviteAcceptRequestSchema))));
  v1.post('/invites/decline', async (c) => { await s.teams.declineInvite(A(c).account, (await body(c, z.object({ inviteId: z.string().min(1) }))).inviteId); return c.json({ ok: true }); });

  /* ---------------------------------------------------- team workspaces */

  v1.post('/workspaces/team', async (c) => c.json(await s.workspaces.create(A(c).account, await body(c, CloudTeamWorkspaceRequestSchema))));
  v1.post('/join', async (c) => {
    const { account } = A(c);
    const gate = joinLimit.hit(account.id);
    if (!gate.ok) throw E.rateLimited(gate.retryAfter);
    return c.json(await s.workspaces.join(account, (await body(c, CloudJoinRequestSchema)).code));
  });
  v1.post('/teams/:id/join-code', async (c) => { const { a, id } = T(c); return c.json(await s.workspaces.joinCode(a, id, (await body(c, CloudJoinCodeRequestSchema)).rotate === true)); });
  v1.get('/teams/:id/join-requests', async (c) => { const { a, id } = T(c); return c.json(await s.workspaces.requests(a, id)); });
  v1.post('/teams/:id/join-requests/:rid', async (c) => { const { a, id } = T(c); await s.workspaces.answer(a, id, c.req.param('rid')!, (await body(c, CloudJoinAnswerRequestSchema)).approve); return c.json({ ok: true }); });
  v1.post('/teams/:id/archive', async (c) => { const { a, id } = T(c); return c.json(await s.workspaces.archive(a, id)); });
  v1.post('/teams/:id/restore', async (c) => { const { a, id } = T(c); return c.json(await s.workspaces.restore(a, id)); });

  /* ----------------------------------------------------------- webhooks */

  v1.post('/webhooks/edfapay', async (c) => c.json(await s.billing.handleWebhook(await c.req.text(), c.req.raw.headers)));
  v1.post('/webhooks/cranl', async (c) => {
    const raw = await c.req.text();
    const secret = ctx.config.CRANL_WEBHOOK_SECRET;
    // CranL-Signature: t=<unix>,v1=<hex HMAC-SHA256 of "<t>.<body>"> (https://docs.cranl.com/sandboxes/api.html)
    const sig = c.req.header('cranl-signature') ?? '';
    const t = /t=(\d+)/.exec(sig)?.[1];
    const v1sig = /v1=([0-9a-f]+)/.exec(sig)?.[1];
    if (!secret || !t || !v1sig || !safeEqual(hmacHex(secret, `${t}.${raw}`), v1sig) || Math.abs(ctx.clock() / 1000 - Number(t)) > 600) throw E.unauthorized('Bad webhook signature.');
    let ev: { type?: string; data?: Record<string, unknown> } = {};
    try { ev = JSON.parse(raw) as typeof ev; } catch { /* ignored */ }
    await s.computers.providerEvent(ev.type ?? '', ev.data ?? {});
    return c.json({ ok: true });
  });

  // Technical Admin Console JSON API (`/v1/admin/*`) and VPS enrollment (`/v1/hosts/enrol`, `/enrol.sh`)
  mountAdminApi(app, s, { clientIp, passwordGate, signInLimit: (k) => signInLimit.hit(k) });
  app.route('/v1', v1);
  // the web version at /app: its page, its files, and the same API for its cookie (webApp.ts guards it)
  mountWebApp(app, ctx.config, WEB_COOKIE, shown);
  app.route('/app/v1', v1);
  // `/health`: this process answers (the platform restarts one that doesn't). `/health/ready`: it can do its work (an outside monitor asks this)
  app.get('/health', (c) => c.json({ ok: true }));
  const ready = readiness(s);
  app.get('/health/ready', async (c) => { const r = await ready(); return c.json(r, r.ok ? 200 : 503); });

  /* ------------------------------------------------------------ web pages */

  mountFonts(app);
  // the language chosen on a page (its link, or the app that opened it) holds for the next ones
  app.use('*', async (c, next) => {
    const q = c.req.query('lang');
    if ((q === 'ar' || q === 'en') && wantsPage(c)) setCookie(c, LANG_COOKIE, q, { httpOnly: true, secure: ctx.config.secureCookies, sameSite: 'Lax', path: '/', maxAge: 365 * 86_400 });
    await next();
  });
  const html = (c: Ctx0, page: string, status: 200 | 400 | 403 = 200) => c.html(page, status);

  /** the app's PKCE values (checked) or the web page's `next`; null: a bad link */
  const flowOf = (q: { challenge?: string | null; state?: string | null; redirect?: string | null; next?: string | null }): SignInFlow | null => {
    if (!q.challenge) return { next: safeNext(q.next) };
    const r = CloudSignInQuerySchema.safeParse({ challenge: q.challenge, state: q.state ?? undefined, redirect: q.redirect ?? undefined });
    if (!r.success || !r.data.redirect || !s.auth.redirectAllowed(r.data.redirect)) return null;
    return { challenge: r.data.challenge, state: r.data.state, redirect: r.data.redirect };
  };
  const queryFlow = (c: Context) => flowOf({ challenge: c.req.query('challenge'), state: c.req.query('state'), redirect: c.req.query('redirect'), next: c.req.query('next') });
  /** every way in ends here: the app gets a one-time grant on its deep link, the web a session cookie and its `next` */
  const finish = async (c: Context, account: AccountRow, f: SignInFlow): Promise<string> => {
    if (f.challenge) {
      const g = await s.auth.issueGrant(account.id, { challenge: f.challenge, state: f.state!, redirect: f.redirect! });
      return g.redirectUrl;
    }
    const web = await s.auth.createSession(account, { name: 'Web', platform: 'web' });
    setCookie(c, WEB_COOKIE, web.token, { httpOnly: true, secure: ctx.config.secureCookies, sameSite: 'Strict', path: '/', maxAge: WEB_SESSION_MS / 1000 });
    return safeNext(f.next);
  };
  /** the sign-in page, first or again (`error`: how the last try went) */
  const signIn = (c: Ctx0, f: SignInFlow, error?: PageText, l?: 'ar' | 'en') => {
    const at = shown(c);
    if (l) at.lang = l;
    // its address in the other language carries the checked values, not what the query happened to say
    at.other = signInHref(f, at.lang === 'ar' ? 'en' : 'ar');
    return html(c, signInPage(at, f, { google: !!ctx.google, code: ctx.config.otpSignIn, ...(error ? { error } : {}) }), error ? 400 : 200);
  };
  // one step for a person with an account and a new one: `/sign-up` is where older links and pages point
  for (const path of ['/sign-in', '/sign-up']) app.get(path, (c) => { const f = queryFlow(c); return f ? signIn(c, f) : html(c, badLinkPage(shown(c)), 400); });
  // customers had a password once: its links (in old emails, on old pages) lead to where they sign in now
  for (const path of ['/forgot-password', '/reset-password']) app.get(path, (c) => c.redirect(signInHref({}, shown(c).lang), 302));
  const pageFlow = (b: { challenge?: string | null; state?: string | null; redirect?: string | null; next?: string | null }) => {
    const f = flowOf(b);
    if (!f) throw E.invalid('This sign-in link isn’t valid. Start again from the app.');
    return f;
  };

  // Sign in with Google: the flow (Google's state, nonce and PKCE verifier, and the app's or page's own values) waits in a
  // signed cookie for the callback, ten minutes at most
  const GOOGLE_COOKIE = 'labib_google';
  const googleRedirect = () => `${ctx.config.publicUrl}/auth/google/callback`;
  app.get('/auth/google/start', (c) => {
    const f = queryFlow(c);
    if (!ctx.google) return c.html(badLinkPage(shown(c)), 404);
    if (!f) return html(c, badLinkPage(shown(c)), 400);
    return startGoogle(c, shown(c).lang, { f });
  });
  /** `f`: a sign-in's own values; `prove`: the account someone proves is theirs, to delete it (http/deletion.ts); `connect`: the account Google is connected to, and the session that asked */
  const startGoogle = (c: Ctx0, l: 'ar' | 'en', what: { f: SignInFlow } | { prove: string } | { connect: { account: string; session: string } }): Response => {
    const st = rnd(24).toString('base64url'), nonce = rnd(24).toString('base64url'), verifier = rnd(48).toString('base64url');
    const cookie = signPayload(ctx.config.serverSecret, { k: 'google', s: st, n: nonce, v: verifier, ...what, l, e: ctx.clock() + 10 * 60_000 });
    setCookie(c, GOOGLE_COOKIE, cookie, { httpOnly: true, secure: ctx.config.secureCookies, sameSite: 'Lax', path: '/auth/google', maxAge: 600 });
    return c.redirect(ctx.google!.authorizeUrl({ state: st, nonce, codeChallenge: sha256b64url(verifier), redirectUri: googleRedirect() }));
  };
  app.get('/auth/google/callback', async (c) => {
    const p = openPayload<{ k: string; s: string; n: string; v: string; f?: SignInFlow; prove?: string; connect?: { account: string; session: string }; l: 'ar' | 'en'; e: number }>(ctx.config.serverSecret, getCookie(c, GOOGLE_COOKIE) ?? '');
    deleteCookie(c, GOOGLE_COOKIE, { path: '/auth/google' });
    const l = p?.l ?? shown(c).lang;
    const at = { ...shown(c), lang: l };
    // back to the sign-in page, with what the app or the page asked for still in it, when this was its own round trip
    const known = p?.k === 'google' && !p.prove && p.f ? flowOf(p.f) : null;
    const notConnected = (key: 'googleStopped' | 'googleSignedOut' | 'googleUnproved' | 'googleOther' | 'googleTaken', email = '') => html(c, messagePage(at, { title: tr('googleNot', l), text: tr(key, l, { email }), eyes: 'closed', link: { href: '/account', label: tr('toAccount', l) } }), 400);
    const fail = (key: 'googleFailed' | 'googleUnverified' | 'errClosed' = 'googleFailed') => (p?.connect ? notConnected('googleStopped') : known
      ? signIn(c, known, key === 'googleFailed' && ctx.config.otpSignIn ? 'googleFailedMail' : key, l)
      : html(c, messagePage(at, { title: tr('e400Title', l), text: tr(key, l), eyes: 'closed', link: p?.prove ? { href: '/account/delete', label: tr('goOn', l) } : { href: signInHref({}, l), label: tr('toSignIn', l) } }), 400));
    const code = c.req.query('code');
    if (!ctx.google || !p || p.k !== 'google' || p.e < ctx.clock() || !code || !safeEqual(c.req.query('state') ?? '', p.s)) return fail();
    if (p.prove) {
      try { return await deletionPages.provedByGoogle(c, p.prove, await ctx.google.exchange({ code, codeVerifier: p.v, redirectUri: googleRedirect(), nonce: p.n }), l); } catch (e) { ctx.log(`google proof: ${errMessage(e)}`); return fail(); }
    }
    if (p.connect) {
      // (the session's cookie isn't sent on the way back from Google: the page that started this wrote down whose it was)
      const me = await s.auth.stillSignedIn(p.connect.session, p.connect.account);
      if (!me) return notConnected('googleSignedOut');
      let said: Awaited<ReturnType<typeof s.auth.connectGoogle>>;
      try { said = await s.auth.connectGoogle(me.id, await ctx.google.exchange({ code, codeVerifier: p.v, redirectUri: googleRedirect(), nonce: p.n })); } catch (e) { ctx.log(`google connect: ${errMessage(e)}`); return fail(); }
      if (said !== 'connected') return notConnected(said === 'unverified' ? 'googleUnproved' : said === 'taken' ? 'googleTaken' : 'googleOther', me.email);
      return html(c, messagePage(at, { title: tr('googleDone', l), text: tr('googleDoneText', l), eyes: 'happy', link: { href: '/account', label: tr('toAccount', l) } }));
    }
    const f = known;
    if (!f) return html(c, badLinkPage(at), 400);
    let account: AccountRow;
    try {
      const claims = await ctx.google.exchange({ code, codeVerifier: p.v, redirectUri: googleRedirect(), nonce: p.n });
      account = await s.auth.googleSignIn(claims);
    } catch (e) {
      ctx.log(`google sign-in: ${errMessage(e)}`);
      if (e instanceof ApiError && e.code === 'signups_closed') return fail('errClosed');
      if (e instanceof ApiError && e.code === 'suspended') return html(c, messagePage(at, { title: tr('stoppedTitle', l), text: tr('stopped', l), eyes: 'closed' }), 400);
      return fail(e instanceof ApiError && /verified/.test(e.message) ? 'googleUnverified' : 'googleFailed');
    }
    const to = await finish(c, account, f);
    // Labib in Chrome waits for its own https address: straight there. The app's own link opens from a button
    if (f.challenge && !to.startsWith('https://')) return html(c, messagePage(at, { title: tr('done', l), text: tr('doneApp', l), eyes: 'happy', link: { href: to, label: tr('openApp', l) }, auto: true }));
    if (f.challenge) return c.redirect(to, 303);
    // the web session's cookie is SameSite=Strict, and a redirect from here still counts as Google's navigation: the next
    // page would come without it and ask to sign in again. This page goes there itself
    return html(c, messagePage(at, { title: tr('done', l), text: tr('doneWeb', l), eyes: 'happy', link: { href: to, label: tr('goOn', l) }, auto: true }));
  });

  app.post('/sign-in/otp/request', async (c) => {
    otpOnly();
    const gate = signInLimit.hit(`otp:${clientIp(c)}`);
    if (!gate.ok) throw E.rateLimited(gate.retryAfter);
    mailGate(c);
    const b = await body(c, codeAsked);
    return c.json(await s.auth.requestOtp(b.identifier, b.locale ?? toldLocale(c)));
  });
  app.post('/sign-in/otp/complete', async (c) => {
    otpOnly();
    const gate = signInLimit.hit(`otpv:${clientIp(c)}`);
    if (!gate.ok) throw E.rateLimited(gate.retryAfter);
    const b = await body(c, z.object({
      identifier: z.string().min(3).max(254), code: z.string().length(6),
      challenge: z.string().nullish(), state: z.string().nullish(), redirect: z.string().nullish(), next: z.string().nullish(),
    }));
    const f = pageFlow(b);
    return c.json({ redirectUrl: await finish(c, await s.auth.verifyOtp(b.identifier, b.code), f) });
  });

  /** the signed-in web visitor (cookie), or null */
  const webAuth = async (c: Ctx0): Promise<Auth | null> => {
    const token = getCookie(c, WEB_COOKIE);
    if (!token) return null;
    try { const r = await s.auth.authenticate(token); return { ...r, token }; } catch { return null; }
  };

  // the operators' panel is on the website now: its old address here leads there
  mountOldPanel(app, s, { lang: (c) => shown(c).lang });

  /**
   * The person's own plan is on the website now (`/account/#plan`, labib/site AccountPortal), which keeps a session of its
   * own. They arrive signed in: with a pass in the address's fragment (which no server and no log is sent), good once and
   * for two minutes, that the page trades for its session (`POST /v1/auth/site`).
   */
  const toSitePlan = (c: Ctx0, account: AccountRow) => {
    const t = signPayload(ctx.config.serverSecret, { k: 'site', a: account.id, v: account.emailVerified, n: newId('p'), e: ctx.clock() + 2 * 60_000 });
    return c.redirect(`${ctx.config.webUrl}${shown(c).lang === 'ar' ? '' : '/en'}/account/#plan&t=${encodeURIComponent(t)}`);
  };
  // the portal link the app opens: a signed, expiring link that becomes a web session
  app.get('/portal', async (c) => {
    const p = openPayload<{ k: string; a: string; v?: boolean; t?: string; e: number }>(ctx.config.serverSecret, c.req.query('t') ?? '');
    if (!p || p.k !== 'portal' || p.e < ctx.clock()) return html(c, badLinkPage(shown(c)), 400);
    const account = await ctx.repo.accounts.get(p.a);
    // `v`: made while the email wasn't proved; its owner may have taken the account over since (AuthService.takeOver)
    if (!account || account.deletedAt || (p.v === false && account.emailVerified)) return html(c, badLinkPage(shown(c)), 400);
    const web = await s.auth.createSession(account, { name: 'Web', platform: 'web' });
    setCookie(c, WEB_COOKIE, web.token, { httpOnly: true, secure: ctx.config.secureCookies, sameSite: 'Strict', path: '/', maxAge: WEB_SESSION_MS / 1000 });
    return p.t ? c.redirect(`/account/teams/${encodeURIComponent(p.t)}`) : toSitePlan(c, account);
  });

  const accountScope = async (c: Ctx0): Promise<{ auth: Auth; owner: Owner; heading: string; canManage: boolean; action: string; self: string } | null> => {
    const auth = await webAuth(c);
    if (!auth) return null;
    const id = c.req.param('id');
    if (!id) return { auth, owner: { kind: 'account', id: auth.account.id }, heading: tr('account', shown(c).lang), canManage: true, action: '/account/subscription', self: '/account' };
    const { team, me } = await s.teams.member(auth.account, id);
    return { auth, owner: { kind: 'team', id: team.id }, heading: team.name, canManage: me.role === 'admin' && !(await s.teams.isSuspended(team.id, auth.account.id)), action: `/account/teams/${encodeURIComponent(team.id)}/subscription`, self: `/account/teams/${encodeURIComponent(team.id)}` };
  };
  const renderAccount = async (c: Ctx0) => {
    const at = shown(c), l = at.lang;
    const sc = await accountScope(c).catch((e) => { if (e instanceof ApiError) return 'not theirs' as const; throw e; });
    // signed in, and not on this team: signing in again wouldn't change that
    if (sc === 'not theirs') throw E.notFound();
    if (!sc) return c.redirect(`/sign-in?next=${encodeURIComponent(c.req.path)}&lang=${l}`);
    const sub = await subOf(ctx, sc.owner);
    const comp = await computerOf(ctx, sc.owner);
    const offer = await offerOf(ctx, sub);
    // whose card it is, on a team's page; and on their own, the teams their card pays for
    const yourCard = sc.owner.kind === 'team' && (await paysTeam(ctx, sub, sc.auth.account.id));
    const paysFor: { href: string; name: string }[] = [];
    if (sc.owner.kind === 'account') {
      for (const { team } of await teamsOf(ctx, sc.auth.account.id)) if (await paysTeam(ctx, await subOf(ctx, { kind: 'team', id: team.id }), sc.auth.account.id)) paysFor.push({ href: `/account/teams/${encodeURIComponent(team.id)}`, name: team.name });
    }
    // a team's plan that ended: its admins can start it again here, for what the page says
    const again = sc.owner.kind === 'team' && sc.canManage ? await s.billing.againFor(sc.owner.id) : null;
    const google = sc.owner.kind === 'account' && ctx.google && sc.auth.account.emailVerified ? { connected: !!(await ctx.repo.identities.one({ accountId: sc.auth.account.id, provider: 'google' })) } : null;
    return html(c, accountPage(at, {
      ...(google ? { google } : {}), ...(again ? { again: { keptUntil: comp && comp.state !== 'deleted' && (comp.exportUntil ?? 0) > ctx.clock() ? comp.exportUntil : null }, price: { amount: again.amount, interval: again.interval } } : {}),
      ...(yourCard ? { yourCard, askedCard: c.req.query('ask') === 'card' } : sc.owner.kind === 'team' && c.req.query('done') === 'card' ? { cardGone: true } : {}), ...(paysFor.length ? { paysFor } : {}),
      ...(sub && sub.status !== 'expired' && sub.status !== 'cancelled' ? { price: { ...(sub.free ? { free: true } : {}), amount: dueAmount(sub, offer), interval: sub.interval, ...(offer ? { offer: { regular: periodAmount(sub.plan, sub.interval, sub.seats ?? undefined), monthsLeft: offer.monthsLeft } } : {}) } } : {}),
      ...(sc.owner.kind === 'account' ? { email: { address: sc.auth.account.email, verified: sc.auth.account.emailVerified, confirm: await confirmEmailOf(ctx, sc.auth.account) } } : {}),
      heading: sc.heading, planName: sub ? (l === 'ar' ? PLANS[sub.plan].nameAr : PLANS[sub.plan].name) : null, status: accountStatus(sub, comp), periodEnd: sub?.periodEnd ?? null,
      ...(sub?.status === 'past_due' && sub.pastDueEndsAt ? { stopsAt: sub.pastDueEndsAt } : {}),
      ...(sub && cardMissing(sub) ? { noCard: true } : {}), ...(sub && !sub.free && ['past_due', 'on_hold'].includes(sub.status) ? { owed: true } : {}),
      cancelling: !!sub?.cancelAtPeriodEnd, canManage: sc.canManage && !!sub && sub.status !== 'expired' && sub.status !== 'cancelled' && !sub.free, action: sc.action, self: sc.self,
      asked: c.req.query('ask') === 'cancel', team: sc.owner.kind === 'team',
      ...(sc.owner.kind === 'account' ? { more: { href: '/account/delete', label: deleteLinkText(l) } } : {}),
    }));
  };
  const changeSubscription = async (c: Ctx0) => {
    const sc = await accountScope(c).catch(() => null);
    if (!sc) return c.redirect('/sign-in');
    const form = await c.req.parseBody();
    // (theirs whatever their place on the team is now: a member, or suspended)
    if (form.do === 'card' && sc.owner.kind === 'team') {
      await s.billing.takeCardOff(sc.auth.account.id, sc.owner.id);
      return c.redirect(`${sc.self}?done=card`, 303);
    }
    if (!sc.canManage) throw E.notAdmin();
    if (form.do === 'pay' || (form.do === 'again' && sc.owner.kind === 'team')) {
      const at = shown(c);
      const { checkoutUrl } = form.do === 'pay' ? await s.billing.payOwed(sc.auth.account, sc.owner) : await s.billing.startAgain(sc.auth.account, sc.owner.id);
      // (a page that goes on by itself: a form's answer may not redirect to another site, `form-action 'self'`)
      return html(c, messagePage(at, { title: tr('payTitle', at.lang), text: tr('payGoing', at.lang), link: { href: checkoutUrl, label: tr('payOpen', at.lang) }, auto: true }));
    }
    await s.billing.setCancelAtPeriodEnd(sc.owner, form.do === 'cancel');
    return c.redirect(c.req.path.replace(/\/subscription$/, ''), 303);
  };
  // these forms act on the cookie alone, and a cloud computer's page is the same *site*: from this origin's own pages only
  app.use('/account/*', async (c, next) => {
    if (c.req.method === 'POST' && !ownForm(c, new URL(ctx.config.publicUrl).origin)) throw new ApiError(403, 'invalid_request', 'This request isn’t from Labib’s own page.');
    await next();
  });
  // (after the check above, which its forms need too)
  const deletionPages = mountDeletionPages(app, s, { webAuth, codeGate: passwordGate, shown, startGoogle });
  // Google connected to the account someone is signed in to: the same round trip as signing in with it
  app.get('/account/google', async (c) => {
    if (!ctx.google) throw E.notFound();
    const auth = await webAuth(c);
    if (!auth) return c.redirect(`/sign-in?next=%2Faccount&lang=${shown(c).lang}`);
    // (an email nobody confirmed: the account page asks for that first)
    if (!auth.account.emailVerified) return c.redirect('/account');
    return startGoogle(c, shown(c).lang, { connect: { account: auth.account.id, session: auth.session.id } });
  });
  app.get('/account', renderAccount);
  // the way to the plan on the website, from the web version and the app
  app.get('/account/plan', async (c) => {
    const auth = await webAuth(c);
    return auth ? toSitePlan(c, auth.account) : c.redirect(`/sign-in?next=%2Faccount%2Fplan&lang=${shown(c).lang}`);
  });
  app.get('/account/teams/:id', renderAccount);
  /**
   * Jadawel with a Labib account, for a browser signed in here. `request`: the phone connects it (the phone has no session of
   * its own; without a key it goes on to Jadawel's own page, which asks). That is done with a button: another app on the phone
   * could start one and catch what comes back. `next`: "Continue with Labib" on Jadawel's sign-in page, which goes back there.
   */
  app.get('/jadawel', async (c) => {
    const at = shown(c), l = at.lang, next = safeNext(c.req.query('next'), '/'), request = c.req.query('request') ?? '';
    const ask = request ? s.jadawel.askPage(request) : null;
    if (request ? !ask : !s.jadawel.on) throw E.notFound();
    if (ask && !s.jadawel.on) return c.redirect(ask);
    const auth = await webAuth(c);
    if (auth && ask) return auth.account.emailVerified ? html(c, jadawelPage(at, { email: auth.account.email, request })) : c.redirect(ask);
    if (auth && !auth.account.emailVerified) return c.redirect('/account');
    if (auth) return c.redirect(s.jadawel.signInPage(auth.account, next, l));
    const again = `/jadawel?${new URLSearchParams({ ...(ask ? { request } : { next }), go: '1' })}`;
    // the session's cookie isn't sent with a link from another site: this page asks once more from here
    if (c.req.query('go') !== '1') return html(c, messagePage(at, { title: tr('jadawelTitle', l), text: tr('jadawelText', l), link: { href: again, label: tr('goOn', l) }, auto: true }));
    return c.redirect(`/sign-in?${new URLSearchParams({ next: again, lang: l })}`);
  });
  app.post('/jadawel', async (c) => {
    const own = new URL(ctx.config.publicUrl).origin;
    if (!ownForm(c, own)) throw new ApiError(403, 'invalid_request', 'This request isn’t from Labib’s own page.');
    const at = shown(c), l = at.lang, { request } = await c.req.parseBody();
    const ask = typeof request === 'string' ? s.jadawel.askPage(request) : null;
    // (this page's requests are the phone's, which come back to this site: one for a program on some computer isn't)
    if (!ask || !new URL(ask).searchParams.get('redirect_uri')?.startsWith(`${own}/`)) throw E.invalid('That isn’t a sign-in Labib started.');
    const auth = await webAuth(c);
    if (!auth) return c.redirect(`/sign-in?${new URLSearchParams({ next: `/jadawel?${new URLSearchParams({ request: request as string, go: '1' })}`, lang: l })}`, 303);
    // (a page that goes on by itself: a form's answer may not redirect to another site)
    return html(c, messagePage(at, { title: tr('jadawelTitle', l), text: tr('jadawelText', l), link: { href: s.jadawel.connectPage(auth.account, ask, l), label: tr('goOn', l) }, auto: true }));
  });
  const webAccount = async (c: Ctx0): Promise<AccountRow> => { const w = await webAuth(c); if (!w) throw E.unauthorized(); return w.account; };
  app.post('/account/verify-email/request', async (c) => c.json(await askEmailCode(c, await webAccount(c))));
  app.post('/account/verify-email', async (c) => {
    const account = await webAccount(c);
    passwordGate(c, account.email);
    const b = await body(c, z.object({ code: z.string().trim().length(6) }));
    const r = await s.auth.confirmByCode(account, b.code);
    // this browser's session went with the others: the person who proved the address gets a new one
    if (r.ended) await finish(c, r.account, {});
    return c.json({ ok: true });
  });
  // the link that finishes an account's move to another email (services/accountEmail.ts). Opening it changes nothing: programs
  // that look through emails open links by themselves
  app.get('/change-email', async (c) => {
    const t = c.req.query('t') ?? '', r = await s.emails.read(t);
    return r ? html(c, changeEmailPage(shown(c), { to: r.to, token: t })) : html(c, badLinkPage(shown(c)), 400);
  });
  app.post('/change-email', async (c) => {
    if (!ownForm(c, new URL(ctx.config.publicUrl).origin)) throw new ApiError(403, 'invalid_request', 'This request isn’t from Labib’s own page.');
    const { t } = await c.req.parseBody(), at = shown(c);
    const a = typeof t === 'string' ? await s.emails.finish(t) : null;
    if (!a) return html(c, badLinkPage(at), 400);
    return html(c, messagePage(at, { title: tr('emailMoved', at.lang), text: tr('emailMovedText', at.lang), link: { href: '/sign-in', label: tr('emailMovedGo', at.lang) }, eyes: 'open' }));
  });
  app.post('/account/subscription', changeSubscription);
  app.post('/account/teams/:id/subscription', changeSubscription);
  app.post('/account/sign-out', async (c) => {
    const t = getCookie(c, WEB_COOKIE);
    if (t) await s.auth.signOut(t);
    deleteCookie(c, WEB_COOKIE, { path: '/', secure: ctx.config.secureCookies });
    return c.redirect('/sign-in', 303);
  });

  // where the sign-in of an app on its own server (Jadawel) comes back to, for a computer whose browser is elsewhere: it is
  // handed to the Labib app on this device, which gives it to that computer (protocol `APPS_RETURN_PAGE`). Nothing is kept
  // here, and it is of no use to anyone else: the computer holds the PKCE secret and the state
  app.get(APPS_RETURN_PATH, (c) => {
    const at = shown(c), l = at.lang;
    const link = appsReturnLink(ctx.config.APP_SCHEME, { code: c.req.query('code'), state: c.req.query('state'), error: c.req.query('error') });
    c.header('cache-control', 'no-store');
    return html(c, messagePage(at, { title: tr(link.ok ? 'appsBackTitle' : 'appsNotTitle', l), text: tr(link.ok ? 'appsBack' : 'appsNot', l), eyes: link.ok ? 'happy' : 'end', link: { href: link.href, label: tr('openApp', l) }, auto: true }));
  });
  // where EdfaPay sends the customer after paying: a page that hands back to the app (`<scheme>://cloud/checkout-done`)
  app.get('/checkout/return', async (c) => {
    const at = shown(c), l = at.lang;
    const order = c.req.query('order') ?? '';
    const pay = /^ord_[A-Za-z0-9_-]{1,80}$/.test(order) ? await ctx.repo.payments.get(order).catch(() => undefined) : undefined;
    // what is written down says more than the address, which anyone can type and a failed payment can come back to as well
    const said = s.billing.saidOnReturn(pay, c.req.query('status') === 'success');
    // (refused once and paid after all on the same page: looked up too)
    if (pay && pay.status !== 'approved' && c.req.query('status') === 'success') await s.billing.returned(pay.id).catch((e) => ctx.log(`${pay.id}: the look after its return was not set: ${errMessage(e)}`));
    // nothing was started, and the money goes back: said here, whichever way they go on
    if (said === 'back') return html(c, messagePage(at, { title: tr('backTitle', l), text: tr('paymentBack', l), eyes: 'end', link: { href: c.req.query('to') === 'web' ? '/app' : `${ctx.config.APP_SCHEME}://cloud/checkout-done?status=refunded&order=${encodeURIComponent(order)}`, label: tr('back', l) } }));
    const status = said === 'failed' ? 'failure' : 'success';
    const extra = pay?.purpose === 'voice_hour' ? 'voice' : pay?.purpose === 'photo_pack' ? 'photos' : null;
    // paid from the web version: back into it, which reads the account again (something extra starts no computer: said on this page)
    if (c.req.query('to') === 'web' && !extra) return c.redirect(`/app?checkout=${status}${said === 'waiting' ? '&confirming=1' : ''}`, 303);
    const link = c.req.query('to') === 'web' ? '/app' : `${ctx.config.APP_SCHEME}://cloud/checkout-done?status=${status}&order=${encodeURIComponent(order)}`;
    const [title, text] = said === 'paid' ? ['paidTitle', extra === 'voice' ? 'paymentOkVoice' : extra ? 'paymentOkPhotos' : 'paymentOk'] as const
      : said === 'waiting' ? ['waitingTitle', extra === 'voice' ? 'waitingVoice' : extra ? 'waitingPhotos' : 'waiting'] as const : ['unpaidTitle', 'paymentFail'] as const;
    return html(c, messagePage(at, { title: tr(title, l), text: tr(text, l), eyes: said === 'paid' ? 'happy' : said === 'waiting' ? 'open' : 'end', link: { href: link, label: tr('back', l) }, auto: true }));
  });
  // the test checkout (docs/DEV-PLAN.md, phase B.3): the fake gateway sends the browser here instead of a payment page
  if (ctx.config.testCheckout && ctx.payments instanceof FakePaymentProvider) {
    const fake = ctx.payments;
    const testToken = (order: string) => hmacHex(ctx.config.serverSecret, `test-checkout:${order}`).slice(0, 40);
    const testOrder = async (order: string) => {
      const pay = /^ord_[A-Za-z0-9_-]{1,80}$/.test(order) ? await ctx.repo.payments.get(order) : undefined;
      const account = pay ? await ctx.repo.accounts.get(pay.accountId) : undefined;
      return pay && account?.emailVerified && ctx.config.testCheckoutEmails.includes(account.email.toLowerCase()) ? { pay, account } : null;
    };
    app.get('/test-checkout/:order', async (c) => {
      const at = shown(c), l = at.lang;
      const order = c.req.param('order');
      const t = await testOrder(order);
      if (!t) return html(c, messagePage(at, { title: tr('testPayTitle', l), text: tr('testPayNotAllowed', l), eyes: 'closed' }), 403);
      if (t.pay.status !== 'pending') return html(c, messagePage(at, { title: tr('testPayTitle', l), text: tr('testPayDone', l), eyes: 'closed' }), 400);
      const plan = PLANS[t.pay.meta.plan as keyof typeof PLANS] as (typeof PLANS)[keyof typeof PLANS] | undefined;
      const planName = (l === 'ar' ? plan?.nameAr : plan?.name) ?? String(t.pay.meta.plan ?? '');
      return html(c, testCheckoutPage(at, { action: `/test-checkout/${encodeURIComponent(order)}`, token: testToken(order), planName, amountHalalas: t.pay.amount, email: t.account.email }));
    });
    app.post('/test-checkout/:order', async (c) => {
      const at = shown(c), l = at.lang;
      const order = c.req.param('order');
      const form = await c.req.parseBody();
      const t = await testOrder(order);
      if (!t || typeof form.token !== 'string' || !safeEqual(form.token, testToken(order))) return html(c, messagePage(at, { title: tr('testPayTitle', l), text: tr('testPayNotAllowed', l), eyes: 'closed' }), 403);
      if (t.pay.status !== 'pending') return html(c, messagePage(at, { title: tr('testPayTitle', l), text: tr('testPayDone', l), eyes: 'closed' }), 400);
      const approve = form.result === 'approve';
      const w = fake.webhookForOrder({ orderId: order, amountHalalas: t.pay.amount, saveCard: true }, { status: approve ? 'Approved' : 'Declined' });
      await s.billing.handleWebhook(w.body, new Headers(w.headers));
      ctx.log(`test checkout: ${order} ${approve ? 'approved' : 'declined'} for ${t.account.id}`);
      return c.redirect(`/checkout/return?order=${encodeURIComponent(order)}&status=${approve ? 'success' : 'failure'}${t.pay.meta.web ? '&to=web' : ''}`, 303);
    });
  }

  // a workspace's join link (`<WEB_URL>/j/<code>`; the site sends `/j/*` here): a button into Labib with the code filled
  // in (`labib://cloud/join?code=…`), and the code to type in Join a workspace where the button can't open the app
  app.get('/j/:code', (c) => {
    const code = parseJoinCode(c.req.param('code'));
    if (!code) return html(c, badLinkPage(shown(c)), 400);
    return html(c, joinPage(shown(c), code, `${ctx.config.APP_SCHEME}://cloud/join?code=${encodeURIComponent(code)}`));
  });

  app.get('/invite', async (c) => {
    const token = c.req.query('token') ?? '';
    if (token.length < 16 || token.length > 200) return html(c, badLinkPage(shown(c)), 400);
    // who invites and to what, for whoever holds the emailed link (the link accepts nothing by itself: the email's own account does)
    const inv = await s.teams.inviteByToken(token);
    if (!inv) return html(c, inviteGonePage(shown(c)), 400);
    return html(c, invitePage(shown(c), `${ctx.config.APP_SCHEME}://cloud/invite?token=${encodeURIComponent(token)}`, inv));
  });

  return app;
}

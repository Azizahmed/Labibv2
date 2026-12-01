import { randomBytes } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import {
  CloudAuthPkceRequestSchema, CloudCheckoutRequestSchema, CloudDeviceRemoveRequestSchema, CloudDeviceSchema, CloudHeartbeatSchema, CloudInviteAcceptRequestSchema, CloudInviteRequestSchema,
  CloudMemberRoleRequestSchema, CloudPairRequestSchema, CloudPlanChangeRequestSchema, CloudRepairRequestSchema, CloudSeatDropRequestSchema, CloudSignInQuerySchema, CloudTeamLoginsRequestSchema,
  CloudTeamRenameRequestSchema, ConnectTicketRequestSchema, ROOM_ID_RE, TIME_ZONE_HEADER,
  CloudJoinAnswerRequestSchema, CloudJoinCodeRequestSchema, CloudJoinRequestSchema, CloudTeamWorkspaceRequestSchema, parseJoinCode,
  type CloudAccount, type CloudOverview,
} from '@appubot/protocol';
import { ApiError, E } from '../errors';
import type { AccountRow, SessionRow } from '../db/tables';
import { UniqueViolation } from '../db/table';
import { PLANS } from '../plans';
import type { Services } from '../services';
import type { Target } from '../services/computers';
import { accountStatus, accountView, computerOf, computerView, subOf, teamView, teamsOf, type Owner } from '../services/views';
import { errMessage, hmacHex, openPayload, safeEqual } from '../util';
import { FakePaymentProvider } from '../adapters/payment/fake';
import { accountPage, joinPage, messagePage, pickLang, signInPage, testCheckoutPage, tr } from './pages';
import { clientAddress } from './clientip';
import { safeNext } from './next';
import { RateLimiter } from './ratelimit';

interface Auth { account: AccountRow; session: SessionRow; token: string }
type Env = { Variables: { auth: Auth; nonce: string } };
type Ctx0 = Context<Env>;

const WEB_COOKIE = 'labib_web';
const WEB_SESSION_MS = 30 * 86_400_000;
const bearer = (c: Context): string | null => {
  const h = c.req.header('authorization');
  const m = h ? /^Bearer\s+(.+)$/i.exec(h) : null;
  return m ? m[1]!.trim() : null;
};

/** `trustProxy`: how many proxies in front append to X-Forwarded-For (0: the socket's address; config.ts TRUST_PROXY) */
export interface AppOptions { trustProxy?: number }

/** The HTTP surface. `/v1/*` is the contract with the apps (docs/contracts/backend-api.md); the rest are the few web pages. */
export function createApp(s: Services, opts: AppOptions = {}): Hono<Env> {
  const { ctx } = s;
  const app = new Hono<Env>();
  const ipLimit = new RateLimiter(ctx.config.RATE_LIMIT_IP_PER_MIN, 60_000, ctx.clock);
  const accountLimit = new RateLimiter(ctx.config.RATE_LIMIT_ACCOUNT_PER_MIN, 60_000, ctx.clock);
  const signInLimit = new RateLimiter(30, 60_000, ctx.clock);
  // asking to join by code: a few a minute per account, so the codes can't be walked
  const joinLimit = new RateLimiter(10, 60_000, ctx.clock);
  // wrong relay secrets only: the relay's own calls are bounded by its wake cooldown and the address limit above
  const relayDenied = new RateLimiter(30, 60_000, ctx.clock);

  const clientIp = (c: Context): string => {
    const socket = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket?.remoteAddress;
    return clientAddress(c.req.header('x-forwarded-for'), socket ?? 'direct', opts.trustProxy ?? 0);
  };
  const body = async <T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> => {
    let raw: unknown = {};
    const text = await c.req.text();
    if (text) { try { raw = JSON.parse(text); } catch { throw E.invalid('The request body isn’t valid JSON.'); } }
    const r = schema.safeParse(raw);
    if (!r.success) throw E.invalid(`${r.error.issues[0]?.path.join('.') || 'body'}: ${r.error.issues[0]?.message ?? 'invalid'}`);
    return r.data;
  };

  /* ------------------------------------------------------------ middleware */

  app.use('*', async (c, next) => {
    const nonce = randomBytes(12).toString('base64url');
    c.set('nonce', nonce);
    const gate = ipLimit.hit(clientIp(c));
    if (!gate.ok) return c.json(E.rateLimited(gate.retryAfter).body(), 429, { 'retry-after': String(gate.retryAfter) });
    await next();
    c.header('x-content-type-options', 'nosniff');
    c.header('referrer-policy', 'no-referrer');
    if (!c.req.path.startsWith('/v1/')) {
      c.header('content-security-policy', `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`);
      c.header('cache-control', 'no-store');
    } else c.header('cache-control', 'no-store');
  });

  app.onError((err, c) => {
    if (err instanceof ApiError) {
      const h: Record<string, string> = err.retryAfter !== undefined ? { 'retry-after': String(err.retryAfter) } : {};
      return c.json(err.body(), err.status as 400, h);
    }
    if (err instanceof UniqueViolation) return c.json(E.conflict('That already exists.').body(), 409);
    ctx.log(`500 ${c.req.method} ${c.req.path}: ${errMessage(err)}`);
    return c.json(E.internal().body(), 500);
  });
  app.notFound((c) => c.json(E.notFound().body(), 404));

  const authed = async (c: Ctx0): Promise<Auth> => {
    const token = bearer(c);
    const { account, session } = await s.auth.authenticate(token);
    const gate = accountLimit.hit(account.id);
    if (!gate.ok) throw E.rateLimited(gate.retryAfter);
    const tz = c.req.header(TIME_ZONE_HEADER);
    if (tz && /^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/.test(tz)) void s.computers.noteTimeZone(account, tz).catch((e) => ctx.log(`time zone: ${errMessage(e)}`));
    return { account, session, token: token! };
  };
  const v1 = new Hono<Env>();
  v1.use('*', async (c, next) => {
    const path = c.req.path;
    // public routes and the computers' own (they carry a backend token, not a session)
    const open = ['/v1/billing/catalog', '/v1/promo', '/v1/auth/token', '/v1/auth/otp/request', '/v1/auth/otp/verify', '/v1/health', '/v1/webhooks/edfapay', '/v1/webhooks/cranl', '/v1/computer/heartbeat', '/v1/connect/ticket', '/v1/relay/wake'];
    if (open.includes(path)) return next();
    c.set('auth', await authed(c));
    return next();
  });
  const A = (c: Ctx0): Auth => c.get('auth');

  /* ------------------------------------------------------------- public */

  v1.get('/health', (c) => c.json({ ok: true }));
  v1.get('/billing/catalog', (c) => c.json(s.billing.catalog(Number(c.req.query('v') ?? 1) || 1)));
  // Labib has no free Claude day (AppuBot's launch gift): the question is answered "no", the same shapes
  v1.get('/promo', (c) => c.json({ id: 'none', open: false, model: 'none' }));
  v1.post('/promo/start', (c) => c.json({ enabled: false }));

  /* ------------------------------------------------------------- sign-in */

  v1.post('/auth/token', async (c) => {
    const gate = signInLimit.hit(`tok:${clientIp(c)}`);
    if (!gate.ok) throw E.rateLimited(gate.retryAfter);
    const b = await body(c, CloudAuthPkceRequestSchema);
    const r = await s.auth.redeemGrant(b.code, b.codeVerifier, b.device);
    return c.json({ token: r.token, session: { account: await accountView(ctx, r.account), device: { name: r.session.deviceName, platform: r.session.devicePlatform }, expiresAt: r.session.expiresAt } });
  });
  // scripts and phones without a browser: the same one-time code, straight for a session (what `/auth/firebase` was upstream)
  v1.post('/auth/otp/request', async (c) => {
    const gate = signInLimit.hit(`otp:${clientIp(c)}`);
    if (!gate.ok) throw E.rateLimited(gate.retryAfter);
    const b = await body(c, z.object({ identifier: z.string().min(3).max(254) }));
    return c.json(await s.auth.requestOtp(b.identifier));
  });
  v1.post('/auth/otp/verify', async (c) => {
    const gate = signInLimit.hit(`otpv:${clientIp(c)}`);
    if (!gate.ok) throw E.rateLimited(gate.retryAfter);
    const b = await body(c, z.object({ identifier: z.string().min(3).max(254), code: z.string().length(6), device: CloudDeviceSchema }));
    const account = await s.auth.verifyOtp(b.identifier, b.code);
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
  v1.get('/overview', async (c) => {
    const { account } = A(c);
    const acc: CloudAccount = await accountView(ctx, account);
    const failedTeams: string[] = [];
    const teams: CloudOverview['teams'] = [];
    for (const t of await teamsOf(ctx, account.id)) {
      try { teams.push({ team: await teamView(ctx, t.team, account.id), computer: await computerView(ctx, { kind: 'team', id: t.team.id }) }); } catch (e) { ctx.log(`overview: team ${t.team.id}: ${errMessage(e)}`); failedTeams.push(t.team.id); }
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
    r.post(`${base}/computer/desktop`, async (c) => c.json(await s.computers.desktop((await target(c)).owner)));
    r.get(`${base}/computer/notices`, async (c) => c.json(await s.computers.notices((await target(c)).owner, Math.max(0, Number(c.req.query('after') ?? 0) || 0))));
    r.get(`${base}/computer/access-log`, async (c) => c.json(await s.computers.accessLog((await target(c)).owner)));
    r.post(`${base}/computer/export-start`, async (c) => c.json(await s.computers.exportStart((await target(c)).owner)));
    r.get(`${base}/computer/backups`, async (c) => c.json(await s.computers.backups((await adminTarget(c)).owner)));
    r.post(`${base}/computer/repair`, async (c) => {
      const b = await body(c, CloudRepairRequestSchema);
      return c.json(await s.computers.repair((await adminTarget(c)).owner, b));
    });
  };
  computerRoutes(v1, '', personal, personal);
  computerRoutes(v1, '/teams/:id', teamTarget(), teamTarget(true));

  /* ------------------------------------------------------------- billing */

  v1.post('/billing/checkout', async (c) => c.json(await s.billing.checkout(A(c).account, await body(c, CloudCheckoutRequestSchema))));
  const billingRoutes = (r: Hono<Env>, base: string, owner: (c: Ctx0) => Owner | Promise<Owner>, teamId: (c: Ctx0) => string | undefined) => {
    r.post(`${base}/billing/portal`, async (c) => { await owner(c); return c.json(s.billing.portal(A(c).account, teamId(c))); });
    r.post(`${base}/billing/change-plan/preview`, async (c) => c.json(await s.billing.previewPlanChange(await owner(c), await body(c, CloudPlanChangeRequestSchema))));
    r.post(`${base}/billing/change-plan/cancel`, async (c) => { await s.billing.cancelPlanChange(await owner(c)); return c.json({ ok: true }); });
    r.post(`${base}/billing/change-plan`, async (c) => c.json(await s.billing.changePlan(A(c).account, await owner(c), await body(c, CloudPlanChangeRequestSchema))));
  };
  billingRoutes(v1, '', (c) => ({ kind: 'account', id: A(c).account.id }), () => undefined);
  billingRoutes(v1, '/teams/:id', async (c) => (await s.teams.target(A(c).account, c.req.param('id')!, true)).owner, (c) => c.req.param('id'));

  /* --------------------------------------------------------------- teams */

  const T = (c: Ctx0) => ({ a: A(c).account, id: c.req.param('id')! });
  v1.get('/teams/:id', async (c) => { const { a, id } = T(c); return c.json(await s.teams.view(a, id)); });
  v1.post('/teams/:id/rename', async (c) => { const { a, id } = T(c); return c.json(await s.teams.rename(a, id, (await body(c, CloudTeamRenameRequestSchema)).name)); });
  v1.post('/teams/:id/logins', async (c) => { const { a, id } = T(c); return c.json(await s.teams.setLogins(a, id, (await body(c, CloudTeamLoginsRequestSchema)).logins)); });
  v1.post('/teams/:id/invites', async (c) => { const { a, id } = T(c); const b = await body(c, CloudInviteRequestSchema); return c.json(await s.teams.invite(a, id, b.email, b.role)); });
  v1.post('/teams/:id/invites/:iid/resend', async (c) => { const { a, id } = T(c); return c.json(await s.teams.resendInvite(a, id, c.req.param('iid')!)); });
  v1.post('/teams/:id/invites/:iid/revoke', async (c) => { const { a, id } = T(c); return c.json(await s.teams.revokeInvite(a, id, c.req.param('iid')!, (await body(c, CloudSeatDropRequestSchema)).dropSeat === true)); });
  v1.post('/teams/:id/members/:mid/role', async (c) => { const { a, id } = T(c); return c.json(await s.teams.setMemberRole(a, id, c.req.param('mid')!, (await body(c, CloudMemberRoleRequestSchema)).role)); });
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

  app.route('/v1', v1);
  app.get('/health', (c) => c.json({ ok: true }));

  /* ------------------------------------------------------------ web pages */

  const lang = (c: Context) => pickLang(c.req.header('accept-language'), c.req.query('lang'));
  const html = (c: Ctx0, page: string, status: 200 | 400 | 403 = 200) => c.html(page, status);

  app.get('/sign-in', (c) => {
    const l = lang(c);
    const q = CloudSignInQuerySchema.safeParse({ challenge: c.req.query('challenge'), state: c.req.query('state'), redirect: c.req.query('redirect') });
    const webMode = !c.req.query('challenge');
    if (!webMode && (!q.success || !q.data.redirect || !s.auth.redirectAllowed(q.data.redirect))) return html(c, messagePage(l, c.get('nonce'), tr('title', l), tr('badLink', l)), 400);
    const next = c.req.query('next');
    return html(c, signInPage(l, c.get('nonce'), webMode ? { next: safeNext(next) } : { challenge: q.data!.challenge, state: q.data!.state, redirect: q.data!.redirect }));
  });
  app.post('/sign-in/otp/request', async (c) => {
    const gate = signInLimit.hit(`otp:${clientIp(c)}`);
    if (!gate.ok) throw E.rateLimited(gate.retryAfter);
    const b = await body(c, z.object({ identifier: z.string().min(3).max(254) }));
    return c.json(await s.auth.requestOtp(b.identifier));
  });
  app.post('/sign-in/otp/complete', async (c) => {
    const gate = signInLimit.hit(`otpv:${clientIp(c)}`);
    if (!gate.ok) throw E.rateLimited(gate.retryAfter);
    const b = await body(c, z.object({
      identifier: z.string().min(3).max(254), code: z.string().length(6),
      challenge: z.string().nullish(), state: z.string().nullish(), redirect: z.string().nullish(), next: z.string().nullish(),
    }));
    const account = await s.auth.verifyOtp(b.identifier, b.code);
    if (b.challenge) {
      const q = CloudSignInQuerySchema.safeParse({ challenge: b.challenge, state: b.state, redirect: b.redirect ?? undefined });
      if (!q.success || !q.data.redirect) throw E.invalid('This sign-in link isn’t valid. Start again from the app.');
      const g = await s.auth.issueGrant(account.id, { challenge: q.data.challenge, state: q.data.state, redirect: q.data.redirect });
      return c.json({ redirectUrl: g.redirectUrl });
    }
    const web = await s.auth.createSession(account, { name: 'Web', platform: 'web' });
    setCookie(c, WEB_COOKIE, web.token, { httpOnly: true, secure: ctx.config.secureCookies, sameSite: 'Strict', path: '/', maxAge: WEB_SESSION_MS / 1000 });
    return c.json({ redirectUrl: safeNext(b.next) });
  });

  /** the signed-in web visitor (cookie), or null */
  const webAuth = async (c: Ctx0): Promise<Auth | null> => {
    const token = getCookie(c, WEB_COOKIE);
    if (!token) return null;
    try { const r = await s.auth.authenticate(token); return { ...r, token }; } catch { return null; }
  };

  // the portal link the app opens: a signed, expiring link that becomes a web session
  app.get('/portal', async (c) => {
    const p = openPayload<{ k: string; a: string; t?: string; e: number }>(ctx.config.serverSecret, c.req.query('t') ?? '');
    const l = lang(c);
    if (!p || p.k !== 'portal' || p.e < ctx.clock()) return html(c, messagePage(l, c.get('nonce'), tr('title', l), tr('badLink', l)), 400);
    const account = await ctx.repo.accounts.get(p.a);
    if (!account || account.deletedAt) return html(c, messagePage(l, c.get('nonce'), tr('title', l), tr('badLink', l)), 400);
    const web = await s.auth.createSession(account, { name: 'Web', platform: 'web' });
    setCookie(c, WEB_COOKIE, web.token, { httpOnly: true, secure: ctx.config.secureCookies, sameSite: 'Strict', path: '/', maxAge: WEB_SESSION_MS / 1000 });
    return c.redirect(p.t ? `/account/teams/${encodeURIComponent(p.t)}` : '/account');
  });

  const accountScope = async (c: Ctx0): Promise<{ auth: Auth; owner: Owner; heading: string; canManage: boolean; action: string } | null> => {
    const auth = await webAuth(c);
    if (!auth) return null;
    const id = c.req.param('id');
    if (!id) return { auth, owner: { kind: 'account', id: auth.account.id }, heading: tr('account', lang(c)), canManage: true, action: '/account/subscription' };
    const { team, me } = await s.teams.member(auth.account, id);
    return { auth, owner: { kind: 'team', id: team.id }, heading: team.name, canManage: me.role === 'admin', action: `/account/teams/${encodeURIComponent(team.id)}/subscription` };
  };
  const renderAccount = async (c: Ctx0) => {
    const l = lang(c);
    const sc = await accountScope(c).catch(() => null);
    if (!sc) return c.redirect(`/sign-in?next=${encodeURIComponent(c.req.path)}&lang=${l}`);
    const sub = await subOf(ctx, sc.owner);
    const comp = await computerOf(ctx, sc.owner);
    return html(c, accountPage(l, c.get('nonce'), {
      heading: sc.heading, planName: sub ? PLANS[sub.plan].name : null, status: accountStatus(sub, comp), periodEnd: sub?.periodEnd ?? null,
      cancelling: !!sub?.cancelAtPeriodEnd, canManage: sc.canManage && !!sub && sub.status !== 'expired', action: sc.action,
    }));
  };
  const changeSubscription = async (c: Ctx0) => {
    const sc = await accountScope(c).catch(() => null);
    if (!sc) return c.redirect('/sign-in');
    if (!sc.canManage) throw E.notAdmin();
    const form = await c.req.parseBody();
    await s.billing.setCancelAtPeriodEnd(sc.owner, form.do === 'cancel');
    return c.redirect(c.req.path.replace(/\/subscription$/, ''), 303);
  };
  app.get('/account', renderAccount);
  app.get('/account/teams/:id', renderAccount);
  app.post('/account/subscription', changeSubscription);
  app.post('/account/teams/:id/subscription', changeSubscription);
  app.post('/account/sign-out', async (c) => {
    const t = getCookie(c, WEB_COOKIE);
    if (t) await s.auth.signOut(t);
    deleteCookie(c, WEB_COOKIE, { path: '/' });
    return c.redirect('/sign-in', 303);
  });

  // where EdfaPay sends the customer after paying: a page that hands back to the app (`<scheme>://cloud/checkout-done`)
  app.get('/checkout/return', async (c) => {
    const l = lang(c);
    const status = c.req.query('status') === 'success' ? 'success' : 'failure';
    const order = c.req.query('order') ?? '';
    const link = `${ctx.config.APP_SCHEME}://cloud/checkout-done?status=${status}&order=${encodeURIComponent(order)}`;
    return html(c, messagePage(l, c.get('nonce'), tr('title', l), tr(status === 'success' ? 'paymentOk' : 'paymentFail', l), { href: link, label: tr('back', l) }, true));
  });
  // the test checkout (docs/DEV-PLAN.md, phase B.3): the fake gateway sends the browser here instead of a payment page
  if (ctx.config.testCheckout && ctx.payments instanceof FakePaymentProvider) {
    const fake = ctx.payments;
    const testToken = (order: string) => hmacHex(ctx.config.serverSecret, `test-checkout:${order}`).slice(0, 40);
    const testOrder = async (order: string) => {
      const pay = /^ord_[A-Za-z0-9_-]{1,80}$/.test(order) ? await ctx.repo.payments.get(order) : undefined;
      const account = pay ? await ctx.repo.accounts.get(pay.accountId) : undefined;
      return pay && account && ctx.config.testCheckoutEmails.includes(account.email.toLowerCase()) ? { pay, account } : null;
    };
    app.get('/test-checkout/:order', async (c) => {
      const l = lang(c);
      const order = c.req.param('order');
      const t = await testOrder(order);
      if (!t) return html(c, messagePage(l, c.get('nonce'), tr('testPayTitle', l), tr('testPayNotAllowed', l)), 403);
      if (t.pay.status !== 'pending') return html(c, messagePage(l, c.get('nonce'), tr('testPayTitle', l), tr('testPayDone', l)), 400);
      const planName = PLANS[t.pay.meta.plan as keyof typeof PLANS]?.name ?? String(t.pay.meta.plan ?? '');
      return html(c, testCheckoutPage(l, c.get('nonce'), { action: `/test-checkout/${encodeURIComponent(order)}`, token: testToken(order), planName, amountHalalas: t.pay.amount, email: t.account.email }));
    });
    app.post('/test-checkout/:order', async (c) => {
      const l = lang(c);
      const order = c.req.param('order');
      const form = await c.req.parseBody();
      const t = await testOrder(order);
      if (!t || typeof form.token !== 'string' || !safeEqual(form.token, testToken(order))) return html(c, messagePage(l, c.get('nonce'), tr('testPayTitle', l), tr('testPayNotAllowed', l)), 403);
      if (t.pay.status !== 'pending') return html(c, messagePage(l, c.get('nonce'), tr('testPayTitle', l), tr('testPayDone', l)), 400);
      const approve = form.result === 'approve';
      const w = fake.webhookForOrder({ orderId: order, amountHalalas: t.pay.amount, saveCard: true }, { status: approve ? 'Approved' : 'Declined' });
      await s.billing.handleWebhook(w.body, new Headers(w.headers));
      ctx.log(`test checkout: ${order} ${approve ? 'approved' : 'declined'} for ${t.account.id}`);
      return c.redirect(`/checkout/return?order=${encodeURIComponent(order)}&status=${approve ? 'success' : 'failure'}`, 303);
    });
  }

  // a workspace's join link (`<WEB_URL>/j/<code>`; the site sends `/j/*` here): a button into Labib with the code filled
  // in (`labib://cloud/join?code=…`), and the code to type in Join a workspace where the button can't open the app
  app.get('/j/:code', (c) => {
    const l = lang(c);
    const code = parseJoinCode(c.req.param('code'));
    if (!code) return html(c, messagePage(l, c.get('nonce'), tr('title', l), tr('badLink', l)), 400);
    return html(c, joinPage(l, c.get('nonce'), code, `${ctx.config.APP_SCHEME}://cloud/join?code=${encodeURIComponent(code)}`));
  });

  app.get('/invite', (c) => {
    const l = lang(c);
    const token = c.req.query('token') ?? '';
    if (token.length < 16 || token.length > 200) return html(c, messagePage(l, c.get('nonce'), tr('title', l), tr('badLink', l)), 400);
    return html(c, messagePage(l, c.get('nonce'), tr('inviteTitle', l), tr('inviteHelp', l), { href: `${ctx.config.APP_SCHEME}://cloud/invite?token=${encodeURIComponent(token)}`, label: tr('openApp', l) }));
  });

  return app;
}

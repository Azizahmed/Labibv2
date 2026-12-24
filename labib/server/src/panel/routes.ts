import type { Context, Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AccountRow, PanelSessionRow, SessionRow } from '../db/tables';
import { ApiError, E } from '../errors';
import { pickLang, type Lang } from '../http/pages';
import { ownForm } from '../http/webApp';
import type { Services } from '../services';
import { safeEqual } from '../util';
import { auditPage, codePage, customerPage, customersPage, overviewPage, paymentsPage, refusalPage, serversPage, signInPage, teamPage, teamsPage, type Frame } from './pages';
import { can, PANEL_SESSION_MS, PanelRefusal, type Operator } from './service';

const PANEL_COOKIE = 'labib_panel';
const LANG_COOKIE = 'labib_panel_lang';

export interface PanelMount {
  /** the signed-in web visitor (the account session's cookie), or null */
  webAuth(c: Context): Promise<{ account: AccountRow; session: SessionRow } | null>;
  clientIp(c: Context): string;
  /** counts a password's try; past the limits it throws `rate_limited` */
  passwordGate(c: Context, email: unknown): void;
  /** signs the browser in to this account (the web session's cookie) */
  startWeb(c: Context, account: AccountRow): Promise<unknown>;
}

/**
 * The operator panel's addresses, all under `/panel`. Three checks stand in front of every one of them, in this order,
 * each made here on the server against ids: an account session (`/panel/sign-in`, an email and a password), that account's email in
 * PANEL_OPERATORS, and a panel session opened with an authenticator code. Anyone who isn't an operator gets the same 404
 * as an address that doesn't exist; with PANEL_OPERATORS empty that is everyone.
 */
export function mountPanel(app: Hono<any>, s: Services, m: PanelMount): void {
  const { ctx, panel } = s;

  const langOf = (c: Context): Lang => {
    const q = c.req.query('lang');
    if (q === 'ar' || q === 'en') {
      setCookie(c, LANG_COOKIE, q, { httpOnly: true, secure: ctx.config.secureCookies, sameSite: 'Strict', path: '/panel', maxAge: 365 * 86_400 });
      return q;
    }
    return pickLang(c.req.header('accept-language'), getCookie(c, LANG_COOKIE));
  };
  /** the operator behind the request; a Response when there is none (sign in first), a 404 for everyone else */
  const operator = async (c: Context): Promise<Operator | Response> => {
    if (!panel.enabled) throw E.notFound();
    const auth = await m.webAuth(c);
    if (!auth) {
      if (c.req.method !== 'GET') throw E.unauthorized();
      return c.redirect(`/panel/sign-in?lang=${langOf(c)}`);
    }
    const op = panel.operatorOf(auth.account, auth.session);
    if (!op) throw E.notFound();
    return op;
  };
  const frame = (c: Context, op: Operator, lang: Lang): Frame => ({ lang, nonce: c.get('nonce') as string, email: op.email, role: op.role, csrf: panel.csrf(op) });
  const form = async (c: Context, op: Operator): Promise<Record<string, string>> => {
    const raw = await c.req.parseBody();
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw)) if (typeof v === 'string') out[k] = v;
    if (!safeEqual(out.csrf ?? '', panel.csrf(op))) throw new PanelRefusal('badForm', 403);
    return out;
  };

  type Page = (c: Context, x: { op: Operator; session: PanelSessionRow; f: Frame }) => Promise<Response> | Response;
  /** a page or an action behind all three checks; a refusal is said on a page, in the operator's language */
  const guarded = (h: Page) => async (c: Context): Promise<Response> => {
    const op = await operator(c);
    if (op instanceof Response) return op;
    const lang = langOf(c);
    const session = await panel.session(op, getCookie(c, PANEL_COOKIE));
    if (!session) {
      if (c.req.method !== 'GET') return c.redirect('/panel', 303);
      return c.html(codePage(lang, c.get('nonce') as string, { email: op.email, csrf: panel.csrf(op), enrolled: await panel.enrolled(op.email) }));
    }
    const f = frame(c, op, lang);
    try { return await h(c, { op, session, f }); } catch (e) {
      if (!(e instanceof PanelRefusal)) throw e;
      return c.html(refusalPage(f, e.key, c.req.method === 'POST' ? c.req.path.replace(/\/[^/]+$/, '') : '/panel'), e.status);
    }
  };

  // customers sign in without a password; an operator's stays, on a page of its own
  const firstStep = (c: Context, error?: 'signInWrong' | 'signInRate', status: 200 | 401 | 429 = 200) => {
    const lang = langOf(c);
    return c.html(signInPage(lang, c.get('nonce') as string, { adminUrl: `${ctx.config.webUrl}${lang === 'ar' ? '' : '/en'}/admin`, ...(error ? { error } : {}) }), status);
  };
  app.get('/panel/sign-in', (c) => { if (!panel.enabled) throw E.notFound(); return firstStep(c); });
  app.post('/panel/sign-in', async (c) => {
    if (!panel.enabled) throw E.notFound();
    if (!ownForm(c, new URL(ctx.config.publicUrl).origin)) throw new ApiError(403, 'invalid_request', 'This request isn’t from Labib’s own page.');
    const b = await c.req.parseBody();
    const text = (k: string, max: number): string => (typeof b[k] === 'string' ? (b[k] as string).slice(0, max) : '');
    try {
      m.passwordGate(c, text('email', 254));
      const account = await s.auth.signInPassword(text('email', 254), text('password', 1024));
      if (!panel.mayEnter(account)) return firstStep(c, 'signInWrong', 401);
      await m.startWeb(c, account);
      return c.redirect('/panel', 303);
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      return e.status === 429 ? firstStep(c, 'signInRate', 429) : firstStep(c, 'signInWrong', 401);
    }
  });

  app.post('/panel/verify', async (c) => {
    const op = await operator(c);
    if (op instanceof Response) return op;
    const lang = langOf(c);
    try {
      const b = await form(c, op);
      const { token } = await panel.verify(op, b.code ?? '', m.clientIp(c));
      setCookie(c, PANEL_COOKIE, token, { httpOnly: true, secure: ctx.config.secureCookies, sameSite: 'Strict', path: '/panel', maxAge: PANEL_SESSION_MS / 1000 });
      return c.redirect('/panel', 303);
    } catch (e) {
      if (!(e instanceof PanelRefusal)) throw e;
      return c.html(codePage(lang, c.get('nonce') as string, { email: op.email, csrf: panel.csrf(op), enrolled: await panel.enrolled(op.email), error: e.key }), e.status);
    }
  });
  app.post('/panel/sign-out', guarded(async (c, { op, session }) => {
    await form(c, op);
    await panel.signOut(op, session, m.clientIp(c));
    deleteCookie(c, PANEL_COOKIE, { path: '/panel' });
    return c.redirect('/panel', 303);
  }));

  app.get('/panel', guarded(async (c, { f }) => c.html(overviewPage(f, await panel.overview()))));
  app.get('/panel/customers', guarded(async (c, { f }) => {
    const q = (c.req.query('q') ?? '').slice(0, 120);
    return c.html(customersPage(f, await panel.customers(q), q));
  }));
  app.get('/panel/customers/:id', guarded(async (c, { op, f }) => {
    const d = await panel.customer(c.req.param('id') ?? '');
    if (!d) throw new PanelRefusal('noCustomer', 404);
    return c.html(customerPage(f, d, can(op.role, 'suspend')));
  }));
  const suspend = (to: boolean): Page => async (c, { op }) => {
    const id = c.req.param('id') ?? '';
    const b = await form(c, op);
    await panel.setSuspended(op, id, to, { reason: b.reason ?? '', confirm: b.confirm ?? '', ip: m.clientIp(c) });
    return c.redirect(`/panel/customers/${encodeURIComponent(id)}`, 303);
  };
  app.post('/panel/customers/:id/suspend', guarded(suspend(true)));
  app.post('/panel/customers/:id/unsuspend', guarded(suspend(false)));
  app.get('/panel/teams', guarded(async (c, { f }) => c.html(teamsPage(f, await panel.teams()))));
  app.get('/panel/teams/:id', guarded(async (c, { f }) => {
    const d = await panel.team(c.req.param('id') ?? '');
    if (!d) return c.html(refusalPage(f, 'notFound', '/panel/teams'), 404);
    return c.html(teamPage(f, d));
  }));
  app.get('/panel/payments', guarded(async (c, { f }) => {
    const before = Number(c.req.query('before'));
    return c.html(paymentsPage(f, await panel.payments(Number.isSafeInteger(before) && before > 0 ? before : undefined)));
  }));
  app.get('/panel/servers', guarded(async (c, { f }) => c.html(serversPage(f, await panel.hosts()))));
  app.get('/panel/audit', guarded(async (c, { f }) => c.html(auditPage(f, await panel.auditLog()))));
}

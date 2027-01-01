/**
 * The web version of Labib at `/app` (docs/HOME-DESIGN.md, "The web"): the desktop window built for a browser
 * (apps/desktop/vite.web.config.ts), its files, and its way into the API. The page shares this origin with the account
 * pages and the operators' panel and shows what agents made, so it has a strict policy of its own, and `/app/v1` takes
 * the session cookie only from the app's own requests and only for what the window asks.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Context, Hono } from 'hono';
import { compress } from 'hono/compress';
import { getCookie } from 'hono/cookie';
import { COMPUTERS_ROOT, CRANL_SANDBOX_ROOT } from '@labib/brand';
import type { Config } from '../config';
import { ApiError, E } from '../errors';
import { FAVICON_SVG, type Shown } from './look';
import { messagePage, tr } from './pages';

/** the header the app's own requests carry (web/webCore.ts): a form or a link from elsewhere can't send it */
export const APP_HEADER = 'x-labib-web';
export const APP_ASSETS = '/app/web/assets/';
/** the web session's cookie, as the sign-in pages set it */
export const webCookie = (secure: boolean): string => (secure ? '__Host-labib_web' : 'labib_web');

/**
 * The request is this site's own page's: it names this origin, or (a same-origin GET names none) the browser says it
 * is. A cloud computer's address is the same *site* (so SameSite cookies go with its requests), never the same origin.
 */
export function fromThisPage(c: Context, own: string): boolean {
  const origin = c.req.header('origin');
  if (origin !== undefined) return origin === own;
  return (c.req.method === 'GET' || c.req.method === 'HEAD') && c.req.header('sec-fetch-site') === 'same-origin';
}

/**
 * A form of one of this site's own pages. They send no referrer, so a browser names their origin `null` and says where
 * they are from in Sec-Fetch-Site; one that says neither (an old browser) is left to the cookie's SameSite, as before.
 */
export function ownForm(c: Context, own: string): boolean {
  const site = c.req.header('sec-fetch-site');
  if (site) return site === 'same-origin';
  const origin = c.req.header('origin');
  return !origin || origin === 'null' || origin === own;
}

/** what a sign-in of an app brought back, as the Labib app on this device takes it (deeplinks.ts `parseAppsLink`); what doesn't look like one is left out */
export function appsReturnLink(scheme: string, q: { code?: string; state?: string; error?: string }): { href: string; ok: boolean } {
  const state = q.state && /^[\w-]{8,200}$/.test(q.state) ? q.state : undefined;
  const code = q.code && q.code.length <= 2000 && /^[\w.~+/=-]+$/.test(q.code) ? q.code : undefined;
  const ok = !q.error && !!state && !!code;
  const back: Record<string, string> = ok ? { code: code!, state: state! } : { error: (q.error ?? '').replace(/[^\w.-]/g, '').slice(0, 60) || 'refused', ...(state ? { state } : {}) };
  return { href: `${scheme}://apps/signed-in?${new URLSearchParams(back)}`, ok };
}

/** what the window asks of `/v1` (web/webCore.ts). Nothing else is under `/app/v1`: not a computer's own calls, sync, a voice or a photo, or the sign-in routes (what is left of the minutes and photos, and buying more, are) */
const T = '(?:/teams/[^/]+)?';
const ASKS: Record<string, RegExp> = {
  GET: new RegExp(`^(/overview|/account|/(voice|photos)/allowance|/billing/catalog|/teams/[^/]+|${T}/computer(/(devices|notices|access-log|backups))?)$`),
  POST: new RegExp(`^(${T}/computer/(start|pair|devices/remove|desktop|export-start|repair)|/computer/delete|/billing/checkout|/(voice|photos)/checkout|${T}/billing/change-plan(/preview|/cancel)?|/teams/[^/]+/billing/start-again|/teams/[^/]+/(rename|logins|leave|invites|invites/[^/]+/(resend|revoke)|members/[^/]+/(role|remove))|/invites/(accept|decline)|/account/verify-email(/request)?|/jadawel/page)$`),
};

const TYPES: Record<string, string> = {
  js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp',
  woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', wasm: 'application/wasm', onnx: 'application/octet-stream',
  txt: 'text/plain; charset=utf-8', // the font's licence, beside it
};

/**
 * The page's policy. `'wasm-unsafe-eval'`: code highlighting and voice are WebAssembly (no `'unsafe-eval'`). Inline
 * styles: the window positions and animates with them. `blob:` and `data:` are files the window already holds. The
 * only other places it talks to are the cloud computers, and GitHub for a skill's text (as the desktop window does).
 */
function policy(config: Config): string {
  const computers = [COMPUTERS_ROOT, ...(config.COMPUTE_PROVIDER === 'cranl' ? [CRANL_SANDBOX_ROOT] : [])].flatMap((root) => [`https://*.${root}`, `wss://*.${root}`]);
  return [
    "default-src 'none'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://logos.composio.dev https://*.composio.dev https://cdn.jsdelivr.net https://*.googleusercontent.com",
    "font-src 'self' data:",
    "media-src 'self' data: blob:",
    "worker-src 'self' blob:",
    `connect-src 'self' blob: data: ${computers.join(' ')} https://raw.githubusercontent.com`,
    // a PDF the person opens, and an agent's page from the person's own cloud computer: another origin than this site's,
    // in a sandboxed frame, with a policy of its own that keeps it off the network (the core's pageDocument.ts)
    `frame-src blob: ${computers.filter((c) => c.startsWith('https:')).join(' ')}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/** `cookie`: the name of the web session's */
export function mountWebApp(app: Hono<any>, config: Config, cookie: string, shown: (c: Context<any>) => Shown): void {
  const dir = config.webAppDir;
  const own = new URL(config.publicUrl).origin;
  const csp = policy(config);

  const page = async (c: Context) => {
    const html = await readFile(join(dir, 'web.html'), 'utf8').catch(() => null);
    if (html === null) {
      const at = shown(c), l = at.lang;
      return c.html(messagePage(at, { title: tr('webMissingTitle', l), text: tr('webMissing', l), eyes: 'closed', link: { href: `${config.webUrl}${l === 'ar' ? '' : '/en'}/download`, label: tr('webDownload', l) } }), 503);
    }
    c.set('ownHeaders', true);
    return c.html(html, 200, { 'content-security-policy': csp, 'cache-control': 'no-cache' });
  };
  for (const path of ['/app', '/app/', '/app/imessage/signed-in', '/app/apps/signed-in']) app.get(path, page);
  app.get('/app/favicon.svg', (c) => { c.set('ownHeaders', true); return c.body(FAVICON_SVG, 200, { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=86400' }); });
  app.get(`${APP_ASSETS}:file`, compress(), async (c: Context<any>) => {
    // one file name, never a path (a decoded %2F or `..` is refused); the names carry their content's hash
    const file = c.req.param('file') ?? '';
    const type = /^\w[\w.-]*$/.test(file) ? TYPES[file.slice(file.lastIndexOf('.') + 1)] : undefined;
    const bytes = type ? await readFile(join(dir, 'web', 'assets', file)).catch(() => null) : null;
    if (!bytes) return c.notFound();
    c.set('ownHeaders', true);
    return c.body(new Uint8Array(bytes), 200, { 'content-type': type!, 'cache-control': 'public, max-age=31536000, immutable' });
  });

  // the API for the app: the same routes as /v1 (mounted beside it in app.ts), the cookie's session in place of a token
  app.use('/app/v1/*', async (c, next) => {
    const path = c.req.path.slice('/app/v1'.length);
    if (!ASKS[c.req.method]?.test(path)) throw E.notFound();
    if (c.req.header(APP_HEADER) !== '1' || !fromThisPage(c, own)) throw new ApiError(403, 'invalid_request', 'This request isn’t from Labib’s web page.');
    const token = getCookie(c, cookie);
    if (!token) throw E.unauthorized();
    c.set('webToken', token);
    await next();
  });
}

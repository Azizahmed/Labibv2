import type { Context, Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { E } from '../errors';
import type { Lang } from '../http/pages';
import type { Services } from '../services';
import { adminPage } from './service';

/** what the old panel remembered its language in (a year at most) */
const LANG_COOKIE = 'labib_panel_lang';

/**
 * The operators' panel is on the website (`<WEB_URL>/admin/`, `/en/admin/`) and talks to `/v1/admin/*` (api.ts). It was
 * pages of this server's once, at `/panel`: every address under it leads there now. The two addresses it can lead to are
 * made from WEB_URL alone, so nothing in a request changes where it goes. A form still open in an old tab gets a 303,
 * which the browser follows without what was typed. With PANEL_OPERATORS empty there is no panel and this is a 404.
 */
export function mountOldPanel(app: Hono<any>, s: Services, m: { /** the language of our own pages for this browser */ lang(c: Context): Lang }): void {
  const go = (c: Context): Response => {
    if (!s.panel.enabled) throw E.notFound();
    const q = c.req.query('lang'), kept = getCookie(c, LANG_COOKIE);
    const lang = q === 'ar' || q === 'en' ? q : kept === 'ar' || kept === 'en' ? kept : m.lang(c);
    return c.redirect(adminPage(s.ctx.config.webUrl, lang), c.req.method === 'GET' || c.req.method === 'HEAD' ? 302 : 303);
  };
  app.all('/panel', go);
  app.all('/panel/*', go);
}

/**
 * A shared page as a visitor's browser gets it, and the headers that keep it apart from the computer it is served by.
 *
 * The page is the bot's own HTML (its pictures already built in by `show_page`), with the chat's look put in front of
 * it (the same theme variables the bot wrote it against, light or dark as the visitor's system is). It is served from
 * the computer's own name (`<id>.c.labib.bot`), so the policy is what isolates it:
 *  - `sandbox allow-scripts allow-popups`: the page runs in an opaque origin, never the computer's, so it reads no
 *    cookie or storage of that name and its requests to it are cross-origin (and refused, as below); a tab it opens
 *    stays in the same sandbox;
 *  - `default-src 'none'`: no fetch, socket, frame, image, font or style from anywhere, its inline code and data: alone,
 *    so it reaches neither the computer's API nor any other site in the background;
 *  - `frame-ancestors 'none'`, `form-action 'none'`, `base-uri 'none'`: nobody frames it, it posts nothing, no base;
 *  - noindex (a header and a meta), no referrer, no caching, no sniffing, no powerful features.
 * What the policy can't stop: the page's own script may still navigate it, or a tab it opens, to another site, and so
 * carry what is on the page (or what the visitor types into it) away in that address. The person allowed this page as
 * the bot wrote it; serving shared pages from a domain of their own, apart from the computer's, is the stronger fix.
 */

import { LABIB_ACCENT, LABIB_TOKENS, SITE } from '@labib/brand';
import { LOCKED, MADE_WITH, type ShareLang } from './strings';

export const PUBLIC_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'media-src data: blob:',
  'font-src data:',
  "connect-src 'none'",
  "frame-src 'none'",
  "worker-src 'none'",
  "manifest-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  // links the page carries open in a tab of their own (a link to the page's own sources, a map), in the same sandbox
  'sandbox allow-scripts allow-popups',
].join('; ');

/** every answer of the public route carries these, the page's and its "not available" alike */
export const PUBLIC_HEADERS: Readonly<Record<string, string>> = {
  'content-type': 'text/html; charset=utf-8',
  'content-security-policy': PUBLIC_CSP,
  'x-robots-tag': 'noindex, nofollow, noarchive, nosnippet',
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'permissions-policy': 'accelerometer=(), camera=(), display-capture=(), geolocation=(), gyroscope=(), microphone=(), payment=(), usb=(), clipboard-read=(), clipboard-write=()',
};

// `--accent` carries white words in both looks, as the app's own page look does (apps/desktop core/pageDocument.ts); links
// are words on the page itself, so in dark they take the lighter `--link`.
const THEME_LIGHT = '--fg:#1c1c1c;--muted:rgba(28,28,28,.6);--bg:#ffffff;--surface:rgba(28,28,28,.04);--surface-2:rgba(28,28,28,.07);--border:rgba(28,28,28,.1);'
  + `--accent:${LABIB_ACCENT.light};--link:${LABIB_ACCENT.light};`
  + '--c1:#C88840;--c2:#2e8eff;--c3:#3f9f1f;--c4:#B06030;--c5:#8a5cf6;--c6:#e0457b;color-scheme:light;';
const THEME_DARK = `--bg:${LABIB_TOKENS.dark.surface};--accent:#74726b;--link:${LABIB_ACCENT.dark};`
  + '--fg:#eceae2;--muted:rgba(236,234,226,.62);--surface:rgba(236,234,226,.05);--surface-2:rgba(236,234,226,.09);--border:rgba(236,234,226,.12);'
  + '--c1:#E8B868;--c2:#4c9dff;--c3:#90c85b;--c4:#f58056;--c5:#b48cff;--c6:#ff6f91;color-scheme:dark;';
const FONT = '"IBM Plex Sans Arabic",-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif';

/** the look a page starts from (element selectors only and first in the head: the page's own styles win) */
export const BASE = [
  `:root{${THEME_LIGHT}--font:${FONT};--mono:"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;--radius:12px;--radius-sm:8px;}`,
  `@media (prefers-color-scheme:dark){:root{${THEME_DARK}}}`,
  'html{background:var(--bg);}',
  'body{margin:0 auto;max-width:960px;padding:24px 16px;background:var(--bg);color:var(--fg);font:15px/1.55 var(--font);-webkit-font-smoothing:antialiased;}',
  'a{color:var(--link);}',
  'h1,h2,h3,h4{margin:0 0 .45em;font-weight:600;line-height:1.25;}',
  'h1{font-size:22px;}h2{font-size:17px;}h3,h4{font-size:15px;}',
  'p{margin:0 0 .75em;}',
  'table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums;}',
  'th{text-align:start;font-weight:500;font-size:13px;color:var(--muted);padding:6px 10px;border-bottom:1px solid var(--border);}',
  'td{padding:7px 10px;border-bottom:1px solid var(--border);}',
  'button,input,select,textarea{font:inherit;color:inherit;}',
  'code,pre,kbd{font-family:var(--mono);font-size:13px;}',
  'img,svg,canvas,video{max-width:100%;}',
].join('');

/** the site the footer links to: Arabic at its root, English under /en/ (labib/site) */
export const siteFor = (lang: ShareLang): string => `${SITE.web}/${lang === 'en' ? 'en/' : ''}`;

/**
 * "Made with Labib" / «صُنع بلبيب», small and quiet after the page's content (in the flow, so it never covers it), in the
 * language the page was shared in and that language's direction, its look inline so the page's own styles leave it be.
 * A plain link that opens in a tab of its own: nothing loads from anywhere, so the policy stays as strict.
 */
export function footerHtml(lang: ShareLang): string {
  return `<footer data-labib-made dir="${lang === 'ar' ? 'rtl' : 'ltr'}" lang="${lang}" style="all:initial;display:block;margin-block:40px 0;padding-block:12px 0;border-block-start:1px solid var(--border);text-align:center;font:12px/1.5 var(--font);color:var(--muted);">`
    + `<a href="${escapeHtml(siteFor(lang))}" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:none;font:inherit;">${escapeHtml(MADE_WITH[lang])}</a></footer>`;
}

export const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** an element's opening tag by its exact name (`<head>` and `<head lang>`, never `<header>`) */
const HEAD_OPEN = /<head(\s[^>]*)?>/i;
const HTML_OPEN = /<html(\s[^>]*)?>/i;

const PREVIEW_MAX = 80;
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
/** what a reader never reads as the page's words: code, styles, templates, pictures, comments */
const unread = (html: string): string => html
  .replace(/<!--[\s\S]*?-->/g, ' ')
  .replace(/<(script|style|template|svg|noscript)[\s>][\s\S]*?<\/\1\s*>/gi, ' ');
const plainText = (html: string): string => unread(html)
  .replace(/<[^>]*>/g, ' ')
  .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return String.fromCodePoint(n); } catch { return ' '; } }
    return ENTITIES[e.toLowerCase()] ?? m;
  })
  // no direction marks or controls of the page's own inside the card's sentence
  .replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

/**
 * How the page begins, for the card that asks to share it: its first heading (h1 to h3), else its <title>, else its
 * first words; at most 80 characters. Empty when it has no text at all.
 */
export function pagePreview(page: string): string {
  const html = unread(page);
  const heading = /<h[1-3](?:\s[^>]*)?>([\s\S]*?)<\/h[1-3]\s*>/i.exec(html)?.[1];
  const title = /<title(?:\s[^>]*)?>([\s\S]*?)<\/title\s*>/i.exec(html)?.[1];
  const body = /<body(?:\s[^>]*)?>([\s\S]*)$/i.exec(html)?.[1] ?? html.replace(/<head(\s[^>]*)?>[\s\S]*?<\/head\s*>/i, ' ');
  const text = [heading, title, body].map((x) => (x ? plainText(x) : '')).find(Boolean) ?? '';
  return text.length > PREVIEW_MAX ? `${text.slice(0, PREVIEW_MAX - 1).trimEnd()}…` : text;
}

/** the bot's page with the look and the noindex in its head, the share's title when the page has none, and the footer */
export function publicDocument(html: string, title: string, lang: ShareLang = 'en'): string {
  const head = '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<meta name="robots" content="noindex, nofollow, noarchive"><meta name="referrer" content="no-referrer">'
    + (/<title[\s>]/i.test(html) ? '' : `<title>${escapeHtml(title)}</title>`)
    + `<style>${BASE}</style>`;
  const footer = footerHtml(lang);
  // the footer at the end of the body (before its last </body>, or after everything when the page has none)
  const close = html.search(/<\/body\s*>(?![\s\S]*<\/body\s*>)/i);
  const withFooter = close >= 0 ? html.slice(0, close) + footer + html.slice(close) : html + footer;
  if (HEAD_OPEN.test(withFooter)) return withFooter.replace(HEAD_OPEN, (m) => m + head);
  if (HTML_OPEN.test(withFooter)) return withFooter.replace(HTML_OPEN, (m) => `${m}<head>${head}</head>`);
  return `<!doctype html><html><head>${head}</head><body>${withFooter}</body></html>`;
}

/**
 * The page a protected link shows first. Labib writes it, so it needs no sandbox, and has no script: only its own form,
 * which posts the password to the link itself.
 */
export const LOCKED_CSP = ["default-src 'none'", "style-src 'unsafe-inline'", "form-action 'self'", "base-uri 'none'", "frame-ancestors 'none'"].join('; ');
export const LOCKED_HEADERS: Readonly<Record<string, string>> = { ...PUBLIC_HEADERS, 'content-security-policy': LOCKED_CSP };

const LOCKED_STYLE = [
  'body{max-width:380px;padding-block:14vh 24px;}',
  'h1{font-size:19px;margin:0;}',
  'h1+h1{font-size:15px;color:var(--muted);font-weight:500;margin-block:4px 0;}',
  'form{margin-block:22px 0;display:grid;gap:12px;}',
  'label{display:flex;justify-content:space-between;gap:12px;font-size:14px;color:var(--muted);}',
  'input{box-sizing:border-box;width:100%;height:46px;padding:0 14px;border:1px solid var(--border);border-radius:12px;background:var(--surface);color:var(--fg);font-size:16px;}',
  'input:focus-visible,button:focus-visible{outline:2px solid var(--link);outline-offset:2px;}',
  'button{height:46px;border:0;border-radius:12px;background:var(--fg);color:var(--bg);font-weight:600;cursor:pointer;}',
  '.how{font-size:13px;color:var(--muted);margin:0;}',
  '.wrong{margin:0;font-size:14px;color:var(--bad);}',
  ':root{--bad:#b3261e;}@media (prefers-color-scheme:dark){:root{--bad:#f27d76;}}',
].join('');

/** asks for the password, in both languages (Arabic first); `wrong`: the last one wasn't it */
export function lockedDocument(wrong = false): string {
  const { ar, en } = LOCKED;
  const both = (a: string, e: string) => `<span dir="rtl" lang="ar">${escapeHtml(a)}</span> · <span dir="ltr" lang="en">${escapeHtml(e)}</span>`;
  return '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + `<meta name="robots" content="noindex, nofollow"><title>${escapeHtml(LOCKED.title)}</title><style>${BASE}${LOCKED_STYLE}</style></head><body>`
    + `<h1>${escapeHtml(ar.ask)}</h1><h1 dir="ltr" lang="en">${escapeHtml(en.ask)}</h1>`
    + '<form method="post">'
    + `<label for="password"><span>${escapeHtml(ar.field)}</span><span dir="ltr" lang="en">${escapeHtml(en.field)}</span></label>`
    + `<input id="password" name="password" type="password" dir="auto" required autofocus autocomplete="off"${wrong ? ' aria-invalid="true" aria-describedby="wrong"' : ''}>`
    + (wrong ? `<p id="wrong" class="wrong" role="alert">${both(ar.wrong, en.wrong)}</p>` : '')
    + `<button type="submit">${both(ar.open, en.open)}</button>`
    + `<p class="how">${escapeHtml(ar.how)}</p><p class="how" dir="ltr" lang="en">${escapeHtml(en.how)}</p></form></body></html>`;
}

/** a short page in both languages (Arabic first), for "not available" and "too many requests" */
export function messageDocument(m: { title: string; en: string; ar: string }): string {
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + `<meta name="robots" content="noindex, nofollow"><title>${escapeHtml(m.title)}</title><style>${BASE}body{padding-block:15vh;text-align:center;}p{color:var(--muted);}</style></head>`
    + `<body><p dir="rtl" lang="ar">${escapeHtml(m.ar)}</p><p dir="ltr" lang="en">${escapeHtml(m.en)}</p></body></html>`;
}

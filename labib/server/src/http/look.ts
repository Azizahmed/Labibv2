/**
 * What every page a browser gets from this server looks like: one card on the page, Labib's face looking over its edge,
 * the other language above it, the terms and support below. Colours, the face and the font are @labib/brand's
 * (webLook.ts, mark.ts, mark.css); the pages' words are in pages.ts and deletion.ts. No framework, nothing from another
 * site, no inline handler or `style=` (the policy in app.ts refuses them): one style, at most one script, both by nonce.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Hono } from 'hono';
import { WEB_FONT, WEB_TITLE, markArt, webFontCss, webTitleCss, webVars, type MarkEyes } from '@labib/brand';

export type Lang = 'ar' | 'en';
export const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
/** a value inside a page's script */
export const js = (v: unknown): string => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');

/** the request's own part of a page */
export interface Shown {
  lang: Lang;
  nonce: string;
  /** this page in the other language; none for an answer that has no address of its own */
  other?: string;
  /** the website, for the terms, the plans and the download */
  webUrl: string;
  support: string;
}

const asset = createRequire(import.meta.url).resolve;
const MARK_CSS = readFileSync(asset('@labib/brand/mark.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ');

/* the fonts' files, at addresses that carry their content's hash: a browser keeps them for good */
const FONTS: ReadonlyMap<string, Uint8Array<ArrayBuffer>> = new Map([...WEB_FONT.files.map((f) => f.file), WEB_TITLE.file].map((file) => {
  const bytes = new Uint8Array(readFileSync(asset(`@labib/brand/assets/fonts/${file}`)));
  return [`${createHash('sha256').update(bytes).digest('hex').slice(0, 12)}-${file}`, bytes] as const;
}));
const fontUrl = (file: string): string => `/fonts/${[...FONTS.keys()].find((k) => k.endsWith(`-${file}`))!}`;
export function mountFonts(app: Hono<any>): void {
  app.get('/fonts/:file', (c) => {
    const bytes = FONTS.get(c.req.param('file'));
    if (!bytes) return c.notFound();
    c.set('ownHeaders', true);
    return c.body(bytes, 200, { 'content-type': 'font/woff2', 'cache-control': 'public, max-age=31536000, immutable' });
  });
}

/** fetched with the page, so a title is not first drawn in another font */
const TITLE_FIRST = `<link rel="preload" as="font" type="font/woff2" href="${fontUrl(WEB_TITLE.file)}" crossorigin>`;

const CSS = `${webFontCss(fontUrl)}${webTitleCss(fontUrl)}
:root{${webVars('light')}}@media (prefers-color-scheme:dark){:root{${webVars('dark')}}}
*{box-sizing:border-box}[hidden]{display:none!important}
body{margin:0;min-height:100vh;min-height:100svh;display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:auto 1fr auto;background:var(--page);color:var(--ink);font:400 17px/1.65 ${WEB_FONT.stack};-webkit-font-smoothing:antialiased;-webkit-text-size-adjust:100%}
h1,h2,p,dl,dd,ul{margin:0;padding:0}h1,h2,.bar b{font-family:${WEB_TITLE.stack};font-weight:700}h1{font-weight:700;font-size:clamp(25px,5vw,31px);line-height:1.3;text-wrap:balance}h1:focus{outline:0}h2{font-size:19px;line-height:1.4}p{text-wrap:pretty;overflow-wrap:anywhere}:lang(en) h1{letter-spacing:-.015em}
a{color:var(--deep);text-underline-offset:.25em;text-decoration-thickness:1px}button,input{font:inherit;color:inherit}button{cursor:pointer}:focus-visible{outline:2px solid var(--deep);outline-offset:3px;border-radius:6px}
.bar{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:74px;padding:14px clamp(16px,4vw,40px)}.bar a{color:var(--ink);text-decoration:none;padding:9px 0}.bar b{font-size:21px}.bar a:hover{text-decoration:underline}
.end{display:flex;flex-wrap:wrap;justify-content:center;gap:0 24px;padding:18px 16px 24px;font-size:14.5px}.end a{color:var(--muted);text-decoration:none;padding:10px 0}.end a:hover{text-decoration:underline}
main{display:grid;grid-template-columns:minmax(0,440px);justify-content:center;align-content:center;padding:12px 16px 32px}
.top{display:flex;justify-content:center;align-items:flex-end;height:118px;overflow:hidden;margin-bottom:-1px}.top .mark{margin-bottom:-34px}
.sheet{position:relative;padding:clamp(24px,5vw,36px);border:1px solid var(--line);border-radius:14px;background:var(--raised)}
.sheet,.sheet form,.sheet section,.stack{display:grid;grid-template-columns:minmax(0,1fr);gap:18px}.sheet form,.head{gap:14px}.head{display:grid;gap:8px}.hint{font-size:14.5px;color:var(--muted)}.hint:empty{display:none}
.btn{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:50px;padding:10px 20px;border:1px solid var(--line-2);border-radius:8px;background:transparent;color:var(--ink);font-weight:700;font-size:16px;line-height:1.4;text-decoration:none;text-align:center;transition:transform 80ms,box-shadow 80ms,background-color .15s}.btn:hover{background:var(--sunken)}
.btn.main{border-color:transparent;background:var(--moss);color:var(--on-moss);box-shadow:4px 4px 0 var(--block)}.btn.main:hover{background:color-mix(in srgb,var(--moss) 88%,var(--raised))}.btn.main:active,.btn.google:active{transform:translate(4px,4px);box-shadow:none}
.btn.google{border-color:#747775;background:#fff;color:#1f1f1f;box-shadow:4px 4px 0 var(--block)}.btn.google:hover{background:#f0f1f2}.btn.no{border-color:transparent;background:var(--danger-soft);color:var(--danger)}.btn[disabled]{opacity:.7;cursor:default;transform:none}
.quiet{justify-self:start;padding:9px 0;border:0;background:none;color:var(--deep);font-weight:700;font-size:15px;text-align:start;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:.25em}.quiet[disabled]{color:var(--muted);font-weight:400;text-decoration:none;cursor:default}.row{display:flex;flex-wrap:wrap;gap:0 22px}
.or{display:grid;grid-template-columns:1fr auto 1fr;gap:14px;align-items:center;color:var(--muted);font-size:14.5px}.or::before,.or::after{content:"";height:1px;background:var(--line)}
label{font-weight:700;font-size:15.5px}.field{display:grid;grid-template-columns:minmax(0,1fr);gap:7px}input{width:100%;min-height:50px;padding:10px 14px;border:1px solid var(--line-2);border-radius:8px;background:var(--page);font-size:17px}input:focus{outline:2px solid var(--deep);outline-offset:1px}input::placeholder{color:var(--muted);opacity:1}[aria-invalid=true]{border-color:var(--danger)}
input.code{font-weight:700;font-size:24px;text-align:center;font-variant-numeric:tabular-nums}
.slots{position:relative;direction:ltr}.slots>span{display:none;position:absolute;inset:0;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px}.slots i{display:grid;place-items:center;border:1px solid var(--line-2);border-radius:8px;background:var(--page);font-style:normal;font-weight:700;font-size:26px;line-height:1}
.slots.on>span{display:grid}.slots.on input{position:relative;height:60px;padding:0;border-color:transparent;background:none;color:transparent;caret-color:transparent}.slots.on input:focus{outline:0}.slots.on input::selection{background:none}.slots:focus-within i.at{outline:2px solid var(--deep);outline-offset:1px}.slots.bad i{border-color:var(--danger)}
.err,.ok{display:flex;gap:10px;align-items:flex-start;padding:11px 14px;border-radius:8px;font-size:15.5px;line-height:1.55}.err{background:var(--danger-soft);color:var(--danger)}.ok{background:var(--ok-soft);color:var(--ok)}.err svg,.ok svg{flex:none;margin-top:3px}.err a{color:inherit}
dl{display:grid;grid-template-columns:auto minmax(0,1fr);border-top:1px solid var(--line)}dt,dd{padding:11px 0;border-bottom:1px solid var(--line)}dt{color:var(--muted);padding-inline-end:24px}dd{overflow-wrap:anywhere}dd small{display:block;color:var(--muted);font-size:14.5px}dd s{color:var(--muted)}
.chip{display:inline-block;padding:1px 11px;border-radius:99px;background:var(--ok-soft);color:var(--ok);font-size:14.5px;font-weight:700}.chip.warn{background:var(--warn-soft);color:var(--warn)}
.big{font-weight:700;font-size:clamp(25px,8vw,34px);line-height:1.3;text-align:center;font-variant-numeric:tabular-nums;letter-spacing:.05em;padding:14px 8px;border-radius:8px;background:var(--sunken)}
.apart{padding-top:20px;border-top:1px solid var(--line)}
${MARK_CSS}
@media (max-width:480px){main{align-content:start;padding-top:0}.top{height:98px}.top .mark{width:124px;margin-bottom:-30px}.bar{min-height:62px;padding-block:8px}.sheet{padding:24px 20px}.slots>span{gap:7px}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{transition:none!important;animation:none!important}}`;

/** the tab's icon: the mark, turned over by itself in a dark browser; inlined in these pages (`img-src data:`) */
export const FAVICON_SVG = readFileSync(asset('@labib/brand/assets/icons/favicon.svg'), 'utf8').trim();
const FAVICON = `data:image/svg+xml,${encodeURIComponent(FAVICON_SVG)}`;

const line = (d: string): string => `<path d="${d}" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"/>`;
const icon = (inner: string): string => `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" aria-hidden="true" focusable="false">${inner}</svg>`;
const ALERT = icon(`${line('M12 3.5 21.5 20.5h-19z')}${line('M12 10v4')}${line('M12 17.2v.1')}`);
const CHECK = icon(line('M5 14l3.5 3.5L19 6.5'));
export const GOOGLE_G = '<svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true" focusable="false"><path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z"/><path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18Z"/><path fill="#FBBC05" d="M3.97 10.72a5.41 5.41 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3.01-2.33Z"/><path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.59A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58Z"/></svg>';

/** what went wrong, said at once by a screen reader; with an `id` it waits, hidden, for the page's script (`say`) */
export const errorBox = (text: string, id = ''): string => `<p class="err" role="alert"${id ? ` id="${id}"` : ''}${text ? '' : ' hidden'}>${ALERT}<span>${esc(text)}</span></p>`;
export const okBox = (text: string, id = ''): string => `<p class="ok" role="status"${id ? ` id="${id}"` : ''}${text ? '' : ' hidden'}>${CHECK}<span>${esc(text)}</span></p>`;
export const linkButton = (href: string, label: string, cls = 'main', id = ''): string => `<a class="btn${cls ? ` ${cls}` : ''}"${id ? ` id="${id}"` : ''} href="${esc(href)}">${esc(label)}</a>`;
export const mailLink = (address: string): string => `<a href="mailto:${esc(address)}"><bdi dir="ltr">${esc(address)}</bdi></a>`;
/** a sentence with `{name}` parts: the words are escaped here, `parts` are markup */
export const fill = (text: string, parts: Record<string, string>): string => text.split(/(\{\w+\})/).map((p) => { const m = /^\{(\w+)\}$/.exec(p); return m && m[1]! in parts ? parts[m[1]!]! : esc(p); }).join('');

/**
 * The field of a six-digit code: one ordinary input, so paste, a phone's autofill and a screen reader work as anywhere;
 * the script (CODE_JS) draws six boxes under it. Without the script it is a plain field.
 */
export const codeField = (label: string, describedBy = ''): string => `<div class="field"><label for="code">${esc(label)}</label><div class="slots"><span aria-hidden="true">${'<i></i>'.repeat(6)}</span><input class="code" id="code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="12" required dir="ltr"${describedBy ? ` aria-describedby="${describedBy}"` : ''}></div></div>`;
export const CODE_JS = `document.querySelectorAll('.slots').forEach(s=>{const n=s.querySelector('input'),b=s.querySelectorAll('i');const d=()=>{n.value=n.value.replace(/[\\u0660-\\u0669]/g,c=>c.charCodeAt(0)-1632).replace(/[\\u06f0-\\u06f9]/g,c=>c.charCodeAt(0)-1776).replace(/\\D/g,'').slice(0,6);b.forEach((x,i)=>{x.textContent=n.value[i]||'';x.className=i===Math.min(n.value.length,5)?'at':''});s.classList.remove('bad');n.removeAttribute('aria-invalid')};n.addEventListener('input',d);s.classList.add('on');d()});`;

const WORDS = {
  brand: { ar: 'لبيب', en: 'Labib' },
  terms: { ar: 'الشروط', en: 'Terms' },
  privacy: { ar: 'الخصوصية', en: 'Privacy' },
} as const;

export interface PageParts { title: string; body: string; script?: string; /** the face over the card */ eyes?: MarkEyes }
export function layout(at: Shown, p: PageParts): string {
  const { lang } = at;
  const o = lang === 'ar' ? 'en' : 'ar';
  const site = `${at.webUrl}${lang === 'ar' ? '' : '/en'}`;
  const brand = WORDS.brand[lang];
  return `<!doctype html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><meta name="color-scheme" content="light dark"><title>${esc(p.title === brand ? brand : `${p.title} · ${brand}`)}</title><link rel="icon" type="image/svg+xml" href="${FAVICON}">${TITLE_FIRST}<style nonce="${at.nonce}">${CSS}</style></head>
<body><header class="bar"><b>${brand}</b>${at.other ? `<a href="${esc(at.other)}" lang="${o}" hreflang="${o}">${o === 'ar' ? 'العربية' : 'English'}</a>` : ''}</header>
<main><div class="top">${markArt('labib', p.eyes ?? 'open', 'face')}</div><div class="sheet">${p.body}</div></main>
<footer class="end"><a href="${esc(`${site}/legal/terms`)}">${WORDS.terms[lang]}</a><a href="${esc(`${site}/legal/privacy`)}">${WORDS.privacy[lang]}</a>${mailLink(at.support)}</footer>${p.script ? `<script nonce="${at.nonce}">${p.script}</script>` : ''}</body></html>`;
}

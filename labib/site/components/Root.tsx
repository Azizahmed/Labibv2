/**
 * The document of one language: Arabic is right to left, English left to right. Each language is its own root layout
 * (app/(ar) and app/(en)), so the static HTML carries the right `lang` and `dir` before any script runs.
 */
import { preload } from 'react-dom';
import { webVars } from '@labib/brand';
import '../../packages/avatar/src/avatar.css';
import '../../packages/brand/src/mark.css';
import '@/app/site.css';
import '@/app/pages.css';
import '@/app/account.css';
import { siteVars } from '@/lib/palette';
import type { Lang } from '@/lib/strings';

const at = (file: string) => `/brand/${file}`;
/**
 * Thmanyah, the app's own font (the owner, 2026-12-27). Titles: Serif Display, drawn small, so a tenth larger. The rest: Serif
 * Text. Its licence asks for Thmanyah's written yes before a website serves the files; the owner asked them, was told yes by
 * phone, and chose to publish while the written answer is on its way. If it is refused, revert the commit that added this.
 */
const FONTS = ([['Labib Head', 'serifdisplay', '110%', [['Medium', 500], ['Bold', 700], ['Black', 900]]], ['Labib Text', 'seriftext', '100%', [['Regular', 400], ['Medium', 500], ['Bold', 700]]]] as const)
  .flatMap(([family, cut, size, weights]) => weights.map(([name, weight]) => `@font-face{font-family:"${family}";font-weight:${weight};size-adjust:${size};font-style:normal;font-display:swap;src:url("${at(`thmanyah${cut}-${name}.woff2`)}") format("woff2")}`)).join('');
const STACK = '"Labib Text", "Segoe UI", Tahoma, system-ui, serif';

/**
 * The fonts and the colours. A page with `data-look='auto'` is dark when the device is, unless the reader chose otherwise
 * with the header's button (`data-theme` on the document, kept in this browser). `.kit-look`: a piece of the app, in the
 * app's own colours.
 */
const THEMES = (() => {
  const page = (theme: 'light' | 'dark') => `${webVars(theme)};${siteVars[theme]}`;
  const dark = (when: string) => `:root${when}:has([data-look='auto']){${page('dark')}}:root${when}:has([data-look='auto']) .kit-look{${webVars('dark')};--ink-2:#d6d5c6;--card:var(--raised)}`;
  return `:root{${page('light')};--font:${STACK};--head:"Labib Head",${STACK}}.kit-look{${webVars('light')};--ink-2:#3d453a;--card:var(--raised)}@media (prefers-color-scheme:dark){${dark(":not([data-theme='light'])")}}${dark("[data-theme='dark']")}`;
})();

/** before the first paint, so a chosen look never flashes the other one */
const CHOSEN = `try{var t=localStorage.getItem('labib:look');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}`;

/** what the site's `<head>` needs before anything shows */
export function LookHead() {
  for (const file of ['thmanyahseriftext-Regular.woff2', 'thmanyahserifdisplay-Bold.woff2']) preload(at(file), { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' });
  return (
    <head>
      <style dangerouslySetInnerHTML={{ __html: FONTS + THEMES }} />
      <script dangerouslySetInnerHTML={{ __html: CHOSEN }} />
      <noscript><style>{'.needs-js{display:none!important}'}</style></noscript>
    </head>
  );
}

export function Root({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  return (
    <html lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'} suppressHydrationWarning>
      <LookHead />
      <body>{children}</body>
    </html>
  );
}

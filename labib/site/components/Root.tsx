/**
 * The document of one language: Arabic is right to left, English left to right. Each language is its own root layout
 * (app/(ar) and app/(en)), so the static HTML carries the right `lang` and `dir` before any script runs.
 */
import { preload } from 'react-dom';
import { WEB_FONT, webFontCss, webVars } from '@labib/brand';
import '../../packages/avatar/src/avatar.css';
import '../../packages/brand/src/mark.css';
import '@/app/site.css';
import '@/app/pages.css';
import '@/app/account.css';
import { siteVars } from '@/lib/palette';
import type { Lang } from '@/lib/strings';

const at = (file: string) => `/brand/${file}`;
/** headings: Alexandria (Open Font License, fonts/Alexandria-OFL.txt), every weight in one file for each script */
const HEAD_FONT = ([['arabic', 'U+0600-06FF,U+0750-077F,U+0870-088E,U+0890-0891,U+0897-08E1,U+08E3-08FF,U+200C-200E,U+2010-2011,U+204F,U+2E41,U+FB50-FDFF,U+FE70-FE74,U+FE76-FEFC'], ['latin', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-200B,U+2012-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD']] as const)
  .map(([script, range]) => `@font-face{font-family:"Labib Head";font-weight:100 900;font-style:normal;font-display:swap;src:url("${at(`Alexandria-${script}.woff2`)}") format("woff2");unicode-range:${range}}`).join('');

/**
 * The fonts and the colours. A page with `data-look='auto'` is dark when the device is, unless the reader chose otherwise
 * with the header's button (`data-theme` on the document, kept in this browser). `.kit-look`: a piece of the app, in the
 * app's own colours.
 */
const THEMES = (() => {
  const page = (theme: 'light' | 'dark') => `${webVars(theme)};${siteVars[theme]}`;
  const dark = (when: string) => `:root${when}:has([data-look='auto']){${page('dark')}}:root${when}:has([data-look='auto']) .kit-look{${webVars('dark')};--ink-2:#d6d5c6;--card:var(--raised)}`;
  return `:root{${page('light')};--font:${WEB_FONT.stack};--head:"Labib Head",${WEB_FONT.stack}}.kit-look{${webVars('light')};--ink-2:#3d453a;--card:var(--raised)}@media (prefers-color-scheme:dark){${dark(":not([data-theme='light'])")}}${dark("[data-theme='dark']")}`;
})();

/** before the first paint, so a chosen look never flashes the other one */
const CHOSEN = `try{var t=localStorage.getItem('labib:look');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}`;

/** what the site's `<head>` needs before anything shows */
export function LookHead() {
  preload(at(WEB_FONT.files[0].file), { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' });
  return (
    <head>
      <style dangerouslySetInnerHTML={{ __html: webFontCss(at) + HEAD_FONT + THEMES }} />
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

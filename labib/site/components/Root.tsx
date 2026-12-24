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
import type { Lang } from '@/lib/strings';

const at = (file: string) => `/brand/${file}`;
/** the font and the colours, from @labib/brand's webLook.ts, the one place they are chosen; dark only where the page follows the device */
const LOOK = `${webFontCss(at)}:root{${webVars('light')};--font:${WEB_FONT.stack}}@media (prefers-color-scheme:dark){:root:has([data-look='auto']){${webVars('dark')}}}`;

/** what the site's `<head>` needs before anything shows */
export function LookHead() {
  preload(at(WEB_FONT.files[0].file), { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' });
  return (
    <head>
      <style dangerouslySetInnerHTML={{ __html: LOOK }} />
      <noscript><style>{'.needs-js{display:none!important}'}</style></noscript>
    </head>
  );
}

export function Root({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  return (
    <html lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      <LookHead />
      <body>{children}</body>
    </html>
  );
}

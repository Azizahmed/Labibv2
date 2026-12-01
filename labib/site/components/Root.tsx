/**
 * The document of one language: Arabic is right to left, English left to right. Each language is its own root layout
 * (app/(ar) and app/(en)), so the static HTML carries the right `lang` and `dir` before any script runs.
 */
import { preload } from 'react-dom';
import '../../packages/avatar/src/avatar.css';
import '@/app/site.css';
import type { Lang } from '@/lib/strings';

export function Root({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  preload('/brand/IBMPlexSansArabic-Regular.ttf', { as: 'font', type: 'font/ttf', crossOrigin: 'anonymous' });
  return (
    <html lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      <body>{children}</body>
    </html>
  );
}

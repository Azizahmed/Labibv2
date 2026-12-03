/** The one 404 page (nginx serves out/404.html), in Arabic and English together. */
import '../../packages/avatar/src/avatar.css';
import './site.css';
import type { Metadata } from 'next';
import { Face } from '@/components/Face';
import { DEFAULT_FACE } from '@labib/avatar/core';
import { href } from '@/lib/site';
import { t } from '@/lib/strings';

export const metadata: Metadata = { title: `${t('ar', 'meta.notFound.title')} · ${t('en', 'meta.notFound.title')}`, robots: { index: false } };

export default function GlobalNotFound() {
  return (
    <html lang="ar" dir="rtl">
      <body>
        <main className="lost">
          <Face face={DEFAULT_FACE} id="lost-owl" size={88} state="wideEyes" animate />
          <p className="kicker">404</p>
          <h1>{t('ar', 'notFound.title')}</h1>
          <a className="button button-lg" href={href('ar', '/')}>{t('ar', 'notFound.back')}</a>
          <div lang="en" dir="ltr" className="lost-en">
            <h2>{t('en', 'notFound.title')}</h2>
            <a className="button button-outline" href={href('en', '/')}>{t('en', 'notFound.back')}</a>
          </div>
        </main>
      </body>
    </html>
  );
}

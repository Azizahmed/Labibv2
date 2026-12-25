/** The one 404 page (nginx serves out/404.html), in Arabic and English together. */
import type { Metadata } from 'next';
import '../../packages/brand/src/mark.css';
import './site.css';
import { Mark } from '@/components/Mark';
import { LookHead } from '@/components/Root';
import { href } from '@/lib/site';
import { t } from '@/lib/strings';

export const metadata: Metadata = { title: `${t('ar', 'meta.notFound.title')} · ${t('en', 'meta.notFound.title')}`, robots: { index: false } };

export default function GlobalNotFound() {
  return (
    <html lang="ar" dir="rtl">
      <LookHead />
      <body>
        <main className="lost" data-look="auto">
          <Mark eyes="closed" />
          <p>404</p>
          <h1>{t('ar', 'notFound.title')}</h1>
          <a className="btn main" href={href('ar', '/')}>{t('ar', 'notFound.back')}</a>
          <div lang="en" dir="ltr" className="lost-en">
            <h2>{t('en', 'notFound.title')}</h2>
            <a className="btn" href={href('en', '/')}>{t('en', 'notFound.back')}</a>
          </div>
        </main>
      </body>
    </html>
  );
}

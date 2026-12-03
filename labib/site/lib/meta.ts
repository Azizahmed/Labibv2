import type { Metadata, Viewport } from 'next';
import { href, ORIGIN } from './site';
import type { Lang } from './strings';

/** a page's metadata: its title and description, its address in both languages, and a plain Open Graph card */
export function pageMeta(lang: Lang, path: string, title: string, description: string): Metadata {
  return {
    metadataBase: new URL(ORIGIN),
    title,
    description,
    alternates: {
      canonical: href(lang, path),
      languages: { ar: href('ar', path), en: href('en', path), 'x-default': href('ar', path) },
    },
    openGraph: {
      type: 'website',
      siteName: lang === 'ar' ? 'لبيب' : 'Labib',
      title,
      description,
      url: href(lang, path),
      locale: lang === 'ar' ? 'ar_SA' : 'en_US',
      alternateLocale: lang === 'ar' ? 'en_US' : 'ar_SA',
      images: [{ url: '/brand/icon-512.png', width: 512, height: 512 }],
    },
    twitter: { card: 'summary', title, description },
    icons: { icon: '/brand/icon-256.png', apple: '/brand/icon-256.png' },
    formatDetection: { telephone: false, email: false, address: false },
  };
}

export const viewport: Viewport = { themeColor: '#192732', width: 'device-width', initialScale: 1 };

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
    // the app icon, Labib's mark: the .ico (16 to 256 px, each drawn on whole pixels) for browsers that want a bitmap,
    // the vector for those that take one, and an opaque 180 px square for the iPhone's home screen
    icons: {
      icon: [{ url: '/brand/favicon.ico', sizes: '32x32' }, { url: '/brand/favicon.svg', type: 'image/svg+xml' }],
      apple: [{ url: '/brand/apple-touch-icon.png', sizes: '180x180' }],
    },
    formatDetection: { telephone: false, email: false, address: false },
  };
}

export const viewport: Viewport = { themeColor: '#192732', width: 'device-width', initialScale: 1 };

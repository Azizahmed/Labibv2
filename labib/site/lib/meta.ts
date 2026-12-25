import type { Metadata, Viewport } from 'next';
import { LABIB_TOKENS } from '@labib/brand';
import { href, ORIGIN } from './site';
import { t, type Lang } from './strings';

/** a page's metadata: its title and description, its address in both languages, and the picture a shared link shows (public/social,
 *  made by scripts/social-pictures.mjs) */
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
      images: [{ url: `/social/${lang}.png`, width: 1200, height: 630, alt: t(lang, 'hero.title') }],
    },
    twitter: { card: 'summary_large_image', title, description, images: [`/social/${lang}.png`] },
    // the app icon, Labib's mark: the .ico (16 to 256 px, each drawn on whole pixels) for browsers that want a bitmap,
    // the vector for those that take one, and an opaque 180 px square for the iPhone's home screen
    icons: {
      icon: [{ url: '/brand/favicon.ico', sizes: '32x32' }, { url: '/brand/favicon.svg', type: 'image/svg+xml' }],
      apple: [{ url: '/brand/apple-touch-icon.png', sizes: '180x180' }],
    },
    formatDetection: { telephone: false, email: false, address: false },
  };
}

/** the browser's own bar takes the page's colour; the account and admin pages stay light */
export const viewport: Viewport = {
  width: 'device-width', initialScale: 1,
  themeColor: [{ media: '(prefers-color-scheme: light)', color: LABIB_TOKENS.light.surface }, { media: '(prefers-color-scheme: dark)', color: LABIB_TOKENS.dark.surface }],
};
export const lightViewport: Viewport = { ...viewport, themeColor: LABIB_TOKENS.light.surface };

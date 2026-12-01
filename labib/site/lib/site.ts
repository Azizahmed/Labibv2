/**
 * Where everything on the site points: its own pages in each language, the downloads, support. One place, so the
 * link check (test/out.test.mjs) and the pages agree.
 */
import { SITE } from '@labib/brand';
import type { Lang } from './strings';

/** the site's public origin (canonical links, Open Graph): @labib/brand's, the trial domain for now */
export const ORIGIN = SITE.web;

export const SUPPORT_EMAIL = 'support@labib.bot';

/**
 * The public release repository's latest assets. The release must carry files with exactly these names; Windows and
 * Mac are left out on purpose until their builds are signed and tested (review row #65).
 */
const RELEASES = 'https://github.com/Azizahmed/labib-releases/releases/latest/download';
export const DOWNLOADS = {
  linux: { url: `${RELEASES}/Labib-x86_64.AppImage`, file: 'Labib-x86_64.AppImage' },
  android: { url: `${RELEASES}/Labib-arm64-v8a.apk`, file: 'Labib-arm64-v8a.apk' },
} as const;

export const LEGAL_DOCS = ['terms', 'privacy', 'refunds', 'acceptable-use'] as const;
export type LegalDoc = (typeof LEGAL_DOCS)[number];

/** Arabic lives at the root, English under /en. `path` starts and ends with a slash ('/' is home). */
export function href(lang: Lang, path: string): string {
  return lang === 'ar' ? path : `/en${path}`;
}

/** the same page in the other language */
export function otherHref(lang: Lang, path: string): string {
  return href(lang === 'ar' ? 'en' : 'ar', path);
}

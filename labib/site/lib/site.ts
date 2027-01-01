/**
 * Where everything on the site points: its own pages in each language, the downloads, support. One place, so the
 * link check (test/out.test.mjs) and the pages agree.
 */
import { SITE } from '@labib/brand';
import type { Lang } from './strings';

/** the site's public origin (canonical links, Open Graph): @labib/brand's */
export const ORIGIN = SITE.web;

export const SUPPORT_EMAIL = 'support@labib.bot';

/** Labib in the browser, for people with a cloud computer (labib/server, http/webApp.ts) */
export const WEB_APP = { url: `${SITE.api}/app`, label: `${new URL(SITE.api).host}/app` } as const;

/**
 * The public release repository's latest assets. The release must carry files with exactly these names, so every release
 * has all of them. `mb`: about how big each is, for someone on a phone's data; look at it again with each release.
 */
const RELEASES = 'https://github.com/Azizahmed/labib-releases/releases/latest/download';
export const DOWNLOADS = {
  windows: { url: `${RELEASES}/Labib-Setup-x64.exe`, file: 'Labib-Setup-x64.exe', mb: 160 },
  mac: { url: `${RELEASES}/Labib-arm64.dmg`, file: 'Labib-arm64.dmg', mb: 170 },
  macIntel: { url: `${RELEASES}/Labib-x64.dmg`, file: 'Labib-x64.dmg', mb: 180 },
  linux: { url: `${RELEASES}/labib_amd64.deb`, file: 'labib_amd64.deb', mb: 150 },
  appImage: { url: `${RELEASES}/Labib-x86_64.AppImage`, file: 'Labib-x86_64.AppImage', mb: 190 },
  android: { url: `${RELEASES}/Labib-arm64-v8a.apk`, file: 'Labib-arm64-v8a.apk', mb: 30 },
} as const;

export const LEGAL_DOCS = ['terms', 'privacy', 'refunds', 'acceptable-use'] as const;
export type LegalDoc = (typeof LEGAL_DOCS)[number];

/** the pages for when something is wrong, each with its name in lib/strings.ts (`<page>.title`) */
export const HELP_PAGES = ['help', 'status', 'contact'] as const;

/** a ready-made team's own page */
export const teamPath = (id: string): string => `/teams/${id}/`;

/** Arabic lives at the root, English under /en. `path` starts and ends with a slash ('/' is home). */
export function href(lang: Lang, path: string): string {
  return lang === 'ar' ? path : `/en${path}`;
}

/** the same page in the other language */
export function otherHref(lang: Lang, path: string): string {
  return href(lang === 'ar' ? 'en' : 'ar', path);
}

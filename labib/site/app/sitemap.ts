import type { MetadataRoute } from 'next';
import { href, LEGAL_DOCS, ORIGIN } from '@/lib/site';
import { LANGS } from '@/lib/strings';

export const dynamic = 'force-static';

/** the pages a search engine may list, each in both languages; the account and admin pages are not among them */
export default function sitemap(): MetadataRoute.Sitemap {
  const paths = ['/', '/pricing/', '/download/', ...LEGAL_DOCS.map((d) => `/legal/${d}/`), '/licences/'];
  return paths.flatMap((p) => LANGS.map((lang) => ({
    url: ORIGIN + href(lang, p),
    alternates: { languages: { ar: ORIGIN + href('ar', p), en: ORIGIN + href('en', p) } },
  })));
}

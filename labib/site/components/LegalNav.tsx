import { HELP_PAGES, href, LEGAL_DOCS } from '@/lib/site';
import { t, type Lang } from '@/lib/strings';

/** the quiet pages beside one another: help, status and the official channels, the four legal ones and the licences */
export function LegalNav({ lang, path }: { lang: Lang; path: string }) {
  const pages = [...HELP_PAGES.map((p) => [`/${p}/`, t(lang, `${p}.title`)] as const), ...LEGAL_DOCS.map((d) => [`/legal/${d}/`, t(lang, `legal.${d}`)] as const), ['/licences/', t(lang, 'licences.title')] as const];
  return <nav className="legal-nav" aria-label={t(lang, 'legal.nav')}>{pages.map(([to, name]) => <a key={to} href={href(lang, to)} aria-current={to === path ? 'page' : undefined}>{name}</a>)}</nav>;
}

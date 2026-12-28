import { href, LEGAL_DOCS } from '@/lib/site';
import { t, type Lang } from '@/lib/strings';

/** the quiet pages beside one another: the four legal ones and the licences */
export function LegalNav({ lang, path }: { lang: Lang; path: string }) {
  const pages = [...LEGAL_DOCS.map((d) => [`/legal/${d}/`, t(lang, `legal.${d}`)] as const), ['/licences/', t(lang, 'licences.title')] as const];
  return <nav className="legal-nav" aria-label={t(lang, 'legal.nav')}>{pages.map(([to, name]) => <a key={to} href={href(lang, to)} aria-current={to === path ? 'page' : undefined}>{name}</a>)}</nav>;
}

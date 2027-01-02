/**
 * The frame every page shares: the skip link, the header (logo, sections, the language switch, sign-in, the download
 * button; on a narrow screen the sections fold into a menu that needs no script) and the footer with the legal pages.
 */
import { Icon } from './Icon';
import { Mark } from './Mark';
import { Sadu } from './Sadu';
import { ThemeButton } from './ThemeButton';
import { Support } from './Words';
import { STRIP } from '@/lib/sadu';
import { HELP_PAGES, href, LEGAL_DOCS, otherHref } from '@/lib/site';
import { t, type Key, type Lang } from '@/lib/strings';

/** the year in the footer: Gregorian, Latin digits, fixed at build time */
const YEAR = new Date().getFullYear();

/**
 * The footer is one line from 1024px up (the owner, 2026-12-29), and in English it fits there only with shorter names for
 * these pages than their own titles. Arabic's titles fit as they are.
 */
const SHORT: Partial<Record<Key, string>> = { 'status.title': 'Status', 'contact.title': 'Contact', 'legal.terms': 'Terms', 'legal.privacy': 'Privacy', 'legal.refunds': 'Refunds' };
const footName = (lang: Lang, key: Key): string => (lang === 'en' ? SHORT[key] : undefined) ?? t(lang, key);

const Brand = ({ lang }: { lang: Lang }) => <a className="brand" href={href(lang, '/')} aria-label={t(lang, 'brand.home')}><Mark /><span>{t(lang, 'brand.name')}</span></a>;

/** a page that says where it is after `#` (the panel) opens at the same place in the other language: taken when it is pressed */
const carryPlace = (e: React.MouseEvent<HTMLAnchorElement>): void => { e.currentTarget.hash = window.location.hash; };

/** `mine`: the reader is signed in, so the link to the account says so. `keepPlace`: see `carryPlace`; only a page in the browser may ask */
export function Header({ lang, path, mine = false, keepPlace = false }: { lang: Lang; path: string; mine?: boolean; keepPlace?: boolean }) {
  const links = [
    { to: '/#work', label: t(lang, 'nav.work') },
    { to: '/#teams', label: t(lang, 'nav.teams') },
    { to: '/pricing/', label: t(lang, 'nav.plans') },
    { to: '/download/', label: t(lang, 'nav.download') },
    { to: '/#faq', label: t(lang, 'nav.questions') },
  ].map((l) => <a key={l.to} href={href(lang, l.to)} aria-current={l.to === path ? 'page' : undefined}>{l.label}</a>);
  const other = lang === 'ar' ? 'en' : 'ar';
  const account = href(lang, '/account/');
  const enter = t(lang, mine ? 'nav.mine' : 'nav.account');
  const carry = keepPlace ? carryPlace : undefined;
  return (
    <>
      <a className="skip" href="#main">{t(lang, 'nav.skip')}</a>
      <header className="top">
        <div className="wrap">
          <Brand lang={lang} />
          <nav className="wide" aria-label={t(lang, 'nav.main')}>{links}</nav>
          <div className="ends">
            <ThemeButton label={t(lang, 'nav.look')} />
            <a className="lang" href={otherHref(lang, path)} lang={other} hrefLang={other} title={t(lang, 'lang.otherLabel')} onClick={carry}>{t(lang, 'lang.other')}</a>
            <a className="enter-link" href={account} aria-current={mine ? 'page' : undefined}>{enter}</a>
            <a className="btn sm main get" href={href(lang, '/download/')}>{t(lang, 'nav.cta')}</a>
            <details>
              <summary aria-label={t(lang, 'nav.menu')}><Icon name="menu" size={22} /></summary>
              <nav className="menu" aria-label={t(lang, 'nav.menu')}>
                {links}
                <a href={account} aria-current={mine ? 'page' : undefined}>{enter}</a>
                <a href={otherHref(lang, path)} lang={other} hrefLang={other} onClick={carry}>{t(lang, 'lang.other')}</a>
              </nav>
            </details>
          </div>
        </div>
      </header>
    </>
  );
}

export function Footer({ lang }: { lang: Lang }) {
  return (
    <footer className="foot-site">
      <Sadu grid={STRIP} cell={3} id="foot-strip" />
      <div className="wrap">
        <Brand lang={lang} />
        <nav aria-label={t(lang, 'footer.label')}>
          <ul>
            <li><a href={href(lang, '/pricing/')}>{t(lang, 'nav.plans')}</a></li>
            <li><a href={href(lang, '/download/')}>{t(lang, 'nav.download')}</a></li>
            {HELP_PAGES.map((p) => <li key={p}><a href={href(lang, `/${p}/`)}>{footName(lang, `${p}.title`)}</a></li>)}
            {LEGAL_DOCS.map((d) => <li key={d}><a href={href(lang, `/legal/${d}/`)}>{footName(lang, `legal.${d}`)}</a></li>)}
            <li><a href={href(lang, '/licences/')}>{t(lang, 'licences.title')}</a></li>
          </ul>
        </nav>
        <Support />
        <span className="rights">{t(lang, 'footer.copyright', { year: String(YEAR) })}</span>
      </div>
    </footer>
  );
}

/**
 * The frame every page shares: the skip link, the header (logo, sections, the language switch, the download button;
 * on a phone the sections fold into a menu that needs no script) and the footer with the legal pages and support.
 */
import { Halftone } from './Halftone';
import { DOWNLOADS, href, LEGAL_DOCS, otherHref, SUPPORT_EMAIL } from '@/lib/site';
import { t, type Lang } from '@/lib/strings';

/** the year in the footer: Gregorian, Latin digits, fixed at build time */
const YEAR = new Date().getFullYear();

export function Header({ lang, path }: { lang: Lang; path: string }) {
  const links = [
    { href: href(lang, '/#features'), label: t(lang, 'nav.features') },
    { href: href(lang, '/#teams'), label: t(lang, 'nav.teams') },
    { href: href(lang, '/#office'), label: t(lang, 'nav.office') },
    { href: href(lang, '/pricing/'), label: t(lang, 'nav.pricing') },
    { href: href(lang, '/download/'), label: t(lang, 'nav.download') },
  ];
  const other = lang === 'ar' ? 'en' : 'ar';
  const switcher = (
    <a className="lang" href={otherHref(lang, path)} lang={other} hrefLang={other} aria-label={t(lang, 'lang.otherLabel')}>
      <Globe /> {t(lang, 'lang.other')}
    </a>
  );
  return (
    <>
      <a className="skip" href="#main">{t(lang, 'nav.skip')}</a>
      <header className="nav">
        <div className="nav-pill">
          <a href={href(lang, '/')} className="brand" aria-label={t(lang, 'brand.home')}>
            <img src="/brand/mark.svg" alt="" width={30} height={30} />
            <span>{t(lang, 'brand.name')}</span>
          </a>
          <nav aria-label={t(lang, 'nav.main')} className="nav-links">
            {links.map((l) => <a key={l.href} href={l.href} className="nav-link">{l.label}</a>)}
          </nav>
          {switcher}
          <details className="m-menu">
            <summary className="icon-btn" aria-label={t(lang, 'nav.menu')}><MenuIcon /></summary>
            <div className="m-panel">
              <nav aria-label={t(lang, 'nav.main')}>
                {links.map((l) => <a key={l.href} href={l.href} className="m-row">{l.label}</a>)}
                <a href={href(lang, '/account/')} className="m-row">{t(lang, 'nav.account')}</a>
              </nav>
              <a className="button button-lg" href={href(lang, '/download/')}>{t(lang, 'nav.cta')}</a>
            </div>
          </details>
        </div>
        <div className="nav-right">
          <a className="button nav-login" href={href(lang, '/account/')}>{t(lang, 'nav.account')}</a>
          <a className="button nav-cta" href={href(lang, '/download/')}>{t(lang, 'nav.cta')}</a>
        </div>
      </header>
    </>
  );
}

export function Footer({ lang }: { lang: Lang }) {
  return (
    <footer className="footer">
      <div className="rail footer-in">
        <div className="footer-brand">
          <a href={href(lang, '/')} className="brand" aria-label={t(lang, 'brand.home')}>
            <img src="/brand/mark.svg" alt="" width={30} height={30} />
            <span>{t(lang, 'brand.name')}</span>
          </a>
          <p>{t(lang, 'footer.tagline')}</p>
        </div>
        <div className="footer-cols">
          <div>
            <h2>{t(lang, 'footer.product')}</h2>
            <a href={href(lang, '/#features')}>{t(lang, 'nav.features')}</a>
            <a href={href(lang, '/#teams')}>{t(lang, 'nav.teams')}</a>
            <a href={href(lang, '/#office')}>{t(lang, 'nav.office')}</a>
            <a href={href(lang, '/#phone')}>{t(lang, 'nav.phone')}</a>
          </div>
          <div>
            <h2>{t(lang, 'footer.get')}</h2>
            <a href={href(lang, '/pricing/')}>{t(lang, 'nav.pricing')}</a>
            <a href={href(lang, '/download/')}>{t(lang, 'nav.download')}</a>
            <a href={DOWNLOADS.windows.url}>Windows</a>
            <a href={DOWNLOADS.android.url}>Android</a>
          </div>
          <div>
            <h2>{t(lang, 'footer.portals')}</h2>
            <a href={href(lang, '/account/')}>{t(lang, 'nav.account')}</a>
            <a href={href(lang, '/admin/')}>{t(lang, 'nav.admin')}</a>
          </div>
          <div>
            <h2>{t(lang, 'footer.legal')}</h2>
            {LEGAL_DOCS.map((d) => <a key={d} href={href(lang, `/legal/${d}/`)}>{t(lang, `legal.${d}`)}</a>)}
          </div>
          <div>
            <h2>{t(lang, 'footer.support')}</h2>
            <p>{t(lang, 'footer.supportBody')}</p>
            <a href={`mailto:${SUPPORT_EMAIL}`} dir="ltr" className="email">{SUPPORT_EMAIL}</a>
          </div>
        </div>
        <div className="footer-bottom">
          <p>{t(lang, 'footer.attribution')}</p>
          <p>
            <a href="/brand/IBMPlexSansArabic-OFL.txt">{t(lang, 'footer.font')}</a>
            <span>{t(lang, 'footer.copyright', { year: String(YEAR) })}</span>
          </p>
        </div>
      </div>
      <div className="giant" aria-hidden="true" dir="ltr">
        <Halftone colors={['#e5e0cc', '#cfd8c5', '#8fb38f', '#546953']} cell={6} dot="round" seed={6} scale={20} shape="text" text={lang === 'ar' ? 'لبيب' : 'labib'} />
      </div>
    </footer>
  );
}

export function Globe() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" /><path d="M2 12h20" /><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
    </svg>
  );
}

function MenuIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  );
}

export function Check() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

/** an arrow pointing forward in the reading direction (it mirrors in Arabic through CSS) */
export function Arrow() {
  return (
    <svg className="arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

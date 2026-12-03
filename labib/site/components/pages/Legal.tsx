import { Footer, Header } from '../Chrome';
import { renderLegal } from '@/lib/legal';
import { href, LEGAL_DOCS, otherHref, type LegalDoc } from '@/lib/site';
import { t, type Lang } from '@/lib/strings';

export function LegalPageView({ lang, doc }: { lang: Lang; doc: LegalDoc }) {
  const page = renderLegal(doc, lang);
  const path = `/legal/${doc}/`;
  const other = lang === 'ar' ? 'en' : 'ar';
  return (
    <>
      <Header lang={lang} path={path} />
      <main id="main" className="page">
        <div className="rail legal-wrap">
          <nav className="legal-nav" aria-label={t(lang, 'legal.nav')}>
            {LEGAL_DOCS.map((d) => (
              <a key={d} href={href(lang, `/legal/${d}/`)} aria-current={d === doc ? 'page' : undefined}>{t(lang, `legal.${d}`)}</a>
            ))}
          </nav>
          <article className="legal">
            <h1>{page.title}</h1>
            <p className="legal-other"><a href={otherHref(lang, path)} hrefLang={other}>{t(lang, 'legal.otherLang')}</a></p>
            <div dangerouslySetInnerHTML={{ __html: page.html }} />
          </article>
        </div>
      </main>
      <Footer lang={lang} />
    </>
  );
}

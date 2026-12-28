import { Footer, Header } from '../Chrome';
import { LegalNav } from '../LegalNav';
import { renderLegal } from '@/lib/legal';
import { otherHref, type LegalDoc } from '@/lib/site';
import { t, type Lang } from '@/lib/strings';

export function LegalPageView({ lang, doc }: { lang: Lang; doc: LegalDoc }) {
  const page = renderLegal(doc, lang);
  const path = `/legal/${doc}/`;
  const other = lang === 'ar' ? 'en' : 'ar';
  return (
    <>
      <Header lang={lang} path={path} />
      <main id="main">
        <div className="wrap legal-wrap">
          <LegalNav lang={lang} path={path} />
          <article className="legal">
            <h1>{page.title}</h1>
            <p><a href={otherHref(lang, path)} hrefLang={other}>{t(lang, 'legal.otherLang')}</a></p>
            <div dangerouslySetInnerHTML={{ __html: page.html }} />
          </article>
        </div>
      </main>
      <Footer lang={lang} />
    </>
  );
}

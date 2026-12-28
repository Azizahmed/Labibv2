/** Whose work Labib uses, and under which licence (lib/credits.ts). A quiet page, in the legal pages' frame. */
import { Footer, Header } from '../Chrome';
import { LegalNav } from '../LegalNav';
import { creditByline, creditLinkText, ORIGIN_LICENSE, ORIGIN_NOTICE, readCredits } from '@/lib/credits';
import { t, type Lang } from '@/lib/strings';

/** a licence's own text: English, left to right in both languages, folded */
const Text = ({ name, children }: { name: string; children: string }) => <details className="licence"><summary>{name}</summary><pre lang="en" dir="ltr" tabIndex={0}>{children.trim()}</pre></details>;

export function LicencesPage({ lang }: { lang: Lang }) {
  return (
    <>
      <Header lang={lang} path="/licences/" />
      <main id="main">
        <div className="wrap legal-wrap">
          <LegalNav lang={lang} path="/licences/" />
          <article className="legal">
            <h1>{t(lang, 'licences.title')}</h1>
            <p>{t(lang, 'licences.sub')}</p>
            {readCredits(lang).map((g) => (
              <section key={g.kind} aria-labelledby={`credits-${g.kind}`}>
                <h2 id={`credits-${g.kind}`}>{g.title}</h2>
                <p className="line">{g.line}</p>
                <ul className="credits">
                  {g.credits.map((c) => (
                    <li key={c.name}>
                      <div><h3><bdi>{c.name}</bdi></h3><bdi className="by">{creditByline(c)}</bdi>{c.url ? <a href={c.url} rel="noopener"><bdi dir="ltr">{creditLinkText(c.url)}</bdi></a> : null}</div>
                      <p lang={c.en ? 'en' : undefined} dir={c.en ? 'ltr' : undefined}>{c.words}</p>
                    </li>
                  ))}
                </ul>
                {g.kind === 'origin' ? <><Text name={t(lang, 'licences.notice')}>{ORIGIN_NOTICE}</Text><Text name={t(lang, 'licences.apache')}>{ORIGIN_LICENSE}</Text></> : null}
              </section>
            ))}
          </article>
        </div>
      </main>
      <Footer lang={lang} />
    </>
  );
}

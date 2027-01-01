/** The quiet pages people come to when something is wrong: help, how the service is, and where Labib really writes from. */
import { Footer, Header } from '../Chrome';
import { LegalNav } from '../LegalNav';
import { Articles, ServiceNow } from '../ServiceNow';
import { Support, Words } from '../Words';
import { faqParams, QUESTIONS } from '@/lib/faq';
import { DOWNLOADS, href, ORIGIN, WEB_APP } from '@/lib/site';
import { t, type Lang } from '@/lib/strings';

function Quiet({ lang, path, title, sub, children }: { lang: Lang; path: string; title: string; sub: string; children: React.ReactNode }) {
  return (
    <>
      <Header lang={lang} path={path} />
      <main id="main">
        <div className="wrap legal-wrap">
          <LegalNav lang={lang} path={path} />
          <article className="legal"><h1>{title}</h1><p>{sub}</p>{children}</article>
        </div>
      </main>
      <Footer lang={lang} />
    </>
  );
}
const Way = ({ lang, to, children }: { lang: Lang; to: string; children: React.ReactNode }) => <a href={href(lang, to)}>{children}</a>;

export function HelpPage({ lang }: { lang: Lang }) {
  return (
    <Quiet lang={lang} path="/help/" title={t(lang, 'help.title')} sub={t(lang, 'help.sub')}>
      <Articles lang={lang} />
      <h2>{t(lang, 'faq.title')}</h2>
      <div className="help-list">{QUESTIONS.map((q) => <details key={q} id={`q-${q}`}><summary>{t(lang, `faq.${q}.q`)}</summary><p>{t(lang, `faq.${q}.a`, faqParams)}</p></details>)}</div>
      <h2>{t(lang, 'help.more')}</h2>
      <p><Words text={t(lang, 'help.write')} parts={{ report: <Way lang={lang} to="/account/#support">{t(lang, 'help.report')}</Way>, support: <Support /> }} /></p>
      <p><Words text={t(lang, 'help.check')} parts={{ status: <Way lang={lang} to="/status/">{t(lang, 'status.title')}</Way> }} /></p>
    </Quiet>
  );
}

export function StatusPage({ lang }: { lang: Lang }) {
  return <Quiet lang={lang} path="/status/" title={t(lang, 'status.title')} sub={t(lang, 'status.sub')}><ServiceNow lang={lang} /></Quiet>;
}

/** every place Labib is itself: what isn't here isn't Labib. A new channel is added here before it is used */
export function ContactPage({ lang }: { lang: Lang }) {
  const ltr = (s: string) => <bdi dir="ltr">{s}</bdi>;
  const rows: [string, React.ReactNode][] = [
    [t(lang, 'contact.email'), <Support key="e" />],
    [t(lang, 'contact.site'), <Way key="s" lang={lang} to="/">{ltr(new URL(ORIGIN).host)}</Way>],
    [t(lang, 'contact.app'), <a key="a" href={WEB_APP.url}>{ltr(WEB_APP.label)}</a>],
    [t(lang, 'contact.downloads'), <Way key="d" lang={lang} to="/download/">{t(lang, 'nav.download')}</Way>],
    [t(lang, 'contact.files'), ltr(new URL(DOWNLOADS.windows.url).pathname.split('/').slice(1, 3).join('/').replace(/^/, 'github.com/'))],
  ];
  return (
    <Quiet lang={lang} path="/contact/" title={t(lang, 'contact.title')} sub={t(lang, 'contact.sub')}>
      <table><tbody>{rows.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>)}</tbody></table>
      <h2>{t(lang, 'contact.never')}</h2>
      <ul>{(['code', 'card', 'pay', 'access'] as const).map((k) => <li key={k}>{t(lang, `contact.never.${k}`)}</li>)}</ul>
      <h2>{t(lang, 'contact.fake')}</h2>
      <p><Words text={t(lang, 'contact.fakeLine')} /></p>
    </Quiet>
  );
}

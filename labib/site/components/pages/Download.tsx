import { Footer, Header } from '../Chrome';
import { DOWNLOADS, SUPPORT_EMAIL } from '@/lib/site';
import { t, type Lang } from '@/lib/strings';

function OsIcon({ os }: { os: 'linux' | 'android' | 'windows' | 'mac' | 'iphone' }) {
  const paths: Record<typeof os, React.ReactNode> = {
    linux: <><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></>,
    windows: <><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></>,
    mac: <><rect x="4" y="5" width="16" height="11" rx="2" /><path d="M2 19h20" /></>,
    android: <><rect x="6" y="2" width="12" height="20" rx="2.5" /><path d="M11 18h2" /></>,
    iphone: <><rect x="6" y="2" width="12" height="20" rx="2.5" /><path d="M11 18h2" /></>,
  };
  return <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[os]}</svg>;
}

/** a system with nothing to download: on its way (`soon`), or just not available now */
function Without({ lang, os, name, body, soon = false }: { lang: Lang; os: 'mac' | 'linux' | 'iphone'; name: string; body: string; soon?: boolean }) {
  return (
    <li className="dl dl-soon">
      <OsIcon os={os} />
      <h3>{name}</h3>
      <p className="dl-what">{body}</p>
      <span className="soon">{t(lang, soon ? 'download.soon' : 'download.none')}</span>
    </li>
  );
}

export function DownloadPage({ lang }: { lang: Lang }) {
  const email = <a href={`mailto:${SUPPORT_EMAIL}`} dir="ltr" className="email">{SUPPORT_EMAIL}</a>;
  const [before, after] = t(lang, 'download.sub', { email: '\u0000' }).split('\u0000');
  return (
    <>
      <Header lang={lang} path="/download/" />
      <main id="main" className="page">
        <div className="rail">
          <section className="page-head" aria-labelledby="download-title">
            <p className="kicker">{t(lang, 'download.kicker')}</p>
            <h1 id="download-title">{t(lang, 'download.title')}</h1>
            <p>{before}{email}{after}</p>
          </section>

          <section aria-labelledby="dl-computer">
            <h2 id="dl-computer" className="group-title">{t(lang, 'download.computer')}</h2>
            <ul className="dls">
              <li className="dl">
                <OsIcon os="windows" />
                <h3>Windows</h3>
                <p className="dl-what">{t(lang, 'download.windows.what')}</p>
                <a className="button button-lg" href={DOWNLOADS.windows.url}>{t(lang, 'download.windows.cta')}</a>
                <p className="dl-how">{t(lang, 'download.windows.how')}</p>
              </li>
              <Without lang={lang} os="mac" name="Mac" body={t(lang, 'download.none.body', { os: 'Mac' })} />
              <Without lang={lang} os="linux" name="Linux" body={t(lang, 'download.none.body', { os: 'Linux' })} />
            </ul>
          </section>

          <section aria-labelledby="dl-phone">
            <h2 id="dl-phone" className="group-title">{t(lang, 'download.phone')}</h2>
            <ul className="dls">
              <li className="dl">
                <OsIcon os="android" />
                <h3>Android</h3>
                <p className="dl-what">{t(lang, 'download.android.what')}</p>
                <a className="button button-lg" href={DOWNLOADS.android.url}>{t(lang, 'download.android.cta')}</a>
                <p className="dl-how">{t(lang, 'download.android.how')}</p>
              </li>
              <Without lang={lang} os="iphone" name="iPhone" body={t(lang, 'download.ios.body')} soon />
            </ul>
          </section>

          <section className="notes" aria-labelledby="dl-next">
            <h2 id="dl-next" className="group-title">{t(lang, 'download.next')}</h2>
            <p className="group-sub">{t(lang, 'download.next.body')}</p>
          </section>
        </div>
      </main>
      <Footer lang={lang} />
    </>
  );
}

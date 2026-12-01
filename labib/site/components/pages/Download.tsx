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

function Soon({ lang, os, name, body }: { lang: Lang; os: 'windows' | 'mac' | 'iphone'; name: string; body: string }) {
  return (
    <li className="dl dl-soon">
      <OsIcon os={os} />
      <h3>{name}</h3>
      <p className="dl-what">{body}</p>
      <span className="soon">{t(lang, 'download.soon')}</span>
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
                <OsIcon os="linux" />
                <h3>Linux</h3>
                <p className="dl-what">{t(lang, 'download.linux.what')}</p>
                <a className="button button-lg" href={DOWNLOADS.linux.url}>{t(lang, 'download.linux.cta')}</a>
                <p className="dl-how">{t(lang, 'download.linux.how')}</p>
                <pre dir="ltr"><code>chmod +x {DOWNLOADS.linux.file}{'\n'}./{DOWNLOADS.linux.file}</code></pre>
              </li>
              <Soon lang={lang} os="windows" name="Windows" body={t(lang, 'download.soon.body')} />
              <Soon lang={lang} os="mac" name="Mac" body={t(lang, 'download.soon.body')} />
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
              <Soon lang={lang} os="iphone" name="iPhone" body={t(lang, 'download.ios.body')} />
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

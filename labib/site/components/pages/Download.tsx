import { Footer, Header } from '../Chrome';
import { FaceImg, Has, MiniApp, Phone, roles } from '../Demo';
import { DeviceLogo } from '../DeviceLogo';
import { Ground, type Kind } from '../Ground';
import { Icon } from '../Icon';
import { Sadu } from '../Sadu';
import { Support, Words } from '../Words';
import { readTeam } from '@/lib/catalogue';
import { CLOTH, STRIP } from '@/lib/sadu';
import { device, deviceName, DEVICES, type DeviceId } from '@/lib/devices';
import { DOWNLOADS, href, WEB_APP } from '@/lib/site';
import { t, type Key, type Lang } from '@/lib/strings';

/** a device's logo, its name and whether you can have it today; the address `#windows` leads here */
function Title({ lang, id, as: H = 'h2' }: { lang: Lang; id: DeviceId; as?: 'h2' | 'h3' }) {
  const d = device(id);
  return <div className="dev-title"><DeviceLogo id={id} size={34} /><H id={id}>{deviceName(lang, d)}</H><Has lang={lang} state={d.state} /></div>;
}

/** what a computer needs to get Labib. The three share their rows, so buttons and notes line up whatever each one says */
function Machine({ lang, id, children, file, needs, notes }: { lang: Lang; id: 'windows' | 'mac' | 'linux'; children: React.ReactNode; file: { file: string; mb: number }; needs: Key; notes: Key[] }) {
  return (
    <li>
      <Title lang={lang} id={id} as="h3" />
      <p>{t(lang, `download.${id}.body`)}</p>
      <div className="ways">{children}</div>
      <File lang={lang} {...file} needs={needs} />
      <div>{notes.map((k) => <p key={k} className="small">{t(lang, k)}</p>)}</div>
    </li>
  );
}

/** words on one side, a picture of Labib there on the other (`turn` swaps them) */
function Get({ id, turn = false, ground = 'plain', pic, children }: { id: DeviceId; turn?: boolean; ground?: Kind; pic: React.ReactNode; children: React.ReactNode }) {
  const words = <div className="words">{children}</div>;
  const picture = <Ground on={ground} id={id} className="pic">{pic}</Ground>;
  return <section aria-labelledby={id}><div className={turn ? 'wrap get-one turn' : 'wrap get-one'}>{turn ? picture : words}{turn ? words : picture}</div></section>;
}

function File({ lang, file, mb, needs }: { lang: Lang; file: string; mb: number; needs: Key }) {
  return <dl className="meta"><dt>{t(lang, 'download.file')}</dt><dd><bdi dir="ltr">{file}</bdi>{lang === 'ar' ? '، ' : ', '}{t(lang, 'download.size', { mb })}</dd><dt>{t(lang, 'download.needs')}</dt><dd>{t(lang, needs)}</dd></dl>;
}

const Address = ({ children }: { children: string }) => <div className="url"><Icon name="lock" size={14} /><span>{children}</span></div>;

export function DownloadPage({ lang }: { lang: Lang }) {
  const sales = readTeam('sales-floor');
  const { writer } = roles(sales);
  const crowd = readTeam('founding-team').agents;
  return (
    <>
      <Header lang={lang} path="/download/" />
      <main id="main" className="lb">
        <div className="wrap open get-open">
          <ul className="crowd" aria-hidden="true">{crowd.map((a, i) => <li key={a.id} style={{ '--d': `${-i * 0.9}s` } as React.CSSProperties}><FaceImg agent={a} size={64} /></li>)}</ul>
          <div className="page-head"><h1>{t(lang, 'download.title')}</h1><p className="lead"><Words text={t(lang, 'download.sub')} parts={{ email: <Support /> }} /></p></div>
          <nav aria-label={t(lang, 'download.pick')}>
            <ul className="shelf">
              {DEVICES.filter((d) => d.state !== 'devices.soon').map((d) => <li key={d.id}><a href={`#${d.id}`}><DeviceLogo id={d.id} size={34} /><b>{deviceName(lang, d)}</b></a></li>)}
            </ul>
          </nav>
        </div>
        <div className="band"><Sadu grid={STRIP} cell={6} id="get-strip" /></div>

        <section aria-labelledby="computers">
          <div className="wrap">
            <div className="head"><h2 id="computers">{t(lang, 'download.computers')}</h2><p className="lead">{t(lang, 'download.computers.line')}</p></div>
            <ul className="machines">
              <Machine lang={lang} id="windows" file={DOWNLOADS.windows} needs="download.windows.needs" notes={['download.windows.how']}>
                <a className="btn main" href={DOWNLOADS.windows.url}><Icon name="download" size={19} />{t(lang, 'hero.cta')}</a>
              </Machine>
              <Machine lang={lang} id="mac" file={DOWNLOADS.mac} needs="download.mac.needs" notes={['download.mac.how', 'download.mac.updates']}>
                <a className="btn main" href={DOWNLOADS.mac.url}><Icon name="download" size={19} />{t(lang, 'download.mac.cta')}</a>
                <a className="link" href={DOWNLOADS.macIntel.url}>{t(lang, 'download.mac.other')}</a>
              </Machine>
              <Machine lang={lang} id="linux" file={DOWNLOADS.linux} needs="download.linux.needs" notes={['download.linux.how']}>
                <a className="btn main" href={DOWNLOADS.linux.url}><Icon name="download" size={19} />{t(lang, 'download.linux.cta')}</a>
                <a className="link" href={DOWNLOADS.appImage.url}>{t(lang, 'download.linux.other')}</a>
              </Machine>
            </ul>
          </div>
        </section>

        <Get id="android" ground="cloth" pic={<Phone lang={lang} team={sales} />}>
          <Title lang={lang} id="android" />
          <p className="lead">{t(lang, 'download.android.body')}</p>
          <a className="btn main" href={DOWNLOADS.android.url}><Icon name="download" size={19} />{t(lang, 'download.android.cta')}</a>
          <File lang={lang} {...DOWNLOADS.android} needs="download.android.needs" />
          <p className="small">{t(lang, 'download.android.how')}</p>
          <div className="next-to"><Title lang={lang} id="iphone" /><p>{t(lang, 'download.iphone.body')}</p></div>
        </Get>

        <Get id="web" turn pic={<div className="browser"><Address>{WEB_APP.label}</Address><MiniApp lang={lang} team={sales} /></div>}>
          <Title lang={lang} id="web" />
          <p className="lead">{t(lang, 'download.web.body')}</p>
          <div className="acts"><a className="btn main" href={WEB_APP.url}>{t(lang, 'download.web.cta')}</a><a className="link" href={href(lang, '/pricing/')}>{t(lang, 'download.web.needs')}</a></div>
        </Get>

        <Get id="chrome" pic={(
          <div className="browser">
            <Address>supplier.example</Address>
            <div className="withside">
              <div className="pg">{[70, 100, 86, 40, 100, 92, 60].map((w, i) => <i key={i} style={{ width: `${w}%`, marginTop: i === 4 ? 14 : undefined }} />)}</div>
              <div className="pn"><div className="who"><FaceImg agent={writer} size={32} /><b>{writer.name[lang]}</b></div><p>{t(lang, 'download.chrome.says')}</p><div className="share"><Icon name="pages" size={15} /><span>{t(lang, 'download.chrome.sees')}</span></div></div>
            </div>
          </div>
        )}>
          <Title lang={lang} id="chrome" />
          <p className="lead">{t(lang, 'download.chrome.body')}</p>
        </Get>

        <section className="closing" aria-labelledby="next-title">
          <Sadu grid={CLOTH} cell={7} id="next-cloth" fill />
          <div className="note next-note">
            <h2 id="next-title">{t(lang, 'download.next')}</h2>
            <ol className="next">{(['download.next.1', 'download.next.2', 'download.next.3'] as const).map((k) => <li key={k}>{t(lang, k)}</li>)}</ol>
          </div>
        </section>
      </main>
      <Footer lang={lang} />
    </>
  );
}

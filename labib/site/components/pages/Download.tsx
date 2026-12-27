import type { MarkKind } from '@labib/brand';
import { Footer, Header } from '../Chrome';
import { Crest } from '../Crest';
import { FaceImg, MiniApp, Phone, Ready, roles } from '../Demo';
import { Icon } from '../Icon';
import { Mark } from '../Mark';
import { Sadu } from '../Sadu';
import { Support, Words } from '../Words';
import { readTeam } from '@/lib/catalogue';
import { CLOTH, STRIP } from '@/lib/sadu';
import { DOWNLOADS, href, WEB_APP } from '@/lib/site';
import { t, type Key, type Lang } from '@/lib/strings';

/** what a device's picture stands on: a length of Sadu, a Najdi wall, or the colour of one of the agents' jobs */
type Ground = 'cloth' | 'wall' | `#${string}`;

/** one device: its words on one side, a picture of Labib on it on the other (`turn` swaps them) */
function Get({ id, turn = false, on = true, ground, state, name, body, pic, lang, children }: {
  ground: Ground; id: string; turn?: boolean; on?: boolean; state: Key; name: string; body: Key; pic: React.ReactNode; lang: Lang; children?: React.ReactNode;
}) {
  const words = <div className="words"><Ready on={on}>{t(lang, state)}</Ready><h2 id={id}>{name}</h2><p className="lead">{t(lang, body)}</p>{children}</div>;
  const picture = (
    <div className={ground.startsWith('#') ? 'pic' : `pic ${ground}`} style={ground.startsWith('#') ? { background: ground } : undefined} aria-hidden="true">
      {ground === 'cloth' ? <Sadu grid={CLOTH} cell={5} id={`${id}-cloth`} fill /> : null}
      {ground === 'wall' ? <Crest id={id} /> : null}
      <div>{pic}</div>
    </div>
  );
  return <section aria-labelledby={id}><div className={turn ? 'wrap get-one turn' : 'wrap get-one'}>{turn ? picture : words}{turn ? words : picture}</div></section>;
}

function File({ lang, file, mb, needs }: { lang: Lang; file: string; mb: number; needs: Key }) {
  return <dl className="meta"><dt>{t(lang, 'download.file')}</dt><dd><bdi dir="ltr">{file}</bdi>{lang === 'ar' ? '، ' : ', '}{t(lang, 'download.size', { mb })}</dd><dt>{t(lang, 'download.needs')}</dt><dd>{t(lang, needs)}</dd></dl>;
}

/** what can be had today, each on its colour: a way straight to it */
const DEVICES: [id: string, kind: MarkKind, color: string, name?: string][] = [['windows', 'computer', '#6cb7d8', 'Windows'], ['linux', 'computer', '#dcb583', 'Linux'], ['android', 'phone', '#e2b948', 'Android'], ['web', 'cloud', '#74bd83']];

const Address = ({ children }: { children: string }) => <div className="url"><Icon name="lock" size={14} /><span>{children}</span></div>;

export function DownloadPage({ lang }: { lang: Lang }) {
  const sales = readTeam('sales-floor');
  const { writer } = roles(sales);
  const crowd = readTeam('founding-team').agents;
  return (
    <>
      <Header lang={lang} path="/download/" />
      <main id="main" className="lb" data-look="auto">
        <div className="wrap open get-open">
          <ul className="crowd" aria-hidden="true">{crowd.map((a, i) => <li key={a.id} style={{ '--d': `${-i * 0.9}s` } as React.CSSProperties}><FaceImg agent={a} size={64} /></li>)}</ul>
          <div className="page-head"><h1>{t(lang, 'download.title')}<span className="block"><span>{t(lang, 'download.title.on')}</span></span></h1><p className="lead"><Words text={t(lang, 'download.sub')} parts={{ email: <Support /> }} /></p></div>
          <nav aria-label={t(lang, 'download.pick')}>
            <ul className="shelf">
              {DEVICES.map(([id, kind, color, name]) => <li key={id}><a href={`#${id}`}><span style={{ background: color }}><Mark kind={kind} /></span><b>{name ?? t(lang, 'devices.web')}</b></a></li>)}
            </ul>
          </nav>
        </div>
        <div className="band"><Sadu grid={STRIP} cell={6} id="get-strip" /></div>

        <Get lang={lang} id="windows" ground="cloth" state="devices.now" name="Windows" body="download.windows.body" pic={<MiniApp lang={lang} team={sales} />}>
          <a className="btn main" href={DOWNLOADS.windows.url}><Icon name="download" size={19} />{t(lang, 'hero.cta')}</a>
          <File lang={lang} {...DOWNLOADS.windows} needs="download.windows.needs" />
          <p className="small">{t(lang, 'download.windows.how')}</p>
        </Get>

        <Get lang={lang} id="linux" ground="wall" turn state="devices.now" name="Linux" body="download.linux.body" pic={<Mark kind="computer" />}>
          <div className="acts"><a className="btn main" href={DOWNLOADS.linux.url}><Icon name="download" size={19} />{t(lang, 'download.linux.cta')}</a><a className="link" href={DOWNLOADS.appImage.url}>{t(lang, 'download.linux.other')}</a></div>
          <File lang={lang} {...DOWNLOADS.linux} needs="download.linux.needs" />
          <p className="small">{t(lang, 'download.linux.how')}</p>
        </Get>

        <Get lang={lang} id="android" ground="#e2b948" state="devices.now" name="Android" body="download.android.body" pic={<Phone lang={lang} team={sales} />}>
          <a className="btn main" href={DOWNLOADS.android.url}><Icon name="download" size={19} />{t(lang, 'download.android.cta')}</a>
          <File lang={lang} {...DOWNLOADS.android} needs="download.android.needs" />
          <p className="small">{t(lang, 'download.android.how')}</p>
        </Get>

        <Get lang={lang} id="web" ground="#74bd83" turn state="devices.subscribers" name={t(lang, 'devices.web')} body="download.web.body" pic={<div className="browser"><Address>{WEB_APP.label}</Address><MiniApp lang={lang} team={sales} /></div>}>
          <div className="acts"><a className="btn main" href={WEB_APP.url}>{t(lang, 'download.web.cta')}</a><a className="link" href={href(lang, '/pricing/')}>{t(lang, 'download.web.needs')}</a></div>
        </Get>

        <Get lang={lang} id="chrome" ground="#a894e0" on={false} state="devices.soon" name={t(lang, 'devices.chrome')} body="download.chrome.body" pic={(
          <div className="browser">
            <Address>supplier.example</Address>
            <div className="withside">
              <div className="pg">{[70, 100, 86, 40, 100, 92, 60].map((w, i) => <i key={i} style={{ width: `${w}%`, marginTop: i === 4 ? 14 : undefined }} />)}</div>
              <div className="pn"><div className="who"><FaceImg agent={writer} size={32} /><b>{writer.name[lang]}</b></div><p>{t(lang, 'download.chrome.says')}</p><div className="share"><Icon name="pages" size={15} /><span>{t(lang, 'download.chrome.sees')}</span></div></div>
            </div>
          </div>
        )} />

        <Get lang={lang} id="iphone" ground="#e98390" turn on={false} state="devices.soon" name="iPhone" body="download.iphone.body" pic={<Mark kind="phone" eyes="closed" />}>
          <div><h3>{t(lang, 'download.others')}</h3><p>{t(lang, 'download.others.body')}</p></div>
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

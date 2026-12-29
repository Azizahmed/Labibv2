import { AppWindow, Bold, FaceImg, Has, Phone, roles, Say } from '../Demo';
import { Cast, type Player } from '../Cast';
import { Crest } from '../Crest';
import { DeviceLogo } from '../DeviceLogo';
import { Door } from '../Door';
import { Face } from '../Face';
import { Footer, Header } from '../Chrome';
import { Badge, Ground, type Kind } from '../Ground';
import { House } from '../House';
import { Icon } from '../Icon';
import type { IconName } from '../icons';
import { Lid } from '../Lid';
import { Mark } from '../Mark';
import { Sadu } from '../Sadu';
import { Stage } from '../Stage';
import { StarterLine } from '../StarterPrice';
import { Support, Words } from '../Words';
import { counts, faceSrc, readStarter, readTeams, type Team, type TeamAgent } from '@/lib/catalogue';
import { deviceName, DEVICES } from '@/lib/devices';
import { FACTS } from '@/lib/facts';
import { PERSONAL } from '@/lib/plans';
import { CLOTH } from '@/lib/sadu';
import { DOWNLOADS, href, teamPath } from '@/lib/site';
import { t, type Key, type Lang } from '@/lib/strings';
import { WHOLE_LABIB_IN_CLOUD } from '@/lib/switches';

const HOURS = { min: PERSONAL[0]!.voiceHours, max: PERSONAL.at(-1)!.voiceHours };
const PHOTOS = { min: PERSONAL[0]!.photos, max: PERSONAL.at(-1)!.photos };

/** the way in: Windows' installer on a computer, and on a phone, which can't run it, the page with every download */
const GetLabib = ({ lang }: { lang: Lang }) => (
  <>
    <a className="btn main on-computer" href={DOWNLOADS.windows.url}><Icon name="download" size={19} />{t(lang, 'hero.cta')}</a>
    <a className="btn main on-phone" href={href(lang, '/download/')}><Icon name="download" size={19} />{t(lang, 'nav.cta')}</a>
  </>
);

/** a section's title, and what it covers under it */
const Head = ({ id, title, children }: { id: string; title: string; children?: React.ReactNode }) => <div className="head"><h2 id={id}>{title}</h2>{children ? <p className="lead">{children}</p> : null}</div>;

/** the last thing on every page about Labib: the way in, on the cloth */
export function Closing({ lang }: { lang: Lang }) {
  return (
    <section className="closing" aria-labelledby="closing-title">
      <Sadu grid={CLOTH} cell={7} id="closing-cloth" fill />
      <div className="note">
        <h2 id="closing-title">{t(lang, 'closing.title')}</h2>
        <p>{t(lang, 'closing.free')}</p>
        <GetLabib lang={lang} />
      </div>
    </section>
  );
}

/** where each of the Founding team's eight stands around the title (percent of the first screen, from its start), and the colour of their work */
const PLACES = [[3, 14, 84, '#b9bec6'], [90, 13, 80, '#6cb7d8'], [10, 42, 66, '#e2b948'], [84, 42, 62, '#4bb5a8'], [1, 63, 58, '#7ba7e6'], [94, 62, 60, '#a894e0'], [9, 87, 68, '#e98390'], [84, 88, 64, '#ef9a55']] as const;

function Hero({ lang, sales, founders }: { lang: Lang; sales: Team; founders: Team }) {
  const players = founders.agents.map((a, i): Player => {
    const [x, y, size, color] = PLACES[i]!;
    // the lead and the product agent have no word of their own in the title
    const work = i === 0 || i === 5 ? undefined : t(lang, `hero.work.${i}` as Key);
    return { id: a.id, src: faceSrc(a), name: a.name[lang], says: t(lang, `hero.say.${i}` as Key), work, color, x, y, size };
  });
  return (
    <section className="hero" id="top" aria-labelledby="hero-title">
      <div className="wrap">
        <Cast title={t(lang, 'hero.title')} line={t(lang, 'hero.line')} players={players}>
          <p className="lead">{t(lang, 'hero.sub')}</p>
          <div className="acts">
            <GetLabib lang={lang} />
            <a className="btn" href={href(lang, '/pricing/')}>{t(lang, 'hero.plans')}</a>
          </div>
          <p className="small">{t(lang, 'hero.free')}</p>
        </Cast>
      </div>
      <div className="loom">
        <Sadu grid={CLOTH} cell={8} id="hero-cloth" />
        <div className="wrap"><Stage seconds={FACTS.undo.usual}><AppWindow lang={lang} team={sales} /></Stage></div>
      </div>
      <p className="small example needs-js">{t(lang, 'demo.hint')}</p>
    </section>
  );
}

/** four steps, each with its picture beside it: the pictures stay in view and slide over one another as the page scrolls */
function How({ lang, sales, founders }: { lang: Lang; sales: Team; founders: Team }) {
  const [lead, books, lawyer, people] = founders.agents as [TeamAgent, TeamAgent, TeamAgent, TeamAgent];
  const bad = (row: Key) => <li><Icon name="note" size={19} /><span>{t(lang, row)}</span><span className="chip warn">{t(lang, 'how.1.state')}</span></li>;
  const member = (a: TeamAgent, i: number) => <li key={a.id} className={i ? undefined : 'lead-of'}><FaceImg agent={a} size={54} /><b>{a.name[lang]}</b><small>{i ? t(lang, `work.founding.${i}` as Key) : t(lang, 'how.2.lead')}</small></li>;
  const state = (a: TeamAgent, words: Key, tone?: string) => <li><FaceImg agent={a} size={34} /><span>{a.name[lang]}</span><span className={tone ? `status ${tone}` : 'status'}>{t(lang, words)}</span></li>;
  const bar = (faces: TeamAgent[], name: string) => <div className="win-bar"><span className="stack">{faces.map((a) => <FaceImg key={a.id} agent={a} size={28} />)}</span><b>{name}</b></div>;
  const scenes: [Kind, React.ReactNode][] = [
    ['cloth', <div className="win kit-look">{bar([books], books.name[lang])}<div className="talk"><p className="me">{t(lang, 'how.1.me')}</p><Say lang={lang} agent={books}>{t(lang, 'how.1.says')}<ul className="rows">{bad('how.1.row1')}{bad('how.1.row2')}</ul></Say></div></div>],
    ['wall', <div className="win kit-look">{bar([lead], founders.title[lang])}<ul className="members">{founders.agents.map(member)}</ul></div>],
    ['#6cb7d8', <div className="win kit-look">{bar([lead, books, lawyer], founders.title[lang])}<div className="talk"><p className="me">{t(lang, 'how.3.me')}</p><Say lang={lang} agent={lead}>{t(lang, 'how.3.says', { lawyer: lawyer.name[lang], books: books.name[lang] })}</Say><ul className="rows">{state(lawyer, 'kit.office.working')}{state(books, 'how.3.done', 'done')}{state(people, 'kit.office.free', 'free')}</ul></div></div>],
    ['#b9bec6', <div className="hand"><Phone lang={lang} team={sales} /></div>],
  ];
  return (
    <section id="how" aria-labelledby="how-title">
      <div className="wrap">
        <Head id="how-title" title={t(lang, 'how.title')}>{t(lang, 'how.sub')}</Head>
        <ol className="walk" id="phone">
          {scenes.map(([ground, scene], i) => <li key={i}><div className="step"><span className="nums">{i + 1}</span><h3>{t(lang, `how.${i + 1}` as Key)}</h3><p>{t(lang, `how.${i + 1}.body` as Key)}</p></div><Ground on={ground} id={`scene-${i}`} className="scene" heard={i === 3}>{scene}</Ground></li>)}
        </ol>
      </div>
    </section>
  );
}

function Work({ lang, sales }: { lang: Lang; sales: Team }) {
  const job = (agent: TeamAgent, ask: Key, color: string) => (
    <li className="job" style={{ '--c': color } as React.CSSProperties}><p>{t(lang, 'quote.of', { text: t(lang, ask) })}</p><div><FaceImg agent={agent} size={52} /><span><b>{agent.name[lang]}</b><small>{agent.role[lang]}</small></span></div></li>
  );
  return (
    <section id="work" aria-labelledby="work-title">
      <span className="anchor" id="features" />
      <div className="wrap">
        <Head id="work-title" title={t(lang, 'work.title')}>{t(lang, 'work.sub')}</Head>
        <div className="jobs">
          <h3>{t(lang, 'work.business')}</h3>
          <ul>{job(readStarter('zatca-books'), 'work.vat', '#e2b948')}{job(readStarter('saudi-sales'), 'work.tenders', '#6cb7d8')}{job(roles(sales).writer, 'work.followUp', '#ef9a55')}</ul>
          <h3>{t(lang, 'work.office')}</h3>
          <ul>{job(readStarter('meeting-notes'), 'work.minutes', '#a894e0')}{job(readStarter('sheet-checker'), 'work.sheet', '#4bb5a8')}{job(readStarter('day-planner'), 'work.day', '#7ba7e6')}</ul>
        </div>
      </div>
    </section>
  );
}

function Teams({ lang, teams, founders }: { lang: Lang; teams: Team[]; founders: Team }) {
  return (
    <section id="teams" aria-labelledby="teams-title">
      <div className="wrap">
        <Head id="teams-title" title={t(lang, 'work.teams')}>{t(lang, 'work.counts', { ...counts() })}</Head>
        <House lang={lang} team={founders} page={href(lang, teamPath(founders.id))} />
        <ul className="teams">{teams.filter((x) => x !== founders).map((x) => <li key={x.id}><a href={href(lang, teamPath(x.id))}><b>{x.title[lang]}</b><span className="stack">{x.agents.map((a) => <FaceImg key={a.id} agent={a} size={34} />)}</span></a></li>)}</ul>
      </div>
    </section>
  );
}

const MODES = ['default', 'acceptEdits', 'auto', 'bypassPermissions'] as const;

/** how far each choice opens the door */
const SWING = [16, 46, 78, 112];

function Asks({ lang, writer }: { lang: Lang; writer: TeamAgent }) {
  return (
    <section id="ask" aria-labelledby="ask-title">
      <div className="wrap">
        <Head id="ask-title" title={t(lang, 'ask.title')}>{t(lang, 'ask.sub', { first: t(lang, 'mode.default') })}</Head>
        <ul className="modes">
          {MODES.map((m, i) => (
            <li key={m} className={i ? undefined : 'first'}>
              <Door id={`mode-${i}`} open={SWING[i]!}><FaceImg agent={writer} size={72} /></Door>
              <h3>{t(lang, `mode.${m}`)}{i ? null : <span className="chip">{t(lang, 'ask.start')}</span>}</h3>
              <p>{t(lang, `mode.${m}.desc`)}</p>
            </li>
          ))}
        </ul>
        <div className="undo-card">
          <div><h3>{t(lang, 'undo.title')}</h3><p>{t(lang, 'undo.body', { seconds: FACTS.undo.usual, min: FACTS.undo.min, max: FACTS.undo.max })}</p><p className="small">{t(lang, 'undo.limit', { full: t(lang, 'mode.bypassPermissions') })}</p></div>
          <div className="undo kit-look" aria-hidden="true"><Face face={writer.face} id="undo-face" size={38} state="writing" animate /><p><Bold lang={lang} text="demo.sending" agent={writer} /></p><span className="count nums">{t(lang, 'undo.left', { seconds: FACTS.undo.usual })}</span><span className="btn sm"><Icon name="undo" size={16} />{t(lang, 'demo.undo')}</span></div>
        </div>
      </div>
    </section>
  );
}

/** each tool: its picture, the colour it goes by, and what its example stands on */
const TOOLS = [
  ['office', 'dash', '#dcb583', 'wall'], ['learn', 'brain', '#a894e0', '#a894e0'],
  ['tasks', 'tasks', '#e2b948', '#e2b948'], ['routines', 'routine', '#6cb7d8', '#6cb7d8'], ['pages', 'pages', '#b9bec6', '#b9bec6'],
  ['flows', 'flow', '#e98390', 'cloth'], ['notes', 'note', '#ef9a55', '#ef9a55'],
  ['apps', 'puzzle', '#7ba7e6', '#7ba7e6'], ['models', 'brain', '#4bb5a8', 'wall'],
] as const satisfies readonly (readonly [string, IconName, string, Kind])[];
const APPS = ['Gmail', 'Google Sheets', 'Excel', 'Slack'];
/** the example report: six months' bars, cut out of one length of Sadu. In Arabic the months run from the right */
const BARS = [42, 64, 53, 84, 73, 100];
const bars = (lang: Lang) => `polygon(${(lang === 'ar' ? [...BARS].reverse() : BARS).map((v, i) => { const x = i * 17.4, top = 100 - v; return `${x}% 100%, ${x}% ${top}%, ${x + 13}% ${top}%, ${x + 13}% 100%`; }).join(', ')})`;

function Kit({ lang, sales }: { lang: Lang; sales: Team }) {
  const { finder, writer, quoter, keeper } = roles(sales);
  const minutes = readStarter('meeting-notes'), tenders = readStarter('saudi-sales'), day = readStarter('day-planner');
  // the app's buttons, drawn: they do nothing here
  const Fake = ({ children }: { children: React.ReactNode }) => <span className="btn sm fake" aria-hidden="true">{children}</span>;
  const routine = (agent: TeamAgent, name: Key, when: Key) => <li><FaceImg agent={agent} size={38} /><span>{t(lang, name)}<br /><small>{agent.name[lang]}</small></span><small>{t(lang, when)}</small></li>;
  const state = (agent: TeamAgent, words: Key, tone?: string) => <li><FaceImg agent={agent} size={34} /><span>{agent.name[lang]}</span><span className={tone ? `status ${tone}` : 'status'}>{t(lang, words)}</span></li>;
  const panes: Record<(typeof TOOLS)[number][0], React.ReactNode> = {
    office: <div className="peek"><div className="heads">{[writer, finder, quoter, keeper].map((a) => <FaceImg key={a.id} agent={a} size={58} />)}</div><div className="kit-look shown"><div className="talk"><p className="me">{t(lang, 'kit.office.q')}</p><p>{t(lang, 'kit.office.a')}</p><ul className="rows">{state(writer, 'kit.office.waiting', 'wait')}{state(finder, 'kit.office.working')}{state(quoter, 'kit.office.working')}{state(keeper, 'kit.office.free', 'free')}</ul></div></div></div>,
    learn: <div className="kit-look shown"><div className="talk"><p className="me">{t(lang, 'kit.learn.me')}</p><Say lang={lang} agent={quoter}>{t(lang, 'kit.learn.says')}</Say><ul className="rows"><li><Icon name="brain" size={20} /><span>{t(lang, 'kit.learn.line')}</span><Fake>{t(lang, 'demo.undo')}</Fake></li></ul></div></div>,
    tasks: (
      <ul className="kit-look shown rows">
        <li><i className="ring" /><span>{t(lang, 'kit.tasks.one')}<br /><small>{t(lang, 'kit.tasks.from', { name: minutes.name[lang] })}</small></span><span className="pair"><Fake>{t(lang, 'kit.tasks.keep')}</Fake><Fake>{t(lang, 'kit.tasks.dismiss')}</Fake></span></li>
        <li><i className="ring" /><span>{t(lang, 'kit.tasks.two')}</span><span className="chip warn">{t(lang, 'kit.tasks.today')}</span></li>
        <li><i className="ring" /><span>{t(lang, 'kit.tasks.three')}</span><small>{t(lang, 'kit.tasks.thursday')}</small></li>
        <li><i className="ring done"><Icon name="check" size={13} /></i><span><s>{t(lang, 'kit.tasks.done')}</s></span></li>
      </ul>
    ),
    routines: <ul className="kit-look shown rows">{routine(day, 'kit.routines.brief', 'kit.routines.briefWhen')}{routine(tenders, 'kit.routines.tenders', 'kit.routines.tendersWhen')}{routine(minutes, 'kit.routines.open', 'kit.routines.openWhen')}</ul>,
    flows: <ol className="kit-look steps">{([['mail', null, t(lang, 'kit.flows.one')], [null, quoter, t(lang, 'kit.flows.two', { name: quoter.name[lang] })], ['check', null, t(lang, 'kit.flows.three')], [null, writer, t(lang, 'kit.flows.four', { name: writer.name[lang] })]] as const).map(([icon, agent, words]) => <li key={words}>{agent ? <FaceImg agent={agent} size={44} /> : <i><Icon name={icon!} size={22} /></i>}<b>{words}</b></li>)}</ol>,
    notes: <div className="kit-look leaflet"><b>{t(lang, 'kit.notes.name')}</b><p>{t(lang, 'kit.notes.text')}</p></div>,
    pages: <div className="kit-look shown"><div className="top-line"><b>{t(lang, 'kit.pages.name')}</b><span className="small">{t(lang, 'demo.quote.example')}</span></div><div className="woven" style={{ clipPath: bars(lang) }}><Sadu grid={CLOTH} cell={3} id="report-cloth" fill /></div></div>,
    apps: <div className="hub"><Mark />{APPS.map((x) => <b key={x} className="kit-look">{x}</b>)}</div>,
    models: <ul className="gates">{[t(lang, 'kit.models.free'), 'Claude Code', 'Codex'].map((x, i) => <li key={x}><b>{x}</b><Door id={`gate-${i}`} open={[78, 52, 52][i]!}><Mark /></Door></li>)}</ul>,
  };
  return (
    <section id="office" aria-labelledby="kit-title">
      <div className="wrap">
        <Head id="kit-title" title={t(lang, 'kit.title')} />
        <ul className="bento">
          {TOOLS.map(([id, icon, color, ground]) => (
            <li key={id} className={`tile ${id}`} style={{ '--c': color } as React.CSSProperties}>
              <div className="says"><h3><Badge icon={icon} color={color} />{t(lang, `kit.${id}.title`)}</h3><p>{t(lang, `kit.${id}.body`)}</p></div>
              <Ground on={ground} id={`tile-${id}`} className="show" heard={id === 'apps' || id === 'models'}>{panes[id]}</Ground>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** the free version beside the subscription; a button closes the visitor's computer, and the cloud one carries on */
function Cloud({ lang }: { lang: Lang }) {
  type Row = [Key, string, IconName, string];
  const gets: Row[] = [
    WHOLE_LABIB_IN_CLOUD ? ['whole.get', t(lang, 'whole.get.body'), 'cloud', '#e2b948'] : ['cloud.get.computer', t(lang, 'cloud.get.computer.body'), 'cloud', '#e2b948'],
    ['cloud.get.open', t(lang, 'cloud.get.open.body'), 'laptop', '#6cb7d8'],
    ['cloud.get.channels', t(lang, 'cloud.get.channels.body'), 'chat', '#4bb5a8'],
    ['cloud.get.voice', t(lang, 'cloud.get.voice.body', { ...HOURS, free: FACTS.freeVoiceMinutes }), 'voice', '#a894e0'],
    ['cloud.get.photos', t(lang, 'cloud.get.photos.body', { ...PHOTOS, free: FACTS.freePhotos }), 'image', '#7ba7e6'],
    ['cloud.get.share', t(lang, 'cloud.get.share.body'), 'share', '#ef9a55'],
    ['cloud.get.end', t(lang, WHOLE_LABIB_IN_CLOUD ? 'whole.end.body' : 'cloud.get.end.body', { days: FACTS.keepDays }), 'disk', '#e98390'],
  ];
  const free = ([['when', 'routine', '#e2b948'], ['agents', 'user', '#ef9a55'], ['channels', 'chat', '#4bb5a8'], ['voice', 'voice', '#a894e0'], ['photos', 'image', '#e98390'], ['ai', 'brain', '#7ba7e6']] as const).map(([r, icon, color]): Row => [`row.${r}`, t(lang, `row.${r}.free`, { free: r === 'photos' ? FACTS.freePhotos : FACTS.freeVoiceMinutes }), icon, color]);
  const list = (rows: Row[]) => <ul className="gets">{rows.map(([name, body, icon, color]) => <li key={name}><Badge icon={icon} color={color} /><span><b>{t(lang, name)}</b>{body}</span></li>)}</ul>;
  return (
    <section id="cloud" aria-labelledby="cloud-title">
      <div className="wrap">
        <Head id="cloud-title" title={t(lang, 'cloud.title')}>{t(lang, WHOLE_LABIB_IN_CLOUD ? 'whole.sub' : 'cloud.sub')}</Head>
        <Lid
          lang={lang}
          own={<><div className="sum"><b className="nums">{t(lang, 'cloud.zero')}</b><p>{t(lang, 'cloud.free.note')}</p></div><p><a className="btn" href={href(lang, '/download/')}>{t(lang, 'nav.cta')}</a></p>{list(free)}</>}
          theirs={<><div className="sum"><StarterLine lang={lang} amount={PERSONAL[0]!.monthly} /></div><p><a className="btn main" href={href(lang, '/pricing/')}>{t(lang, 'cloud.cta')}</a></p>{list(gets)}</>}
        />
      </div>
    </section>
  );
}

/** the computers Labib runs on, then what connects to them: ten equal cells, of which the two titles take three */
function Devices({ lang }: { lang: Lang }) {
  const cells = (runs: boolean) => DEVICES.filter((d) => d.runs === runs).map((d) => (
    <li key={d.id} className={d.state === 'devices.soon' ? 'later' : undefined}>
      <a href={href(lang, `/download/#${d.id}`)}>
        <DeviceLogo id={d.id} size={40} />
        <b>{deviceName(lang, d)}</b>
        <small>{t(lang, d.line)}</small>
        <Has lang={lang} state={d.state} />
      </a>
    </li>
  ));
  return (
    <section id="where" aria-labelledby="devices-title">
      <div className="wrap">
        <Head id="devices-title" title={t(lang, 'devices.title')}>{t(lang, 'devices.sub')}</Head>
        <div className="devices">
          <div className="lead-in runs"><Mark /><div><h3 id="devices-run">{t(lang, 'devices.run')}</h3><p>{t(lang, 'devices.run.line')}</p></div></div>
          <ul className="three" aria-labelledby="devices-run">{cells(true)}</ul>
          <div className="lead-in"><div><h3 id="devices-join">{t(lang, 'devices.join')}</h3><p>{t(lang, 'devices.join.line')}</p></div></div>
          <ul className="four" aria-labelledby="devices-join">{cells(false)}</ul>
        </div>
        <p className="center after"><a className="link" href={href(lang, '/download/')}>{t(lang, 'devices.all')}</a></p>
      </div>
    </section>
  );
}

function Questions({ lang }: { lang: Lang }) {
  const params = { minutes: FACTS.freeVoiceMinutes, days: FACTS.refundDays };
  return (
    <section id="faq" aria-labelledby="faq-title">
      <div className="wrap faq">
        <div className="facade">
          <Crest id="faq" />
          <div className="words"><h2 id="faq-title">{t(lang, 'faq.title')}</h2><p><Words text={t(lang, 'faq.sub')} parts={{ email: <Support /> }} /></p><span className="niche" aria-hidden="true"><Mark /></span></div>
        </div>
        <div>{(['free', 'ai', 'apps', 'data', 'hosting', 'arabic', 'os', 'cancel'] as const).map((q) => <details key={q}><summary><span>{t(lang, `faq.${q}.q`)}</span><Icon name="plus" size={20} /></summary><p>{t(lang, `faq.${q}.a`, params)}</p></details>)}</div>
      </div>
    </section>
  );
}

export function HomePage({ lang }: { lang: Lang }) {
  const teams = readTeams();
  const team = (id: string) => teams.find((x) => x.id === id)!;
  // the sales team does the example's job; the Founding team is for this site's main reader, someone starting a business in Saudi Arabia
  const sales = team('sales-floor'), founders = team('founding-team');
  return (
    <>
      <Header lang={lang} path="/" />
      <main id="main" className="lb">
        <Hero lang={lang} sales={sales} founders={founders} />
        <How lang={lang} sales={sales} founders={founders} />
        <Work lang={lang} sales={sales} />
        <Teams lang={lang} teams={teams} founders={founders} />
        <Asks lang={lang} writer={roles(sales).writer} />
        <Kit lang={lang} sales={sales} />
        <Cloud lang={lang} />
        <Devices lang={lang} />
        <Questions lang={lang} />
        <Closing lang={lang} />
      </main>
      <Footer lang={lang} />
    </>
  );
}

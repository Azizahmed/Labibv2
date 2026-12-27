import { AppWindow, Bold, FaceImg, Phone, Ready, roles, Say } from '../Demo';
import { Cast, type Player } from '../Cast';
import { Door } from '../Door';
import { Face } from '../Face';
import { Footer, Header } from '../Chrome';
import { House } from '../House';
import { Icon } from '../Icon';
import type { IconName } from '../icons';
import { Lid } from '../Lid';
import { Sadu } from '../Sadu';
import { Stage } from '../Stage';
import { StarterLine } from '../StarterPrice';
import { Support, Words } from '../Words';
import { counts, faceSrc, readStarter, readTeams, type Team, type TeamAgent } from '@/lib/catalogue';
import { FACTS } from '@/lib/facts';
import { PERSONAL } from '@/lib/plans';
import { CLOTH } from '@/lib/sadu';
import { DOWNLOADS, href } from '@/lib/site';
import { t, type Key, type Lang } from '@/lib/strings';
import { WHOLE_LABIB_IN_CLOUD } from '@/lib/switches';

const HOURS = { min: PERSONAL[0]!.voiceHours, max: PERSONAL.at(-1)!.voiceHours };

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
const PLACES = [[3, 14, 84, '#6cb7d8'], [90, 13, 80, '#74bd83'], [10, 42, 66, '#e2b948'], [84, 42, 62, '#4bb5a8'], [1, 63, 58, '#7ba7e6'], [94, 62, 60, '#a894e0'], [9, 87, 68, '#e98390'], [84, 88, 64, '#ef9a55']] as const;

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
  const scenes = [
    <div key="1" className="win kit-look">{bar([books], books.name[lang])}<div className="talk"><p className="me">{t(lang, 'how.1.me')}</p><Say lang={lang} agent={books}>{t(lang, 'how.1.says')}<ul className="rows">{bad('how.1.row1')}{bad('how.1.row2')}</ul></Say></div></div>,
    <div key="2" className="win kit-look">{bar([lead], founders.title[lang])}<ul className="members">{founders.agents.map(member)}</ul></div>,
    <div key="3" className="win kit-look">{bar([lead, books, lawyer], founders.title[lang])}<div className="talk"><p className="me">{t(lang, 'how.3.me')}</p><Say lang={lang} agent={lead}>{t(lang, 'how.3.says', { lawyer: lawyer.name[lang], books: books.name[lang] })}</Say><ul className="rows">{state(lawyer, 'kit.office.working')}{state(books, 'how.3.done', 'done')}{state(people, 'kit.office.free', 'free')}</ul></div></div>,
    <div key="4" className="hand"><Phone lang={lang} team={sales} /></div>,
  ];
  return (
    <section id="how" aria-labelledby="how-title">
      <div className="wrap">
        <Head id="how-title" title={t(lang, 'how.title')}>{t(lang, 'how.sub')}</Head>
        <ol className="walk" id="phone">
          {scenes.map((scene, i) => <li key={i}><div className="step"><span className="nums">{i + 1}</span><h3>{t(lang, `how.${i + 1}` as Key)}</h3><p>{t(lang, `how.${i + 1}.body` as Key)}</p></div><div className="scene" aria-hidden={i < 3 || undefined}>{scene}</div></li>)}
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
          <ul>{job(readStarter('zatca-books'), 'work.vat', '#74bd83')}{job(readStarter('saudi-sales'), 'work.tenders', '#6cb7d8')}{job(roles(sales).writer, 'work.followUp', '#ef9a55')}</ul>
          <h3>{t(lang, 'work.office')}</h3>
          <ul>{job(readStarter('meeting-notes'), 'work.minutes', '#a894e0')}{job(readStarter('sheet-checker'), 'work.sheet', '#4bb5a8')}{job(readStarter('day-planner'), 'work.day', '#e2b948')}</ul>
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
        <House lang={lang} team={founders} />
        <ul className="teams">{teams.filter((x) => x !== founders).map((x) => <li key={x.id}><b>{x.title[lang]}</b><span className="stack">{x.agents.map((a) => <FaceImg key={a.id} agent={a} size={34} />)}</span></li>)}</ul>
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

const TOOLS = [['office', 'dash'], ['learn', 'brain'], ['tasks', 'tasks'], ['routines', 'routine'], ['pages', 'pages'], ['flows', 'flow'], ['notes', 'note']] as const satisfies readonly (readonly [string, IconName])[];
const APPS = ['Gmail', 'Google Sheets', 'Excel', 'Slack'];

function Kit({ lang, sales }: { lang: Lang; sales: Team }) {
  const { finder, writer, quoter, keeper } = roles(sales);
  const minutes = readStarter('meeting-notes'), tenders = readStarter('saudi-sales'), day = readStarter('day-planner');
  // the app's buttons, drawn: they do nothing here
  const Fake = ({ children }: { children: React.ReactNode }) => <span className="btn sm fake" aria-hidden="true">{children}</span>;
  const routine = (agent: TeamAgent, name: Key, when: Key) => <li><FaceImg agent={agent} size={38} /><span>{t(lang, name)}<br /><small>{agent.name[lang]}</small></span><small>{t(lang, when)}</small></li>;
  const state = (agent: TeamAgent, words: Key, tone?: string) => <li><FaceImg agent={agent} size={34} /><span>{agent.name[lang]}</span><span className={tone ? `status ${tone}` : 'status'}>{t(lang, words)}</span></li>;
  const panes: Record<(typeof TOOLS)[number][0], React.ReactNode> = {
    office: <div className="talk"><p className="me">{t(lang, 'kit.office.q')}</p><p>{t(lang, 'kit.office.a')}</p><ul className="rows">{state(writer, 'kit.office.waiting', 'wait')}{state(finder, 'kit.office.working')}{state(quoter, 'kit.office.working')}{state(keeper, 'kit.office.free', 'free')}</ul></div>,
    learn: <div className="talk"><p className="me">{t(lang, 'kit.learn.me')}</p><Say lang={lang} agent={quoter}>{t(lang, 'kit.learn.says')}</Say><ul className="rows"><li><Icon name="brain" size={20} /><span>{t(lang, 'kit.learn.line')}</span><Fake>{t(lang, 'demo.undo')}</Fake></li></ul></div>,
    tasks: (
      <ul className="rows">
        <li><i className="ring" /><span>{t(lang, 'kit.tasks.one')}<br /><small>{t(lang, 'kit.tasks.from', { name: minutes.name[lang] })}</small></span><span className="pair"><Fake>{t(lang, 'kit.tasks.keep')}</Fake><Fake>{t(lang, 'kit.tasks.dismiss')}</Fake></span></li>
        <li><i className="ring" /><span>{t(lang, 'kit.tasks.two')}</span><span className="chip warn">{t(lang, 'kit.tasks.today')}</span></li>
        <li><i className="ring" /><span>{t(lang, 'kit.tasks.three')}</span><small>{t(lang, 'kit.tasks.thursday')}</small></li>
        <li><i className="ring done"><Icon name="check" size={13} /></i><span><s>{t(lang, 'kit.tasks.done')}</s></span></li>
      </ul>
    ),
    routines: <ul className="rows">{routine(day, 'kit.routines.brief', 'kit.routines.briefWhen')}{routine(tenders, 'kit.routines.tenders', 'kit.routines.tendersWhen')}{routine(minutes, 'kit.routines.open', 'kit.routines.openWhen')}</ul>,
    flows: <ol className="steps">{[t(lang, 'kit.flows.one'), t(lang, 'kit.flows.two', { name: quoter.name[lang] }), t(lang, 'kit.flows.three'), t(lang, 'kit.flows.four', { name: writer.name[lang] })].map((s, i) => <li key={s}>{i ? <Icon name="arrow" size={20} flip /> : null}<span>{s}</span></li>)}</ol>,
    notes: <div className="card paper"><b>{t(lang, 'kit.notes.name')}</b><p>{t(lang, 'kit.notes.text')}</p></div>,
    pages: <div className="card paper"><div className="top-line"><b>{t(lang, 'kit.pages.name')}</b><span className="small">{t(lang, 'demo.quote.example')}</span></div><svg className="bars" viewBox="0 0 386 120" preserveAspectRatio="none" aria-hidden="true">{[46, 70, 58, 92, 80, 110].map((v, i) => <rect key={v} x={i * 68} y={120 - v} width="46" height={v} rx="5" fill="var(--sage)" opacity={i === 5 ? undefined : 0.55} />)}</svg></div>,
  };
  const names = (list: string[]) => <ul className="names">{list.map((x) => <li key={x}>{x}</li>)}</ul>;
  const tile = (id: string, icon: IconName, inside: React.ReactNode) => <li key={id} className={`tile ${id}`}><h3><Icon name={icon} size={21} />{t(lang, `kit.${id}.title` as Key)}</h3><p>{t(lang, `kit.${id}.body` as Key)}</p>{inside}</li>;
  return (
    <section id="office" aria-labelledby="kit-title">
      <div className="wrap">
        <Head id="kit-title" title={t(lang, 'kit.title')} />
        <ul className="bento">
          {TOOLS.map(([id, icon]) => tile(id, icon, <div className="kit-look shown">{panes[id]}</div>))}
          {tile('apps', 'puzzle', names(APPS))}
          {tile('models', 'brain', names([t(lang, 'kit.models.free'), 'Claude Code', 'Codex']))}
        </ul>
      </div>
    </section>
  );
}

/** the free version beside the subscription; a button closes the visitor's computer, and the cloud one carries on */
function Cloud({ lang }: { lang: Lang }) {
  const gets: [Key, string][] = [
    WHOLE_LABIB_IN_CLOUD ? ['whole.get', t(lang, 'whole.get.body')] : ['cloud.get.computer', t(lang, 'cloud.get.computer.body')],
    ['cloud.get.open', t(lang, 'cloud.get.open.body')],
    ['cloud.get.channels', t(lang, 'cloud.get.channels.body')],
    ['cloud.get.voice', t(lang, 'cloud.get.voice.body', { ...HOURS, free: FACTS.freeVoiceMinutes })],
    ['cloud.get.share', t(lang, 'cloud.get.share.body')],
    ['cloud.get.end', t(lang, WHOLE_LABIB_IN_CLOUD ? 'whole.end.body' : 'cloud.get.end.body', { days: FACTS.keepDays })],
  ];
  const free = (['when', 'agents', 'channels', 'voice', 'ai'] as const).map((r): [Key, string] => [`row.${r}`, t(lang, `row.${r}.free`, { free: FACTS.freeVoiceMinutes })]);
  const list = (rows: [Key, string][]) => <ul className="gets">{rows.map(([name, body]) => <li key={name}><Icon name="check" size={18} /><span><b>{t(lang, name)}</b>{body}</span></li>)}</ul>;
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

function Devices({ lang }: { lang: Lang }) {
  const dev = (icon: IconName, name: string, line: Key, state: Key, on = true) => <li className={on ? undefined : 'later'}><Icon name={icon} size={30} /><b>{name}</b><small>{t(lang, line)}</small><Ready on={on}>{t(lang, state)}</Ready></li>;
  return (
    <section id="where" aria-labelledby="devices-title">
      <div className="wrap">
        <Head id="devices-title" title={t(lang, 'devices.title')}>{t(lang, 'devices.sub')}</Head>
        <ul className="dev-list">
          {dev('laptop', 'Windows', 'devices.windows', 'devices.now')}
          {dev('laptop', 'Linux', 'devices.linux', 'devices.now')}
          {dev('phone', 'Android', 'devices.android', 'devices.now')}
          {dev('cloud', t(lang, 'devices.web'), 'devices.web.line', 'devices.subscribers')}
          {dev('puzzle', t(lang, 'devices.chrome'), 'devices.chrome.line', 'devices.soon', false)}
          {dev('phone', 'iPhone', 'devices.iphone.line', 'devices.soon', false)}
        </ul>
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
        <div className="words"><h2 id="faq-title">{t(lang, 'faq.title')}</h2><p><Words text={t(lang, 'faq.sub')} parts={{ email: <Support /> }} /></p></div>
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
      <main id="main" className="lb" data-look="auto">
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

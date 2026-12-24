import { AppWindow, Bold, FaceImg, Peek, Phone, Ready, roles, Say } from '../Demo';
import { Face } from '../Face';
import { Footer, Header } from '../Chrome';
import { Icon } from '../Icon';
import type { IconName } from '../icons';
import { Lid } from '../Lid';
import { Stage } from '../Stage';
import { StarterLine } from '../StarterPrice';
import { Support, Words } from '../Words';
import { counts, readStarter, readTeams, type Team, type TeamAgent } from '@/lib/catalogue';
import { FACTS } from '@/lib/facts';
import { PERSONAL } from '@/lib/plans';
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

/** the last thing on every page about Labib: its face, and the way in */
export function Closing({ lang }: { lang: Lang }) {
  return (
    <section className="facewall" aria-labelledby="closing-title">
      <div className="in">
        <span className="eye-tall" aria-hidden="true" />
        <div className="mid">
          <h2 id="closing-title">{t(lang, 'closing.title')}</h2>
          <GetLabib lang={lang} />
          <p>{t(lang, 'closing.free')}</p>
        </div>
        <span className="eye-tall" aria-hidden="true" />
      </div>
    </section>
  );
}

function Hero({ lang, sales }: { lang: Lang; sales: Team }) {
  return (
    <section className="hero" id="top" aria-labelledby="hero-title">
      <div className="wrap">
        <div className="hero-words">
          <h1 id="hero-title">{t(lang, 'hero.title')}</h1>
          <div className="side">
            <p className="lead">{t(lang, 'hero.sub')}</p>
            <div className="acts">
              <GetLabib lang={lang} />
              <a className="link" href={href(lang, '/pricing/')}>{t(lang, 'hero.plans')}</a>
            </div>
            <p className="small">{t(lang, 'hero.free')}</p>
          </div>
        </div>
        <Stage seconds={FACTS.undo.usual}>
          <Peek team={sales} />
          <AppWindow lang={lang} team={sales} />
        </Stage>
        <p className="small example needs-js">{t(lang, 'demo.hint')}</p>
      </div>
    </section>
  );
}

/** the team for this site's main reader: someone starting a business in Saudi Arabia */
function Founding({ lang, team }: { lang: Lang; team: Team }) {
  return (
    <div className="found">
      <div className="words"><p className="small">{t(lang, 'work.founding')}</p><h4>{team.title[lang]}</h4><p>{team.about[lang]}</p></div>
      <ul>{team.agents.map((a, i) => <li key={a.id}><FaceImg agent={a} size={58} /><span><b>{a.name[lang]}</b><small>{t(lang, `work.founding.${i}` as Key)}</small></span></li>)}</ul>
    </div>
  );
}

function Work({ lang, teams, sales }: { lang: Lang; teams: Team[]; sales: Team }) {
  const job = (agent: TeamAgent, ask: Key) => (
    <li className="job"><FaceImg agent={agent} size={62} /><div><p>{t(lang, 'quote.of', { text: t(lang, ask) })}</p><small>{agent.name[lang]}{lang === 'ar' ? '، ' : ', '}{agent.role[lang]}</small></div></li>
  );
  return (
    <section id="work" aria-labelledby="work-title">
      <span className="anchor" id="features" />
      <div className="wrap">
        <div className="head"><h2 id="work-title">{t(lang, 'work.title')}</h2><p className="lead">{t(lang, 'work.sub')}</p></div>
        <div className="jobs">
          <div><h3>{t(lang, 'work.business')}</h3><ul>{job(readStarter('zatca-books'), 'work.vat')}{job(readStarter('saudi-sales'), 'work.tenders')}{job(roles(sales).writer, 'work.followUp')}</ul></div>
          <div><h3>{t(lang, 'work.office')}</h3><ul>{job(readStarter('meeting-notes'), 'work.minutes')}{job(readStarter('sheet-checker'), 'work.sheet')}{job(readStarter('day-planner'), 'work.day')}</ul></div>
        </div>
        <h3 className="teams-head" id="teams">{t(lang, 'work.teams')}</h3>
        <Founding lang={lang} team={teams.find((x) => x.id === 'founding-team')!} />
        <ul className="teams">{teams.filter((x) => x.id !== 'founding-team').map((x) => <li key={x.id}><b>{x.title[lang]}</b><span className="row">{x.agents.map((a) => <FaceImg key={a.id} agent={a} size={40} />)}</span></li>)}</ul>
        <div className="teams-note"><p className="lead">{t(lang, 'work.counts', { ...counts() })}</p><a className="btn" href={href(lang, '/download/')}>{t(lang, 'work.cta')}</a></div>
      </div>
    </section>
  );
}

const MODES = ['default', 'acceptEdits', 'auto', 'bypassPermissions'] as const;

function Asks({ lang, writer }: { lang: Lang; writer: TeamAgent }) {
  return (
    <section aria-labelledby="ask-title">
      <div className="wrap two">
        <div>
          <div className="head"><h2 id="ask-title">{t(lang, 'ask.title')}</h2><p className="lead">{t(lang, 'ask.sub', { first: t(lang, 'mode.default') })}</p></div>
          <div className="undo" aria-hidden="true"><Face face={writer.face} id="undo-face" size={38} state="writing" animate /><p><Bold lang={lang} text="demo.sending" agent={writer} /></p><span className="count nums">{t(lang, 'undo.left', { seconds: FACTS.undo.usual })}</span><span className="btn sm"><Icon name="undo" size={16} />{t(lang, 'demo.undo')}</span></div>
          <div className="undo-more"><p>{t(lang, 'undo.body', { seconds: FACTS.undo.usual, min: FACTS.undo.min, max: FACTS.undo.max })}</p><p className="small">{t(lang, 'undo.limit', { full: t(lang, 'mode.bypassPermissions') })}</p></div>
        </div>
        <ul className="modes">
          {MODES.map((m, i) => <li key={m} className={i ? undefined : 'first'}><b>{t(lang, `mode.${m}`)}{i ? null : <span className="chip">{t(lang, 'ask.start')}</span>}</b><span>{t(lang, `mode.${m}.desc`)}</span></li>)}
        </ul>
      </div>
    </section>
  );
}

const TOOLS = [['office', 'dash'], ['learn', 'brain'], ['tasks', 'tasks'], ['routines', 'routine'], ['flows', 'flow'], ['notes', 'note'], ['pages', 'pages']] as const satisfies readonly (readonly [string, IconName])[];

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
    pages: <div className="card paper"><div className="top-line"><b>{t(lang, 'kit.pages.name')}</b><span className="small">{t(lang, 'demo.quote.example')}</span></div><svg className="bars" viewBox="0 0 400 120" aria-hidden="true">{[46, 70, 58, 92, 80, 110].map((v, i) => <rect key={v} x={i * 68} y={120 - v} width="46" height={v} rx="5" fill="var(--sage)" opacity={i === 5 ? undefined : 0.55} />)}</svg></div>,
  };
  return (
    <section id="office" aria-labelledby="kit-title">
      <div className="wrap">
        <div className="head"><h2 id="kit-title">{t(lang, 'kit.title')}</h2></div>
        <div className="kit">
          <fieldset className="kit-nav">
            <legend className="sr">{t(lang, 'kit.label')}</legend>
            {TOOLS.map(([id, icon], i) => <label key={id}><input type="radio" name="kit" value={id} defaultChecked={i === 0} /><Icon name={icon} size={19} />{t(lang, `kit.${id}`)}</label>)}
          </fieldset>
          <div>{TOOLS.map(([id]) => <div key={id} className={`pane ${id}`}><h3>{t(lang, `kit.${id}.title`)}</h3><p>{t(lang, `kit.${id}.body`)}</p>{panes[id]}</div>)}</div>
        </div>
      </div>
    </section>
  );
}

function Cloud({ lang }: { lang: Lang }) {
  const gets: [Key, string][] = [
    WHOLE_LABIB_IN_CLOUD ? ['whole.get', t(lang, 'whole.get.body')] : ['cloud.get.computer', t(lang, 'cloud.get.computer.body')],
    ['cloud.get.open', t(lang, 'cloud.get.open.body')],
    ['cloud.get.channels', t(lang, 'cloud.get.channels.body')],
    ['cloud.get.voice', t(lang, 'cloud.get.voice.body', { ...HOURS, free: FACTS.freeVoiceMinutes })],
    ['cloud.get.share', t(lang, 'cloud.get.share.body')],
    ['cloud.get.end', t(lang, WHOLE_LABIB_IN_CLOUD ? 'whole.end.body' : 'cloud.get.end.body', { days: FACTS.keepDays })],
  ];
  return (
    <section className="night" id="cloud" aria-labelledby="cloud-title">
      <div className="wrap">
        <div className="head"><h2 id="cloud-title">{t(lang, 'cloud.title')}</h2><p className="lead">{t(lang, WHOLE_LABIB_IN_CLOUD ? 'whole.sub' : 'cloud.sub')}</p></div>
        <Lid lang={lang} />
        <ul className="gets">{gets.map(([name, body]) => <li key={name}><b>{t(lang, name)}</b><span>{body}</span></li>)}</ul>
        <div className="night-foot"><a className="btn main" href={href(lang, '/pricing/')}>{t(lang, 'cloud.cta')}</a><StarterLine lang={lang} amount={PERSONAL[0]!.monthly} /></div>
      </div>
    </section>
  );
}

function Devices({ lang, sales }: { lang: Lang; sales: Team }) {
  const dev = (icon: IconName, name: string, line: Key, state: Key, on = true) => <li><Icon name={icon} size={26} /><b>{name}</b><Ready on={on}>{t(lang, state)}</Ready><small>{t(lang, line)}</small></li>;
  return (
    <section id="phone" aria-labelledby="devices-title">
      <div className="wrap devs">
        <div>
          <div className="head"><h2 id="devices-title">{t(lang, 'devices.title')}</h2><p className="lead">{t(lang, 'devices.sub')}</p></div>
          <ul className="dev-list" id="where">
            {dev('laptop', 'Windows', 'devices.windows', 'devices.now')}
            {dev('phone', 'Android', 'devices.android', 'devices.now')}
            {dev('cloud', t(lang, 'devices.web'), 'devices.web.line', 'devices.subscribers')}
            {dev('puzzle', t(lang, 'devices.chrome'), 'devices.chrome.line', 'devices.soon', false)}
            {dev('phone', 'iPhone', 'devices.iphone.line', 'devices.soon', false)}
          </ul>
          <p style={{ marginTop: 18 }}><a className="link" href={href(lang, '/download/')}>{t(lang, 'devices.all')}</a></p>
        </div>
        <Phone lang={lang} team={sales} />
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
  const sales = teams.find((x) => x.id === 'sales-floor')!;
  return (
    <>
      <Header lang={lang} path="/" />
      <main id="main" className="lb" data-look="auto">
        <Hero lang={lang} sales={sales} />
        <Work lang={lang} teams={teams} sales={sales} />
        <Asks lang={lang} writer={roles(sales).writer} />
        <Kit lang={lang} sales={sales} />
        <Cloud lang={lang} />
        <Devices lang={lang} sales={sales} />
        <Questions lang={lang} />
        <Closing lang={lang} />
      </main>
      <Footer lang={lang} />
    </>
  );
}

import { Face } from '../Face';
import { Halftone } from '../Halftone';
import { Arrow, Check, Footer, Header } from '../Chrome';
import { StarterTag } from '../StarterPrice';
import { readTeam, readTeams, type Team } from '@/lib/catalogue';
import { PERSONAL } from '@/lib/plans';
import { DOWNLOADS, href, SUPPORT_EMAIL, WEB_APP } from '@/lib/site';
import { t, tn, type Key, type Lang } from '@/lib/strings';
import { DEFAULT_FACE } from '@labib/avatar/core';

const OWL = DEFAULT_FACE;

/** the hero's window: a hired team's room, its agents at work, and one waiting for the person's OK */
function RoomMock({ lang, team }: { lang: Lang; team: Team }) {
  const states: { state: 'writing' | 'thinking' | 'notification' | 'idle'; label: Key }[] = [
    { state: 'writing', label: 'hero.state.working' },
    { state: 'notification', label: 'hero.state.waiting' },
    { state: 'thinking', label: 'hero.state.working' },
    { state: 'idle', label: 'hero.state.ready' },
    { state: 'writing', label: 'hero.state.working' },
  ];
  const asker = team.agents[1]!;
  return (
    <figure className="room" aria-label={t(lang, 'hero.mockLabel')}>
      <div className="room-head">
        <span className="room-dots" aria-hidden="true"><i /><i /><i /></span>
        <b>{t(lang, 'hero.room')} · {team.title[lang]}</b>
      </div>
      <ul className="room-grid">
        {team.agents.map((a, i) => {
          const s = states[i % states.length]!;
          return (
            <li key={a.name.en} className="room-agent" data-state={s.state}>
              <Face face={a.face} id={`room-${i}`} size={44} state={s.state} animate={s.state !== 'idle'} />
              <span className="room-name">{a.name[lang]}</span>
              <span className="room-role">{a.role[lang]}</span>
              <span className="room-state">{t(lang, s.label)}</span>
            </li>
          );
        })}
      </ul>
      <div className="approval">
        <Face face={asker.face} id="room-ask" size={30} state="notification" animate />
        <span>{t(lang, 'hero.ask', { name: asker.name[lang] })}</span>
        <span className="approval-btns" aria-hidden="true">
          <span className="chip chip-solid">{t(lang, 'hero.allow')}</span>
          <span className="chip">{t(lang, 'hero.notNow')}</span>
        </span>
      </div>
    </figure>
  );
}

function OfficeMock({ lang, team }: { lang: Lang; team: Team }) {
  const rows: { status: Key; tone: string }[] = [
    { status: 'office.status.working', tone: 'work' },
    { status: 'office.status.waiting', tone: 'wait' },
    { status: 'office.status.working', tone: 'work' },
    { status: 'office.status.free', tone: 'free' },
  ];
  return (
    <figure className="desk" aria-label={t(lang, 'office.mockLabel')}>
      <p className="bubble bubble-me">{t(lang, 'office.q')}</p>
      <div className="bubble bubble-om">
        <span className="om-who"><Face face={OWL} id="desk-om" size={28} state="writing" animate />{t(lang, 'nav.office')}</span>
        <p>{t(lang, 'office.a')}</p>
        <table>
          <thead><tr><th scope="col">{t(lang, 'office.col.agent')}</th><th scope="col">{t(lang, 'office.col.status')}</th></tr></thead>
          <tbody>
            {rows.map((r, i) => {
              const a = team.agents[i]!;
              return (
                <tr key={a.name.en}>
                  <td><span className="desk-agent"><Face face={a.face} id={`desk-${i}`} size={22} />{a.name[lang]}</span></td>
                  <td><span className={`status status-${r.tone}`}>{t(lang, r.status)}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="card-ok">
        <small>{t(lang, 'office.card.label')}</small>
        <p>{t(lang, 'office.card.text')}</p>
        <span className="approval-btns" aria-hidden="true">
          <span className="chip chip-solid">{t(lang, 'hero.allow')}</span>
          <span className="chip">{t(lang, 'office.card.reject')}</span>
        </span>
      </div>
    </figure>
  );
}

function PhoneMock({ lang, team }: { lang: Lang; team: Team }) {
  const lines: Key[] = ['phone.mock.line1', 'phone.mock.line2', 'phone.mock.line3'];
  return (
    <figure className="phone" aria-label={t(lang, 'phone.mockLabel')}>
      <div className="phone-screen">
        <div className="phone-bar"><b>{t(lang, 'phone.mock.title')}</b></div>
        <ul>
          <li>
            <Face face={OWL} id="ph-om" size={36} />
            <span><b>{t(lang, 'nav.office')}</b><small>{t(lang, 'office.a')}</small></span>
          </li>
          {lines.map((line, i) => {
            const a = team.agents[i + 1]!;
            return (
              <li key={line}>
                <Face face={a.face} id={`ph-${i}`} size={36} state={i === 1 ? 'notification' : 'idle'} animate={i === 1} />
                <span><b>{a.name[lang]}</b><small>{t(lang, line)}</small></span>
                {i === 1 ? <em className="needs">{t(lang, 'phone.mock.needs')}</em> : null}
              </li>
            );
          })}
        </ul>
      </div>
    </figure>
  );
}

const FEATURES: { key: 'team' | 'ai' | 'apps' | 'computer' | 'approvals' | 'data'; face: number }[] = [
  { key: 'team', face: 0 }, { key: 'ai', face: 1 }, { key: 'apps', face: 2 },
  { key: 'computer', face: 3 }, { key: 'approvals', face: 4 }, { key: 'data', face: 0 },
];

export function HomePage({ lang }: { lang: Lang }) {
  const teams = readTeams();
  const office = readTeam('operations-office');
  const lead = office.agents[office.lead - 1]!;
  const featureFaces = readTeam('creative-agency').agents;
  const email = <a href={`mailto:${SUPPORT_EMAIL}`} dir="ltr" className="email">{SUPPORT_EMAIL}</a>;
  const [faqBefore, faqAfter] = t(lang, 'faq.sub', { email: '\u0000' }).split('\u0000');
  const [hostBefore, hostAfter] = t(lang, 'hosting.business', { email: '\u0000' }).split('\u0000');
  const [webBefore, webAfter] = t(lang, 'where.web', { link: '\u0000' }).split('\u0000');
  return (
    <>
      <Header lang={lang} path="/" />
      <main id="main">
        <section className="hero" id="top">
          <div className="hero-card">
            <Halftone className="hero-dust" colors={['#1d2a1e', '#263727']} cell={5} dot="round" seed={4} scale={26} shape="corners" bias={-0.1} />
            <Halftone className="hero-rise" colors={['#273928', '#446145', '#7ea07e', '#dfb35c']} cell={6} dot="round" seed={9} shape="rise" scale={18} bias={-0.14} />
            <div className="hero-copy reveal">
              <p className="offer"><span><i />{t(lang, 'hero.kicker')}</span><StarterTag lang={lang} amount={PERSONAL[0]!.monthly} /></p>
              <h1>
                <span>{t(lang, 'hero.title1')}</span>
                <span className="grad">{t(lang, 'hero.title2')}</span>
              </h1>
              <p className="hero-sub">{t(lang, 'hero.sub')}</p>
              <div className="hero-actions">
                <a className="button button-light button-lg" href={href(lang, '/download/')}>{t(lang, 'nav.cta')} <Arrow /></a>
                <a className="button button-gold button-lg" href={href(lang, '/account/')}>{t(lang, 'hero.ctaPortal')}</a>
                <a className="button button-ghost button-lg" href={href(lang, '/pricing/')}>{t(lang, 'hero.ctaPricing')}</a>
              </div>
              <p className="hero-note">{t(lang, 'hero.note')}</p>
            </div>
            <div className="hero-shot reveal-2">
              <RoomMock lang={lang} team={office} />
            </div>
          </div>
        </section>

        <div className="rail">
          <section id="features" aria-labelledby="features-title">
            <div className="row-head">
              <p className="kicker">{t(lang, 'features.kicker')}</p>
              <h2 id="features-title">{t(lang, 'features.title')}</h2>
              <p>{t(lang, 'features.sub')}</p>
            </div>
            <ul className="cards">
              {FEATURES.map((f, i) => (
                <li key={f.key} className="card">
                  <Face face={f.key === 'data' ? OWL : featureFaces[f.face]!.face} id={`feat-${i}`} size={40} />
                  <h3>{t(lang, `features.${f.key}.title`)}</h3>
                  <p>{t(lang, `features.${f.key}.body`)}</p>
                </li>
              ))}
            </ul>
            <ul className="saudi">
              {(['saudi.arabic', 'saudi.riyals', 'saudi.support'] as const).map((k) => <li key={k}><Check />{t(lang, k)}</li>)}
            </ul>
          </section>

          <section id="teams" aria-labelledby="teams-title">
            <div className="row-head">
              <p className="kicker">{t(lang, 'teams.kicker')}</p>
              <h2 id="teams-title">{t(lang, 'teams.title')}</h2>
              <p>{t(lang, 'teams.sub')}</p>
            </div>
            <div className="saudi-spotlight">
              <div className="saudi-spotlight-copy">
                <span className="saudi-spotlight-badge">{t(lang, 'saudi.agentsBadge')}</span>
                <h3>{t(lang, 'saudi.agentsTitle')}</h3>
                <p>{t(lang, 'saudi.agentsSub')}</p>
              </div>
              <a className="button button-light" href={href(lang, '/download/')}>{t(lang, 'nav.cta')} <Arrow /></a>
            </div>
            <ul className="teams">
              {teams.map((team) => (
                <li key={team.id} className="team">
                  <span className="team-faces">
                    {team.agents.map((a, i) => <Face key={i} face={a.face} id={`t-${team.id}-${i}`} size={34} />)}
                  </span>
                  <h3>{team.title[lang]}</h3>
                  <p>{team.description[lang]}</p>
                  <small>{tn(lang, 'teams.agents', team.agents.length)}</small>
                </li>
              ))}
            </ul>
            <div className="teams-foot">
              <p>{t(lang, 'teams.example', { team: office.title[lang], lead: lead.name[lang], role: lead.role[lang] })}</p>
              <p>{t(lang, 'teams.starters')}</p>
            </div>
          </section>
        </div>

        <section className="band" id="office" aria-labelledby="office-title">
          <div className="band-in">
            <div className="band-copy">
              <p className="kicker">{t(lang, 'office.kicker')}</p>
              <h2 id="office-title">{t(lang, 'office.title')}</h2>
              <p>{t(lang, 'office.sub')}</p>
              <ul>
                {(['office.sees', 'office.acts', 'office.never', 'office.voice'] as const).map((k) => <li key={k}><Check />{t(lang, k)}</li>)}
              </ul>
            </div>
            <div className="band-shot">
              <Halftone colors={['#243525', '#324833', '#466147']} cell={5} dot="round" seed={51} scale={16} bias={0.04} />
              <OfficeMock lang={lang} team={office} />
            </div>
          </div>
        </section>

        <div className="rail">
          <section id="phone" className="split" aria-labelledby="phone-title">
            <div className="split-copy">
              <p className="kicker">{t(lang, 'phone.kicker')}</p>
              <h2 id="phone-title">{t(lang, 'phone.title')}</h2>
              <p>{t(lang, 'phone.sub')}</p>
              <ul className="ticks">
                {(['phone.pair', 'phone.chats', 'phone.voice', 'phone.e2e'] as const).map((k) => <li key={k}><Check />{t(lang, k)}</li>)}
              </ul>
              <div className="actions">
                <a className="button button-lg" href={DOWNLOADS.android.url}>{t(lang, 'phone.cta')}</a>
                <span className="soon">{t(lang, 'phone.ios')}</span>
              </div>
            </div>
            <div className="split-shot">
              <PhoneMock lang={lang} team={office} />
            </div>
          </section>

          <section id="where" aria-labelledby="where-title">
            <div className="row-head">
              <p className="kicker">{t(lang, 'where.kicker')}</p>
              <h2 id="where-title">{t(lang, 'where.title')}</h2>
            </div>
            <div className="where">
              <div className="card">
                <h3>{t(lang, 'where.free.title')}</h3>
                <p>{t(lang, 'where.free.body')}</p>
              </div>
              <div className="card card-accent">
                <h3>{t(lang, 'where.cloud.title', { price: PERSONAL[0]!.monthly })}</h3>
                <p>{t(lang, 'where.cloud.body')}</p>
              </div>
            </div>
            <div className="where-notes">
              <p>{t(lang, 'hosting.where')} {hostBefore}{email}{hostAfter}</p>
              <p>{webBefore}<a href={WEB_APP.url} dir="ltr" className="email">{WEB_APP.label}</a>{webAfter}</p>
            </div>
            <p className="center"><a className="arrow-link" href={href(lang, '/pricing/')}>{t(lang, 'where.compare')} <Arrow /></a></p>
          </section>

          <section className="faq-wrap" id="faq" aria-labelledby="faq-title">
            <div className="row-head">
              <h2 id="faq-title">{t(lang, 'faq.title')}</h2>
              <p>{faqBefore}{email}{faqAfter}</p>
            </div>
            <div className="faq">
              {(['free', 'ai', 'data', 'hosting', 'os', 'phone', 'arabic', 'cancel'] as const).map((k) => (
                <details key={k}>
                  <summary>{t(lang, `faq.${k}.q`)}</summary>
                  <p>{t(lang, `faq.${k}.a`)}</p>
                </details>
              ))}
            </div>
          </section>

          <section className="closing" aria-labelledby="closing-title">
            <div className="parade" aria-hidden="true">
              <Face face={OWL} id="parade-om" size={48} animate />
              {office.agents.map((a, i) => <Face key={i} face={a.face} id={`parade-${i}`} size={42} />)}
            </div>
            <h2 id="closing-title">{t(lang, 'closing.title')} <span className="grad-dark">{t(lang, 'closing.title2')}</span></h2>
            <div className="actions center">
              <a className="button button-lg" href={href(lang, '/download/')}>{t(lang, 'nav.cta')} <Arrow /></a>
              <a className="button button-outline button-lg" href={href(lang, '/pricing/')}>{t(lang, 'hero.ctaPricing')}</a>
            </div>
          </section>
        </div>
      </main>
      <Footer lang={lang} />
    </>
  );
}

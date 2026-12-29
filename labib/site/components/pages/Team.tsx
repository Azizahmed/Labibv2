/** A ready-made team's own page: what it does, and for each agent its work, skills, apps and the tasks it comes with. */
import { Footer, Header } from '../Chrome';
import { FaceImg } from '../Demo';
import { HireTeam } from '../HireTeam';
import { House } from '../House';
import { Icon } from '../Icon';
import { readTeamPage, type Member } from '@/lib/catalogue';
import { appName } from '@/lib/teamApps';
import { href, teamPath } from '@/lib/site';
import { t, tn, type Lang } from '@/lib/strings';
import { whenWords } from '@/lib/when';

function Agent({ lang, agent, n }: { lang: Lang; agent: Member; n: number }) {
  // a role that only says the title again is not said twice
  const does = agent.role[lang] === agent.job[lang] ? null : agent.role[lang];
  return (
    <li id={`agent-${n}`}>
      <div className="agent-who">
        <FaceImg agent={agent} size={72} />
        <div><h3>{agent.name[lang]}</h3><p>{agent.job[lang]}</p></div>
      </div>
      <div className="agent-does">
        {does ? <p>{does}</p> : null}
        <h4>{t(lang, 'team.skills')}</h4>
        <ul className="agent-skills">{agent.skills.map((s) => <li key={s.id}><b>{s.name[lang]}</b><span>{s.what[lang]}</span></li>)}</ul>
        {agent.tasks.length ? (
          <details>
            <summary><Icon name="routine" size={18} />{tn(lang, 'team.tasks', agent.tasks.length)}<Icon name="down" size={16} /></summary>
            <ul className="agent-tasks">{agent.tasks.map((r) => <li key={r.id}><b>{r.name[lang]}</b><small>{whenWords(lang, r.when)}</small><span>{r.what[lang]}</span></li>)}</ul>
          </details>
        ) : null}
        {agent.apps.length ? <p className="agent-apps"><b>{t(lang, 'team.apps')}</b>{agent.apps.map((a) => <span key={a} className="chip">{appName(lang, a)}</span>)}</p> : null}
      </div>
    </li>
  );
}

export function TeamPage({ lang, id }: { lang: Lang; id: string }) {
  const team = readTeamPage(id);
  return (
    <>
      <Header lang={lang} path={teamPath(id)} />
      <main id="main" className="lb">
        <div className="wrap team-page">
          <a className="link team-back" href={href(lang, '/#teams')}>{t(lang, 'team.all')}</a>
          <div className="page-head">
            <h1>{team.title[lang]}</h1>
            <p className="lead">{team.about[lang]}</p>
            <HireTeam lang={lang} id={id} />
          </div>
          <House lang={lang} team={team} />
          <section aria-labelledby="agents-title">
            <h2 id="agents-title">{t(lang, 'team.agents')}</h2>
            <ol className="agents">{team.members.map((a, i) => <Agent key={a.id} lang={lang} agent={a} n={i + 1} />)}</ol>
          </section>
          <div className="team-end"><HireTeam lang={lang} id={id} /></div>
        </div>
      </main>
      <Footer lang={lang} />
    </>
  );
}

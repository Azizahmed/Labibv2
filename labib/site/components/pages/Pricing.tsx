import { Footer, Header } from '../Chrome';
import { Icon } from '../Icon';
import type { IconName } from '../icons';
import { FaceImg } from '../Demo';
import { Mark } from '../Mark';
import { Crest } from '../House';
import { Sadu } from '../Sadu';
import { StarterPrice } from '../StarterPrice';
import { PeopleStepper, TeamPrice, TeamSize } from '../TeamSize';
import { Support, Words } from '../Words';
import { Closing } from './Home';
import { readTeam, readTeams, type TeamAgent } from '@/lib/catalogue';
import { FACTS } from '@/lib/facts';
import { BEFORE, MAX_TEAM, PERSONAL, WORK, YEARLY_MONTHS, yearly, type CloudPlan, type WorkPlan } from '@/lib/plans';
import { STRIP } from '@/lib/sadu';
import { href, SUPPORT_EMAIL } from '@/lib/site';
import { num, t, tn, type Key, type Lang } from '@/lib/strings';
import { WHOLE_LABIB_IN_CLOUD } from '@/lib/switches';

function Price({ lang, amount, per }: { lang: Lang; amount: number; per: Key }) {
  return <p className="price nums"><b>{num(amount)}</b><span>{t(lang, 'price.currency')}</span><small>{t(lang, per)}</small></p>;
}

/** what a plan adds to the one before it, besides its agents, voice and storage (nothing about the machine's CPU or memory) */
const ADDS: Record<string, readonly [IconName, Key][]> = {
  starter: [['chat', 'plan.starter.channels'], ['share', 'plan.starter.share']],
  pro: [['check', 'plan.pro.work']],
  max: [['check', 'plan.max.work']],
  team: [['lock', 'plan.team.roles'], ['user', 'plan.team.signIn']],
};

/** the plan's house: a lit window for each agent that can work at the same time */
const PANE: Record<number, number> = { 2: 58, 5: 42, 11: 34, 25: 22 };
function Windows({ id, count, agents }: { id: string; count: number; agents: TeamAgent[] }) {
  return (
    <div className="porch" aria-hidden="true">
      <Crest id={id} />
      <div className="panes" style={{ '--pane': `${PANE[count] ?? 30}px` } as React.CSSProperties}>{Array.from({ length: count }, (_, i) => <FaceImg key={i} agent={agents[i % agents.length]!} size={PANE[count] ?? 30} />)}</div>
    </div>
  );
}

function Card({ lang, plan, agents, price, children }: { lang: Lang; plan: CloudPlan | WorkPlan; agents: TeamAgent[]; price: React.ReactNode; children?: React.ReactNode }) {
  const before = BEFORE[plan.id];
  const pick = 'recommended' in plan && plan.recommended;
  const line = (icon: IconName, words: string) => <li key={words}><Icon name={icon} size={17} /><span>{words}</span></li>;
  return (
    <li className={pick ? 'plan pick' : 'plan'}>
      <Windows id={plan.id} count={plan.agents} agents={agents} />
      <h3>{t(lang, `plan.${plan.id}`)}{pick ? <span className="chip">{t(lang, 'plan.recommended')}</span> : null}</h3>
      {price}
      <p className="blurb">{t(lang, `plan.${plan.id}.blurb`)}</p>
      {children}
      <ul>
        {before ? <li>{before === 'free' ? t(lang, 'plan.everythingFree') : t(lang, 'plan.everything', { plan: t(lang, `plan.${before}`) })}{lang === 'ar' ? '' : ':'}</li> : null}
        {'maxMembers' in plan ? line('team', tn(lang, 'price.upTo', plan.maxMembers)) : null}
        {line('user', tn(lang, 'plan.agents', plan.agents))}
        {line('voice', tn(lang, 'plan.voice', plan.voiceHours))}
        {line('disk', t(lang, 'plan.storage', { disk: plan.shape.disk }))}
        {(ADDS[plan.id] ?? []).map(([icon, k]) => line(icon, t(lang, k)))}
      </ul>
    </li>
  );
}

/** each row's picture and its colour */
const ROWS = { when: ['routine', '#e2b948'], where: ['laptop', '#6cb7d8'], channels: ['chat', '#74bd83'], agents: ['user', '#ef9a55'], voice: ['voice', '#a894e0'], ai: ['brain', '#4bb5a8'], whole: ['disk', '#e98390'] } as const satisfies Record<string, readonly [IconName, string]>;
const Badge = ({ icon, color }: { icon: IconName; color: string }) => <span className="badge" style={{ background: color }}><Icon name={icon} size={20} /></span>;

function Compare({ lang }: { lang: Lang }) {
  const [least, most] = [PERSONAL[0]!, PERSONAL.at(-1)!];
  const rows = ['when', 'where', 'channels', 'agents', 'voice', 'ai', ...(WHOLE_LABIB_IN_CLOUD ? ['whole' as const] : [])] as const;
  const params = { agents: { min: least.agents, max: most.agents }, voice: { min: least.voiceHours, max: most.voiceHours, free: FACTS.freeVoiceMinutes } } as Record<string, Record<string, number>>;
  return (
    <section aria-labelledby="compare-title">
      <div className="wrap">
        <div className="head"><h2 id="compare-title">{t(lang, 'pricing.compare')}</h2></div>
        <div className="ledger">
        <Sadu grid={STRIP} cell={4} id="ledger-strip" />
        <table className="compare">
          <thead>
            <tr>
              <td />
              <th scope="col"><Mark kind="computer" />{t(lang, 'pricing.free')}<small>{t(lang, 'pricing.free.on')}</small></th>
              <th scope="col"><Mark kind="cloud" />{t(lang, 'pricing.paid')}<small>{t(lang, 'pricing.paid.on')}</small></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r}>
                <th scope="row"><Badge icon={ROWS[r][0]} color={ROWS[r][1]} />{t(lang, `row.${r}`)}</th>
                <td data-h={t(lang, 'pricing.free')}>{t(lang, `row.${r}.free`, params[r])}</td>
                <td data-h={t(lang, 'pricing.paid')}>{t(lang, `row.${r}.paid`, params[r])}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>
    </section>
  );
}

function Plans({ lang }: { lang: Lang }) {
  // a face of each team in turn, so neighbours differ
  const teams = readTeams().map((x) => x.agents);
  const agents = Array.from({ length: 8 }, (_, i) => teams.flatMap((a) => a[i] ?? [])).flat();
  const pick = (name: string, value: string, words: React.ReactNode, on = false) => <label><input type="radio" name={name} value={value} defaultChecked={on} />{words}</label>;
  return (
    <section id="plans" aria-labelledby="plans-title">
      <div className="wrap">
        <div className="head" style={{ marginBottom: 28 }}><h2 id="plans-title">{t(lang, 'pricing.choose')}</h2></div>
        <div className="controls">
          <fieldset className="seg"><legend className="sr">{t(lang, 'pricing.for')}</legend>{pick('for', 'me', t(lang, 'pricing.me'), true)}{pick('for', 'team', t(lang, 'pricing.team'))}</fieldset>
          <fieldset className="seg"><legend className="sr">{t(lang, 'pricing.billing')}</legend>{pick('billing', 'monthly', t(lang, 'pricing.monthly'), true)}{pick('billing', 'yearly', <>{t(lang, 'pricing.yearly')} <small>{t(lang, 'pricing.yearly.gift')}</small></>)}</fieldset>
        </div>
        <ul className="plans for-me">
          {PERSONAL.map((p) => (
            <Card key={p.id} lang={lang} plan={p} agents={agents} price={(
              <div>
                {/* Starter's price follows the server's pre-launch offer while it is on (components/StarterPrice.tsx) */}
                <div className="monthly">{p.id === 'starter' ? <StarterPrice lang={lang} amount={p.monthly} /> : <><Price lang={lang} amount={p.monthly} per="price.perMonth" /><p className="was">{t(lang, 'price.renews')}</p></>}</div>
                <div className="yearly"><Price lang={lang} amount={yearly(p.monthly)} per="price.perYear" /><p className="was nums">{t(lang, 'price.insteadOf', { price: p.monthly * 12 })}</p></div>
              </div>
            )}>
              <a className={p.recommended ? 'btn main' : 'btn'} href={href(lang, '/account/')} aria-label={t(lang, 'pricing.subscribeTo', { plan: t(lang, `plan.${p.id}`) })}>{t(lang, 'pricing.subscribe')}</a>
            </Card>
          ))}
        </ul>
        <div className="for-team">
          <TeamSize>
            <div className="team-tools"><p>{t(lang, 'pricing.team.sub')}</p><PeopleStepper lang={lang} /></div>
            <ul className="plans three">{WORK.map((p) => <Card key={p.id} lang={lang} plan={p} agents={agents} price={<TeamPrice lang={lang} plan={p} />} />)}</ul>
          </TeamSize>
          <div className="team-tools after"><p>{t(lang, 'pricing.team.how')}</p><a className="btn main" href={href(lang, '/download/')}>{t(lang, 'nav.cta')}</a></div>
        </div>
      </div>
    </section>
  );
}

export function PricingPage({ lang }: { lang: Lang }) {
  const crowd = readTeam('founding-team').agents;
  const fact = (id: 'cancel' | 'refund' | 'yearly' | 'end' | 'bigger' | 'pay', icon: IconName, color: string, params?: Record<string, number>, more?: React.ReactNode) => (
    <li><Badge icon={icon} color={color} /><h3>{t(lang, `fact.${id}`, params)}</h3><p><Words text={t(lang, `fact.${id}.body`, params)} parts={{ email: <Support /> }} />{more}</p></li>
  );
  return (
    <>
      <Header lang={lang} path="/pricing/" />
      <main id="main" className="lb" data-look="auto">
        <div className="wrap open">
          <ul className="crowd" aria-hidden="true">{crowd.map((a, i) => <li key={a.id} style={{ '--d': `${-i * 0.9}s` } as React.CSSProperties}><FaceImg agent={a} size={64} /></li>)}</ul>
          <div className="page-head"><h1><span className="sr">{t(lang, 'pricing.title', { price: PERSONAL[0]!.monthly })}</span><span aria-hidden="true">{t(lang, 'hero.plans')}<span className="block"><span>{t(lang, 'pricing.from', { price: PERSONAL[0]!.monthly })}</span></span></span></h1><p className="lead">{t(lang, 'pricing.sub', { days: FACTS.refundDays })}</p></div>
        </div>
        <div className="band"><Sadu grid={STRIP} cell={6} id="plans-strip" /></div>
        <Plans lang={lang} />
        <Compare lang={lang} />
        <section aria-labelledby="saudi-title">
          <div className="wrap">
            <div className="saudi">
              <Sadu grid={STRIP} cell={3} id="saudi-strip" />
              <Mark kind="cloud" />
              <div><h2 id="saudi-title">{t(lang, 'hosting.title')}</h2><p className="lead">{t(lang, 'hosting.business')}</p></div>
              <a className="btn" href={`mailto:${SUPPORT_EMAIL}`}><Icon name="mail" size={19} />{t(lang, 'hosting.cta')}</a>
            </div>
          </div>
        </section>
        <section aria-label={t(lang, 'pricing.good')}>
          <div className="wrap">
            <ul className="facts">
              {fact('cancel', 'close', '#e98390')}
              {fact('refund', 'undo', '#6cb7d8', { days: FACTS.refundDays }, <> <a className="link" href={href(lang, '/legal/refunds/')}>{t(lang, 'fact.refund.link')}</a></>)}
              {fact('yearly', 'routine', '#e2b948', { months: YEARLY_MONTHS })}
              {fact('end', 'disk', '#a894e0', { days: FACTS.keepDays })}
              {fact('pay', 'lock', '#74bd83')}
              {fact('bigger', 'team', '#ef9a55', { count: MAX_TEAM })}
            </ul>
          </div>
        </section>
        <Closing lang={lang} />
      </main>
      <Footer lang={lang} />
    </>
  );
}

import { Footer, Header } from '../Chrome';
import { Icon } from '../Icon';
import type { IconName } from '../icons';
import { Mark } from '../Mark';
import { StarterPrice } from '../StarterPrice';
import { PeopleStepper, TeamPrice, TeamSize } from '../TeamSize';
import { Support, Words } from '../Words';
import { Closing } from './Home';
import { FACTS } from '@/lib/facts';
import { BEFORE, MAX_TEAM, PERSONAL, WORK, YEARLY_MONTHS, yearly, type CloudPlan, type WorkPlan } from '@/lib/plans';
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

function Card({ lang, plan, price, children }: { lang: Lang; plan: CloudPlan | WorkPlan; price: React.ReactNode; children?: React.ReactNode }) {
  const before = BEFORE[plan.id];
  const pick = 'recommended' in plan && plan.recommended;
  const line = (icon: IconName, words: string) => <li key={words}><Icon name={icon} size={17} /><span>{words}</span></li>;
  return (
    <li className={pick ? 'plan pick' : 'plan'}>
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

function Compare({ lang }: { lang: Lang }) {
  const [least, most] = [PERSONAL[0]!, PERSONAL.at(-1)!];
  const rows = ['when', 'where', 'channels', 'agents', 'voice', 'ai', ...(WHOLE_LABIB_IN_CLOUD ? ['whole' as const] : [])] as const;
  const params = { agents: { min: least.agents, max: most.agents }, voice: { min: least.voiceHours, max: most.voiceHours, free: FACTS.freeVoiceMinutes } } as Record<string, Record<string, number>>;
  return (
    <section aria-labelledby="compare-title">
      <div className="wrap">
        <div className="head"><h2 id="compare-title">{t(lang, 'pricing.compare')}</h2></div>
        <table className="compare">
          <thead>
            <tr>
              <td />
              <th scope="col"><Mark eyes="closed" />{t(lang, 'pricing.free')}<small>{t(lang, 'pricing.free.on')}</small></th>
              <th scope="col"><Mark />{t(lang, 'pricing.paid')}<small>{t(lang, 'pricing.paid.on')}</small></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r}>
                <th scope="row">{t(lang, `row.${r}`)}</th>
                <td data-h={t(lang, 'pricing.free')}>{t(lang, `row.${r}.free`, params[r])}</td>
                <td data-h={t(lang, 'pricing.paid')}>{t(lang, `row.${r}.paid`, params[r])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Plans({ lang }: { lang: Lang }) {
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
            <Card key={p.id} lang={lang} plan={p} price={(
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
            <ul className="plans three">{WORK.map((p) => <Card key={p.id} lang={lang} plan={p} price={<TeamPrice lang={lang} plan={p} />} />)}</ul>
          </TeamSize>
          <div className="team-tools after"><p>{t(lang, 'pricing.team.how')}</p><a className="btn main" href={href(lang, '/download/')}>{t(lang, 'nav.cta')}</a></div>
        </div>
      </div>
    </section>
  );
}

export function PricingPage({ lang }: { lang: Lang }) {
  const fact = (id: 'cancel' | 'refund' | 'yearly' | 'end' | 'bigger' | 'pay', params?: Record<string, number>, more?: React.ReactNode) => (
    <li><h3>{t(lang, `fact.${id}`, params)}</h3><p><Words text={t(lang, `fact.${id}.body`, params)} parts={{ email: <Support /> }} />{more}</p></li>
  );
  return (
    <>
      <Header lang={lang} path="/pricing/" />
      <main id="main" className="lb" data-look="auto">
        <div className="wrap"><div className="page-head"><h1>{t(lang, 'pricing.title', { price: PERSONAL[0]!.monthly })}</h1><p className="lead">{t(lang, 'pricing.sub', { days: FACTS.refundDays })}</p></div></div>
        <Compare lang={lang} />
        <Plans lang={lang} />
        <section aria-labelledby="saudi-title">
          <div className="wrap">
            <div className="saudi">
              <Mark kind="cloud" />
              <div><h2 id="saudi-title">{t(lang, 'hosting.title')}</h2><p className="lead">{t(lang, 'hosting.business')}</p></div>
              <a className="btn" href={`mailto:${SUPPORT_EMAIL}`}><Icon name="mail" size={19} />{t(lang, 'hosting.cta')}</a>
            </div>
          </div>
        </section>
        <section aria-label={t(lang, 'pricing.good')}>
          <div className="wrap">
            <ul className="facts">
              {fact('cancel')}
              {fact('refund', { days: FACTS.refundDays }, <> <a className="link" href={href(lang, '/legal/refunds/')}>{t(lang, 'fact.refund.link')}</a></>)}
              {fact('yearly', { months: YEARLY_MONTHS })}
              {fact('end', { days: FACTS.keepDays })}
              {fact('pay')}
              {fact('bigger', { count: MAX_TEAM })}
            </ul>
          </div>
        </section>
        <Closing lang={lang} />
      </main>
      <Footer lang={lang} />
    </>
  );
}

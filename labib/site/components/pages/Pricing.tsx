import { Arrow, Check, Footer, Header } from '../Chrome';
import { StarterPrice } from '../StarterPrice';
import { BEFORE, MAX_TEAM, MEMBER_MONTHLY_SAR, PERSONAL, teamMonthly, WORK, yearly } from '@/lib/plans';
import { href, SUPPORT_EMAIL } from '@/lib/site';
import { num, t, tn, type Key, type Lang } from '@/lib/strings';

function Price({ lang, amount, per }: { lang: Lang; amount: number; per: string }) {
  return (
    <p className="price">
      <b>{num(amount)}</b> <span>{t(lang, 'price.currency')}</span> <small>{per}</small>
    </p>
  );
}

/** what a plan adds to the one before it, besides its agents and storage (nothing about the machine's CPU or memory) */
const ADDS: Record<string, readonly Key[]> = {
  starter: ['plan.starter.channels', 'plan.starter.phone', 'plan.starter.share'],
  pro: ['plan.pro.work'],
  max: ['plan.max.work'],
  team: ['plan.team.roles', 'plan.team.signIn'],
};

/** "Everything in Starter, plus": the line a card's list opens with */
function Everything({ lang, id }: { lang: Lang; id: keyof typeof BEFORE }) {
  const before = BEFORE[id];
  return before ? <p className="plan-plus">{t(lang, 'plan.everything', { plan: t(lang, `plan.${before}`) })}</p> : null;
}

export function PricingPage({ lang }: { lang: Lang }) {
  const example = WORK[0]!;
  const people = 5;
  const email = <a href={`mailto:${SUPPORT_EMAIL}`} dir="ltr" className="email">{SUPPORT_EMAIL}</a>;
  const [hostBefore, hostAfter] = t(lang, 'hosting.business', { email: '\u0000' }).split('\u0000');
  const [biggerBefore, biggerAfter] = t(lang, 'price.bigger', { count: MAX_TEAM, email: '\u0000' }).split('\u0000');
  return (
    <>
      <Header lang={lang} path="/pricing/" />
      <main id="main" className="page">
        <div className="rail">
          <section className="page-head" aria-labelledby="pricing-title">
            <p className="kicker">{t(lang, 'pricing.kicker')}</p>
            <h1 id="pricing-title">{t(lang, 'pricing.title')}</h1>
            <p>{t(lang, 'pricing.sub')}</p>
          </section>

          <section aria-labelledby="personal-title">
            <h2 id="personal-title" className="group-title">{t(lang, 'pricing.personal')}</h2>
            <ul className="plans">
              <li className="plan">
                <h3>{t(lang, 'plan.free')}</h3>
                <Price lang={lang} amount={0} per={t(lang, 'price.perMonth')} />
                <p className="plan-where">{t(lang, 'plan.free.where')}</p>
                <ul className="ticks">
                  {(['plan.free.agents', 'plan.free.channels', 'plan.free.ai', 'plan.free.voice'] as const).map((k) => <li key={k}><Check />{t(lang, k)}</li>)}
                </ul>
              </li>
              {PERSONAL.map((p) => (
                <li key={p.id} className={p.recommended ? 'plan plan-pop' : 'plan'}>
                  {p.recommended ? <span className="badge">{t(lang, 'plan.recommended')}</span> : null}
                  <h3>{t(lang, `plan.${p.id}`)}</h3>
                  {/* Starter's price follows the server's pre-launch offer while it is on (components/StarterPrice.tsx) */}
                  {p.id === 'starter' ? <StarterPrice lang={lang} amount={p.monthly} per={t(lang, 'price.perMonth')} /> : <Price lang={lang} amount={p.monthly} per={t(lang, 'price.perMonth')} />}
                  <p className="plan-year">{t(lang, 'price.yearly', { price: yearly(p.monthly) })}</p>
                  <p className="plan-where">{t(lang, 'plan.cloud')}</p>
                  <p className="plan-blurb">{t(lang, `plan.${p.id}.blurb`)}</p>
                  <Everything lang={lang} id={p.id} />
                  <ul className="ticks">
                    {p.id === 'starter' ? <li><Check />{t(lang, 'plan.starter.cloud')}</li> : null}
                    <li><Check />{tn(lang, 'plan.agents', p.agents)}</li>
                    <li><Check />{tn(lang, 'plan.voice', p.voiceHours)}</li>
                    {(ADDS[p.id] ?? []).map((k) => <li key={k}><Check />{t(lang, k)}</li>)}
                    <li><Check />{t(lang, 'plan.storage', { disk: p.shape.disk })}</li>
                  </ul>
                  <div className="plan-cta">
                    <a className={p.recommended ? 'button button-sm' : 'button button-outline button-sm'} style={{ width: '100%' }} href={href(lang, '/account/')}>{t(lang, 'nav.account')}</a>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="work-title">
            <h2 id="work-title" className="group-title">{t(lang, 'pricing.work')}</h2>
            <p className="group-sub">{t(lang, 'pricing.work.sub')}</p>
            <ul className="plans plans-3">
              {WORK.map((p) => (
                <li key={p.id} className="plan">
                  <h3>{t(lang, `plan.${p.id}`)}</h3>
                  <Price lang={lang} amount={p.monthly} per={t(lang, 'price.firstMember')} />
                  <p className="plan-year">{t(lang, 'price.member', { price: MEMBER_MONTHLY_SAR })}</p>
                  <p className="plan-blurb">{t(lang, `plan.${p.id}.blurb`)}</p>
                  <Everything lang={lang} id={p.id} />
                  <ul className="ticks">
                    <li><Check />{tn(lang, 'price.upTo', p.maxMembers)}</li>
                    <li><Check />{tn(lang, 'plan.agents', p.agents)}</li>
                    <li><Check />{tn(lang, 'plan.voice', p.voiceHours)}</li>
                    <li><Check />{t(lang, 'plan.storage', { disk: p.shape.disk })}</li>
                    {(ADDS[p.id] ?? []).map((k) => <li key={k}><Check />{t(lang, k)}</li>)}
                  </ul>
                </li>
              ))}
            </ul>
            <p className="example">
              {t(lang, 'price.example', {
                people, plan: t(lang, `plan.${example.id}`), base: example.monthly, extra: people - 1, member: MEMBER_MONTHLY_SAR, total: teamMonthly(example, people),
              })}
            </p>
            <p className="example">{biggerBefore}{email}{biggerAfter}</p>
            <p className="example">{t(lang, 'hosting.where')} {hostBefore}{email}{hostAfter}</p>
          </section>

          <section className="notes" aria-label={t(lang, 'pricing.kicker')}>
            <ul className="ticks">
              <li><Check />{t(lang, 'pricing.note.vat')}</li>
              <li><Check />{t(lang, 'pricing.note.yearly')}</li>
              <li><Check /><span>{t(lang, 'pricing.note.refund')} <a href={href(lang, '/legal/refunds/')}>{t(lang, 'pricing.note.refundLink')}</a></span></li>
              <li><Check />{t(lang, 'pricing.note.pay')}</li>
            </ul>
            <p className="center"><a className="button button-lg" href={href(lang, '/download/')}>{t(lang, 'pricing.cta')} <Arrow /></a></p>
          </section>
        </div>
      </main>
      <Footer lang={lang} />
    </>
  );
}

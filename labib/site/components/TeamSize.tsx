'use client';
/** How many people are on the team: the number picked once, and each team plan's price for it. */
import { createContext, useContext, useState } from 'react';
import { useCompanyPlansOpen } from '@/lib/companyPlans';
import { MAX_TEAM, MEMBER_MONTHLY_SAR, MIN_TEAM, TEAM_START, teamMonthly, WORK, yearly, type WorkPlan } from '@/lib/plans';
import { WEB_APP } from '@/lib/site';
import { num, t, tn, type Lang } from '@/lib/strings';

const People = createContext<{ n: number; set: (n: number) => void }>({ n: TEAM_START, set: () => undefined });

export function TeamSize({ children }: { children: React.ReactNode }) {
  const [n, set] = useState(TEAM_START);
  return <People.Provider value={{ n, set }}>{children}</People.Provider>;
}

export function PeopleStepper({ lang }: { lang: Lang }) {
  const { n, set } = useContext(People);
  return (
    <div className="stepper needs-js" role="group" aria-label={t(lang, 'people.label')}>
      <button type="button" aria-label={t(lang, 'people.fewer')} disabled={n <= MIN_TEAM} onClick={() => set(n - 1)}>−</button>
      <output aria-live="polite">{tn(lang, 'people.count', n)}</output>
      <button type="button" aria-label={t(lang, 'people.more')} disabled={n >= MAX_TEAM} onClick={() => set(n + 1)}>+</button>
    </div>
  );
}

export function TeamPrice({ lang, plan }: { lang: Lang; plan: WorkPlan }) {
  const { n } = useContext(People);
  const month = teamMonthly(plan, n);
  if (n > plan.maxMembers) return <p className="was too-many">{t(lang, 'people.tooMany')}</p>;
  const price = (v: number, per: 'price.perMonth' | 'price.perYear') => <p className="price nums"><b>{num(v)}</b><span>{t(lang, 'price.currency')}</span><small>{t(lang, per)}</small></p>;
  return (
    <div>
      <p className="was nums">{tn(lang, 'people.count', n)}</p>
      <div className="monthly">{price(month, 'price.perMonth')}<p className="was nums">{t(lang, 'price.member', { price: MEMBER_MONTHLY_SAR })}</p></div>
      <div className="yearly">{price(yearly(month), 'price.perYear')}<p className="was nums">{t(lang, 'price.memberYear', { price: yearly(MEMBER_MONTHLY_SAR) })}</p></div>
    </div>
  );
}

/** the smallest plan that takes the team, said beside its name */
export function TeamFits({ lang, plan }: { lang: Lang; plan: WorkPlan }) {
  const { n } = useContext(People);
  const open = useCompanyPlansOpen();
  return open && WORK.find((p) => p.maxMembers >= n)?.id === plan.id ? <span className="chip fits">{t(lang, 'pricing.team.fits')}</span> : null;
}

/** opens the web version on the business plans, for the people counted here: it signs them in, asks the company's name and takes the payment */
export function TeamStart({ lang, plan }: { lang: Lang; plan: WorkPlan }) {
  const { n } = useContext(People);
  const open = useCompanyPlansOpen();
  if (!open || n > plan.maxMembers) return null;
  const main = WORK.find((p) => p.maxMembers >= n)?.id === plan.id;
  // the billing switch is the page's own radio (CSS shows its price): read when pressed
  const go = (e: React.MouseEvent<HTMLAnchorElement>) => { if (document.querySelector<HTMLInputElement>('input[name=billing][value=yearly]')?.checked) e.currentTarget.href = `${url}&billing=yearly`; else e.currentTarget.href = url; };
  const url = `${WEB_APP.url}/?plans=business&people=${n}`;
  return <a className={main ? 'btn main' : 'btn'} href={url} onClick={go} aria-label={t(lang, 'pricing.team.startOn', { plan: t(lang, `plan.${plan.id}`) })}>{t(lang, 'pricing.team.start')}</a>;
}

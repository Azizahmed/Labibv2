'use client';
/** How many people are on the team: the number picked once, and each team plan's price for it. */
import { createContext, useContext, useState } from 'react';
import { MAX_TEAM, MEMBER_MONTHLY_SAR, teamMonthly, yearly, type WorkPlan } from '@/lib/plans';
import { num, t, tn, type Lang } from '@/lib/strings';

const People = createContext<{ n: number; set: (n: number) => void }>({ n: 1, set: () => undefined });

export function TeamSize({ children }: { children: React.ReactNode }) {
  const [n, set] = useState(1);
  return <People.Provider value={{ n, set }}>{children}</People.Provider>;
}

export function PeopleStepper({ lang }: { lang: Lang }) {
  const { n, set } = useContext(People);
  return (
    <div className="stepper needs-js" role="group" aria-label={t(lang, 'people.label')}>
      <button type="button" aria-label={t(lang, 'people.fewer')} disabled={n <= 1} onClick={() => set(n - 1)}>−</button>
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
      <div className="monthly">{price(month, 'price.perMonth')}<p className="was nums">{t(lang, 'price.member', { price: MEMBER_MONTHLY_SAR })}</p></div>
      <div className="yearly">{price(yearly(month), 'price.perYear')}<p className="was nums">{t(lang, 'price.memberYear', { price: yearly(MEMBER_MONTHLY_SAR) })}</p></div>
    </div>
  );
}

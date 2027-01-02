'use client';
/** The company plans: how a team starts, or that they open soon and where to write (lib/companyPlans.ts). */
import { useCompanyPlansOpen } from '@/lib/companyPlans';
import { SUPPORT_EMAIL } from '@/lib/site';
import { num, t, type Lang } from '@/lib/strings';
import { Icon } from './Icon';

export function CompanyStart({ lang }: { lang: Lang }) {
  const open = useCompanyPlansOpen();
  return open
    ? <div className="team-how"><h3>{t(lang, 'pricing.team.how')}</h3><ol>{([1, 2, 3] as const).map((i) => <li key={i}><b aria-hidden="true">{num(i)}</b><span>{t(lang, `pricing.team.step${i}`)}</span></li>)}</ol></div>
    : <div className="team-tools after"><p>{t(lang, 'pricing.company.soonLine')}</p><a className="btn main" href={`mailto:${SUPPORT_EMAIL}`}><Icon name="mail" size={19} />{t(lang, 'hosting.cta')}</a></div>;
}

/** the chip beside each company plan's name while they aren't sold */
export function CompanySoon({ lang }: { lang: Lang }) {
  return useCompanyPlansOpen() ? null : <span className="chip">{t(lang, 'pricing.company.soon')}</span>;
}

'use client';
/** Under the company plans: how to start one, or that they open soon and where to write (lib/companyPlans.ts). */
import { useCompanyPlansOpen } from '@/lib/companyPlans';
import { href, SUPPORT_EMAIL } from '@/lib/site';
import { t, type Lang } from '@/lib/strings';
import { Icon } from './Icon';

export function CompanyStart({ lang }: { lang: Lang }) {
  const open = useCompanyPlansOpen();
  return open
    ? <div className="team-tools after"><p>{t(lang, 'pricing.team.how')}</p><a className="btn main" href={href(lang, '/download/')}>{t(lang, 'nav.cta')}</a></div>
    : <div className="team-tools after"><p>{t(lang, 'pricing.company.soonLine')}</p><a className="btn main" href={`mailto:${SUPPORT_EMAIL}`}><Icon name="mail" size={19} />{t(lang, 'hosting.cta')}</a></div>;
}

/** the chip beside each company plan's name while they aren't sold */
export function CompanySoon({ lang }: { lang: Lang }) {
  return useCompanyPlansOpen() ? null : <span className="chip">{t(lang, 'pricing.company.soon')}</span>;
}

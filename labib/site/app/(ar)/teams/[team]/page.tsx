import { TeamPage } from '@/components/pages/Team';
import { readTeam, readTeams } from '@/lib/catalogue';
import { pageMeta } from '@/lib/meta';
import { teamPath } from '@/lib/site';
import { t } from '@/lib/strings';

export const dynamicParams = false;
export const generateStaticParams = () => readTeams().map(({ id }) => ({ team: id }));

export async function generateMetadata({ params }: { params: Promise<{ team: string }> }) {
  const { title, about } = readTeam((await params).team);
  return pageMeta('ar', teamPath((await params).team), `${title.ar} · ${t('ar', 'brand.name')}`, about.ar);
}

export default async function Page({ params }: { params: Promise<{ team: string }> }) {
  return <TeamPage lang="ar" id={(await params).team} />;
}

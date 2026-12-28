import { LicencesPage } from '@/components/pages/Licences';
import { pageMeta } from '@/lib/meta';
import { t } from '@/lib/strings';

export const metadata = pageMeta('ar', '/licences/', t('ar', 'meta.licences.title'), t('ar', 'meta.licences.description'));

export default function Page() {
  return <LicencesPage lang="ar" />;
}

import { LicencesPage } from '@/components/pages/Licences';
import { pageMeta } from '@/lib/meta';
import { t } from '@/lib/strings';

export const metadata = pageMeta('en', '/licences/', t('en', 'meta.licences.title'), t('en', 'meta.licences.description'));

export default function Page() {
  return <LicencesPage lang="en" />;
}

import { StatusPage } from '@/components/pages/Help';
import { pageMeta } from '@/lib/meta';
import { t } from '@/lib/strings';

export const metadata = pageMeta('ar', '/status/', t('ar', 'meta.status.title'), t('ar', 'meta.status.description'));

export default function Page() {
  return <StatusPage lang="ar" />;
}

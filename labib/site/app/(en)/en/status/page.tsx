import { StatusPage } from '@/components/pages/Help';
import { pageMeta } from '@/lib/meta';
import { t } from '@/lib/strings';

export const metadata = pageMeta('en', '/status/', t('en', 'meta.status.title'), t('en', 'meta.status.description'));

export default function Page() {
  return <StatusPage lang="en" />;
}

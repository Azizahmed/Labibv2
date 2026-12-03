import { HomePage } from '@/components/pages/Home';
import { pageMeta } from '@/lib/meta';
import { t } from '@/lib/strings';

export const metadata = pageMeta('ar', '/', t('ar', 'meta.home.title'), t('ar', 'meta.home.description'));

export default function Page() {
  return <HomePage lang="ar" />;
}

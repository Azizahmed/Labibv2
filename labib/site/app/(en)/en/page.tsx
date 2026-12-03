import { HomePage } from '@/components/pages/Home';
import { pageMeta } from '@/lib/meta';
import { t } from '@/lib/strings';

export const metadata = pageMeta('en', '/', t('en', 'meta.home.title'), t('en', 'meta.home.description'));

export default function Page() {
  return <HomePage lang="en" />;
}

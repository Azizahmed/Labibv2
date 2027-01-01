import { HelpPage } from '@/components/pages/Help';
import { pageMeta } from '@/lib/meta';
import { t } from '@/lib/strings';

export const metadata = pageMeta('ar', '/help/', t('ar', 'meta.help.title'), t('ar', 'meta.help.description'));

export default function Page() {
  return <HelpPage lang="ar" />;
}

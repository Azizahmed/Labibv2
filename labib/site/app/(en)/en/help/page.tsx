import { HelpPage } from '@/components/pages/Help';
import { pageMeta } from '@/lib/meta';
import { t } from '@/lib/strings';

export const metadata = pageMeta('en', '/help/', t('en', 'meta.help.title'), t('en', 'meta.help.description'));

export default function Page() {
  return <HelpPage lang="en" />;
}

import { AccountPortal } from '@/components/pages/AccountPortal';
import { pageMeta } from '@/lib/meta';
import { readCrowd } from '@/lib/catalogue';
import { t } from '@/lib/strings';

export const metadata = pageMeta('en', '/account/', t('en', 'meta.account.title'), t('en', 'meta.account.description'));

export default function Page() {
  return <AccountPortal lang="en" faces={readCrowd()} />;
}

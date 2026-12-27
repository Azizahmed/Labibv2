import { AccountPortal } from '@/components/pages/AccountPortal';
import { pageMeta } from '@/lib/meta';
import { readCrowd } from '@/lib/catalogue';
import { t } from '@/lib/strings';

export const metadata = pageMeta('ar', '/account/', t('ar', 'meta.account.title'), t('ar', 'meta.account.description'));

export default function Page() {
  return <AccountPortal lang="ar" faces={readCrowd()} />;
}

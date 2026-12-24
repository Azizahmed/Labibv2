import { AccountPortal } from '@/components/pages/AccountPortal';
import { pageMeta } from '@/lib/meta';
export { lightViewport as viewport } from '@/lib/meta';
import { t } from '@/lib/strings';

export const metadata = pageMeta('en', '/account/', t('en', 'meta.account.title'), t('en', 'meta.account.description'));

export default function Page() {
  return <AccountPortal lang="en" />;
}

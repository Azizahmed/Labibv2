import { AdminConsole } from '@/components/pages/AdminConsole';
import { pageMeta } from '@/lib/meta';
export { lightViewport as viewport } from '@/lib/meta';
import { t } from '@/lib/strings';

export const metadata = pageMeta('ar', '/admin/', t('ar', 'meta.admin.title'), t('ar', 'meta.admin.description'));

export default function Page() {
  return <AdminConsole lang="ar" />;
}

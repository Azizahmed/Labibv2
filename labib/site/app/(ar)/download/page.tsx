import { DownloadPage } from '@/components/pages/Download';
import { pageMeta } from '@/lib/meta';
import { t } from '@/lib/strings';

export const metadata = pageMeta('ar', '/download/', t('ar', 'meta.download.title'), t('ar', 'meta.download.description'));

export default function Page() {
  return <DownloadPage lang="ar" />;
}

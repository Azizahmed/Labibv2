import { DownloadPage } from '@/components/pages/Download';
import { pageMeta } from '@/lib/meta';
import { t } from '@/lib/strings';

export const metadata = pageMeta('en', '/download/', t('en', 'meta.download.title'), t('en', 'meta.download.description'));

export default function Page() {
  return <DownloadPage lang="en" />;
}

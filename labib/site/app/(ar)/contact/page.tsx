import { ContactPage } from '@/components/pages/Help';
import { pageMeta } from '@/lib/meta';
import { t } from '@/lib/strings';

export const metadata = pageMeta('ar', '/contact/', t('ar', 'meta.contact.title'), t('ar', 'meta.contact.description'));

export default function Page() {
  return <ContactPage lang="ar" />;
}

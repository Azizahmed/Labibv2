import { ContactPage } from '@/components/pages/Help';
import { pageMeta } from '@/lib/meta';
import { t } from '@/lib/strings';

export const metadata = pageMeta('en', '/contact/', t('en', 'meta.contact.title'), t('en', 'meta.contact.description'));

export default function Page() {
  return <ContactPage lang="en" />;
}

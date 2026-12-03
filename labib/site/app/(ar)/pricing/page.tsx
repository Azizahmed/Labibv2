import { PricingPage } from '@/components/pages/Pricing';
import { pageMeta } from '@/lib/meta';
import { t } from '@/lib/strings';

export const metadata = pageMeta('ar', '/pricing/', t('ar', 'meta.pricing.title'), t('ar', 'meta.pricing.description'));

export default function Page() {
  return <PricingPage lang="ar" />;
}

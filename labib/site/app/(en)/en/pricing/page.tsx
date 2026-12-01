import { PricingPage } from '@/components/pages/Pricing';
import { pageMeta } from '@/lib/meta';
import { t } from '@/lib/strings';

export const metadata = pageMeta('en', '/pricing/', t('en', 'meta.pricing.title'), t('en', 'meta.pricing.description'));

export default function Page() {
  return <PricingPage lang="en" />;
}

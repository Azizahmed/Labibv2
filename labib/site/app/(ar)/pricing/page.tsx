import { PricingPage } from '@/components/pages/Pricing';
import { pageMeta } from '@/lib/meta';
import { PERSONAL } from '@/lib/plans';
import { t } from '@/lib/strings';

export const metadata = pageMeta('ar', '/pricing/', t('ar', 'meta.pricing.title'), t('ar', 'meta.pricing.description', { price: PERSONAL[0]!.monthly }));

export default function Page() {
  return <PricingPage lang="ar" />;
}

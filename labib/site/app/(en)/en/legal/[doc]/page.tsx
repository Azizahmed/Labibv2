import { LegalPageView } from '@/components/pages/Legal';
import { renderLegal } from '@/lib/legal';
import { pageMeta } from '@/lib/meta';
import { LEGAL_DOCS, type LegalDoc } from '@/lib/site';
import { t } from '@/lib/strings';

export const dynamicParams = false;
export const generateStaticParams = () => LEGAL_DOCS.map((doc) => ({ doc }));

export async function generateMetadata({ params }: { params: Promise<{ doc: LegalDoc }> }) {
  const { doc } = await params;
  const { title } = renderLegal(doc, 'en');
  return pageMeta('en', `/legal/${doc}/`, `${title} · ${t('en', 'brand.name')}`, t('en', `meta.legal.${doc}`));
}

export default async function Page({ params }: { params: Promise<{ doc: LegalDoc }> }) {
  const { doc } = await params;
  return <LegalPageView lang="en" doc={doc} />;
}

import { Root } from '@/components/Root';
export { viewport } from '@/lib/meta';

export default function Layout({ children }: { children: React.ReactNode }) {
  return <Root lang="ar">{children}</Root>;
}

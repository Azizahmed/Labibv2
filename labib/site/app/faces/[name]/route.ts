/**
 * The ready agents' faces as pictures of their own (`/faces/sales-floor-0.svg`), written at build time, so a page with
 * sixty of them stays light and the browser gets each one when it comes into view. Only faces that move are drawn
 * inside a page (components/Face.tsx).
 */
import { faceSvg, readFaces } from '@/lib/catalogue';

export const dynamic = 'force-static';
export const dynamicParams = false;
export const generateStaticParams = () => [...readFaces().keys()].map((id) => ({ name: `${id}.svg` }));

export async function GET(_: Request, { params }: { params: Promise<{ name: string }> }) {
  const id = (await params).name.replace(/\.svg$/, '');
  return new Response(faceSvg({ id, face: readFaces().get(id)! }), { headers: { 'content-type': 'image/svg+xml' } });
}

/**
 * The ready agents' faces as pictures of their own (`/faces/sales-floor-0.svg`), written at build time, so a page with
 * sixty of them stays light and the browser gets each one when it comes into view. Only faces that move are drawn
 * inside a page (components/Face.tsx).
 */
import { safeId, styleSvg } from '@labib/avatar/core';
import { readFaces } from '@/lib/catalogue';

export const dynamic = 'force-static';
export const dynamicParams = false;
export const generateStaticParams = () => [...readFaces().keys()].map((id) => ({ name: `${id}.svg` }));

export async function GET(_: Request, { params }: { params: Promise<{ name: string }> }) {
  const id = (await params).name.replace(/\.svg$/, '');
  const svg = styleSvg(readFaces().get(id)!, { id: safeId(id), state: 'idle' });
  return new Response(svg.includes('xmlns=') ? svg : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'), { headers: { 'content-type': 'image/svg+xml' } });
}

/**
 * What a picture stands on, in the colours of the house (lib/palette.ts) so it holds in light and in dark: a length of
 * Sadu, a Najdi front under the sky, the page's own quiet gray, or a flat colour. `heard`: it says something
 * the words beside it don't, so a screen reader reads it too. With it, the small coloured square an icon sits in.
 */
import { CLOTH } from '@/lib/sadu';
import { Crest } from './Crest';
import { Icon } from './Icon';
import type { IconName } from './icons';
import { Sadu } from './Sadu';

export type Kind = 'cloth' | 'wall' | 'plain' | `#${string}`;

export function Ground({ on, id, className, heard = false, children }: { on: Kind; id: string; className: string; heard?: boolean; children: React.ReactNode }) {
  const flat = on.startsWith('#');
  return (
    <div className={flat ? className : `${className} on-${on}`} style={flat ? { background: on } : undefined} aria-hidden={heard ? undefined : true}>
      {on === 'cloth' ? <Sadu grid={CLOTH} cell={5} id={`${id}-cloth`} fill /> : null}
      {on === 'wall' ? <Crest id={id} /> : null}
      <div>{children}</div>
    </div>
  );
}

export const Badge = ({ icon, color }: { icon: IconName; color: string }) => <span className="badge" style={{ background: color }}><Icon name={icon} size={20} /></span>;

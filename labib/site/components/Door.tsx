/**
 * A Najdi door: planks, a painted Sadu band, and someone behind it. `open` is how far the leaf has swung, in degrees.
 * The house's rooms and the permission choices are both made of it.
 */
import { DOOR } from '@/lib/sadu';
import { Sadu } from './Sadu';

export function Door({ id, open, children }: { id: string; open: number; children: React.ReactNode }) {
  return (
    <span className="door" style={{ '--open': `${-open}deg` } as React.CSSProperties} aria-hidden="true">
      <span className="inside">{children}</span>
      <span className="leaf"><Sadu grid={DOOR} cell={2} id={`${id}-a`} /><i /><Sadu grid={DOOR} cell={2} id={`${id}-b`} /></span>
    </span>
  );
}

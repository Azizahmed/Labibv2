/**
 * A workspace's mark: a rounded square in its colour with its pattern's dots (`@labib/workspaces/marks`), or its
 * uploaded logo. A hairline in the text colour keeps the tile's edge in sight on the light and the dark ground alike.
 * It is a picture, so it never mirrors.
 */
import { useState } from 'react';
import { markColour, patternDots, type Mark } from '@labib/workspaces/marks';
import { markLabel } from './model';

const AT = [6.5, 12, 17.5] as const;

export function WorkspaceMark({ mark, size = 20, logoUrl, label, className }: {
  mark: Pick<Mark, 'colour' | 'pattern'> & { logo?: string | undefined };
  size?: number;
  /** the logo's address, when the mark has one this window can show */
  logoUrl?: string | null | undefined;
  /** what a screen reader says (default: the colour and pattern); '' hides it */
  label?: string;
  className?: string;
}) {
  const [broken, setBroken] = useState<string | null>(null);
  const said = label ?? markLabel(mark);
  const a11y = said ? { role: 'img' as const, 'aria-label': said } : { 'aria-hidden': true as const };
  const radius = Math.max(4, Math.round(size * 0.28));
  if (logoUrl && broken !== logoUrl) {
    return (
      <span {...a11y} className={className} style={{ display: 'inline-block', width: size, height: size, flexShrink: 0, borderRadius: radius, overflow: 'hidden', boxShadow: 'inset 0 0 0 1px color-mix(in srgb, var(--ab-fg, #000) 14%, transparent)' }}>
        <img src={logoUrl} alt="" draggable={false} onError={() => setBroken(logoUrl)} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
      </span>
    );
  }
  const c = markColour(mark);
  const dots = patternDots(mark.pattern);
  const r = dots.length > 6 ? 2 : 2.3;
  return (
    <svg {...a11y} className={className} width={size} height={size} viewBox="0 0 24 24" style={{ flexShrink: 0, display: 'block' }}>
      <rect x="0.5" y="0.5" width="23" height="23" rx={(radius / size) * 24} fill={c.fill} style={{ stroke: 'color-mix(in srgb, var(--ab-fg, #000) 14%, transparent)' }} strokeWidth="1" />
      {dots.map(([x, y]) => <circle key={`${x}${y}`} cx={AT[x]} cy={AT[y]} r={r} fill={c.ink} />)}
    </svg>
  );
}

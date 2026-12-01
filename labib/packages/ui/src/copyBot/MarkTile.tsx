/**
 * A workspace's mark, small: its colour as a rounded tile and its pattern as dots on a 3×3 grid (`markPaint`). Copy to…
 * shows it beside each workspace a bot can go to. Drawn the same in both directions: a mark is a picture, not text.
 */
import { markPaint } from './model';

export function MarkTile({ mark, size = 18, className }: { mark: { colour: number; pattern: number }; size?: number; className?: string }) {
  const { fill, dots } = markPaint(mark);
  const cell = size / 3;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className={className} aria-hidden="true" style={{ flexShrink: 0, direction: 'ltr' }}>
      <rect width={size} height={size} rx={size * 0.28} fill={fill} />
      {dots.map((on, i) => (on ? <circle key={i} cx={cell * (i % 3) + cell / 2} cy={cell * Math.floor(i / 3) + cell / 2} r={cell * 0.22} fill="#fff" fillOpacity={0.92} /> : null))}
    </svg>
  );
}

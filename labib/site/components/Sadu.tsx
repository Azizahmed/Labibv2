/** A length of Sadu cloth (lib/sadu.ts), repeated to fill its box. `cell`: how big a stitch is, in pixels. */
import { paths, REPEAT } from '@/lib/sadu';

export function Sadu({ grid, cell, id, className, fill = false }: { grid: Parameters<typeof paths>[0]; cell: number; id: string; className?: string; fill?: boolean }) {
  // each row is a thread: a little darker along its lower edge
  const rows = grid.map((_, y) => `M0 ${y + 0.7}h${REPEAT}v.3H0z`).join('');
  return (
    <svg className={className ? `sadu ${className}` : 'sadu'} width="100%" height={fill ? '100%' : grid.length * cell} aria-hidden="true" focusable="false">
      <defs>
        <pattern id={id} width={REPEAT * cell} height={grid.length * cell} patternUnits="userSpaceOnUse">
          <g transform={`scale(${cell})`} shapeRendering="crispEdges">
            {paths(grid).map(([c, d]) => <path key={c} d={d} fill={`var(--sadu-${c})`} />)}
            <path d={rows} fill="#000" fillOpacity=".13" />
          </g>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}

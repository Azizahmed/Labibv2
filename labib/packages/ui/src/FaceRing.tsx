/**
 * The ring around a bot's face in its header (BotHero): its tile's outline a few px out, faint under the pointer, darker
 * while the face picker is open. The tile's corner is 22 of its 100 (@labib/avatar portrait.ts); the ring's grows with it.
 */
export function FaceRing({ size, className, gap = 4, line = 1.5 }: {
  /** the face's size (px) */
  size: number; className?: string;
  /** how far out of the face, and how thick (px) */
  gap?: number; line?: number;
}) {
  const out = gap + line / 2;
  return (
    <svg aria-hidden viewBox={`0 0 ${size} ${size}`} width={size} height={size} fill="none" className={`pointer-events-none absolute overflow-visible ${className ?? ''}`}>
      <rect x={-out} y={-out} width={size + 2 * out} height={size + 2 * out} rx={size * 0.22 + out} stroke="currentColor" strokeWidth={line} />
    </svg>
  );
}

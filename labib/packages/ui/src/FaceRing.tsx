/**
 * The round ring around a bot's face in its header (BotHero): its outline a few px out, faint under the pointer, darker
 * while the face picker is open. AppuBot drew it with `OutlineRing` (features/bots/LookTile.tsx), following its robot's
 * body; AppuBot 2026.1128.4 dropped that ring, and Labib's face is round, so this is the same drawing for a circle.
 */
import { useId } from 'react';
import { botAvatarLook } from '@appubot/chat-core';

export function FaceRing({ size, className, gap = 4, line = 1.5 }: {
  /** the face's size (px) */
  size: number; className?: string;
  /** how far out of the face, and how thick (px) */
  gap?: number; line?: number;
}) {
  const id = `face-ring-${useId().replace(/[^\w-]/g, '')}`;
  const body = botAvatarLook('circle', '#000000').body;
  // the face's box is 100 units across
  const unit = 100 / size;
  return (
    <svg aria-hidden viewBox="0 0 100 100" width={size} height={size} fill="none" className={`pointer-events-none absolute overflow-visible ${className ?? ''}`}>
      <mask id={id} maskUnits="userSpaceOnUse" x={-30} y={-30} width={160} height={160}>
        <path d={body} stroke="#fff" strokeWidth={2 * (gap + line) * unit} strokeLinejoin="round" />
        <path d={body} fill="#000" stroke="#000" strokeWidth={2 * gap * unit} strokeLinejoin="round" />
      </mask>
      <rect x={-30} y={-30} width={160} height={160} fill="currentColor" mask={`url(#${id})`} />
    </svg>
  );
}

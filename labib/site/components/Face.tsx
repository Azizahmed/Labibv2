/**
 * An agent's face, drawn at build time from Labib's own avatar kit (@labib/avatar, the app's faces) as inline SVG.
 * Mirrors the app's LabibAvatar without React state: the motion is avatar.css's (a breath and a blink on hover, all the
 * time with `animate`; nothing under reduced motion). The markup comes from the kit's tables only, so it is safe as
 * inner HTML. `id` must be unique on the page (the SVG filters are document-wide).
 */
import { safeId, styleSvg, type AvatarState, type AvatarStyle } from '@labib/avatar/core';

export function Face({ face, id, size = 40, state = 'idle', animate = false, label, className }: {
  face: AvatarStyle; id: string; size?: number; state?: AvatarState; animate?: boolean; label?: string; className?: string;
}) {
  const svg = styleSvg(face, { id: safeId(id), state });
  return (
    <span
      className={className ? `ff-host ${className}` : 'ff-host'}
      style={{ width: size, height: size }}
      data-animate={animate ? 'always' : undefined}
      data-state={state}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

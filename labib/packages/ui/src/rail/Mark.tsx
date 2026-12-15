/**
 * Labib's mark at the top of the rail (finding #72): the owner's logo (2026-12-15), the sage tile with its darker side
 * wearing round cream glasses, no word. A picture, not a button: a click on it does nothing (the rail's empty space
 * around it still drags the window).
 *
 * Drawn from `markSvg` (@labib/brand), the logo's master picture as the icons are made from it, sharp up to 128 px at
 * 2x. It is always in full colour: the sage tile carries its own cream glasses, so it reads on a light or a dark rail.
 */
import { t } from '@appubot/chat-core';
import { markSvg } from '@labib/brand';

/** the mark's size on the rail, in px */
export const MARK_SIZE = 32;

/** the mark as an image URL (the renderer's CSP allows `data:` images) */
export const MARK_URL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markSvg)}`;

export function LabibMark({ size = MARK_SIZE }: { size?: number }) {
  return <img src={MARK_URL} width={size} height={size} alt={t('labib.rail.mark')} draggable={false} className="lb-rail-logo" />;
}

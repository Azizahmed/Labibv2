/**
 * Labib's mark at the top of the rail (finding #72): the brand kit's green rounded square with two eye slots, no word.
 * A picture, not a button: a click on it does nothing (the rail's empty space around it still drags the window).
 *
 * Drawn from the Labib theme's `markSvg` (@labib/brand), the same vector the logo files are made from, so it stays sharp at
 * any scale. It is always in full colour: its own cream face sits inside the green, so it reads on a light or a dark rail.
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

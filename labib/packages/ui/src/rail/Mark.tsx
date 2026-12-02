/**
 * Labib's mark at the top of the rail (finding #72): the brand kit's green rounded square with two dots, no word.
 * A picture, not a button: a click on it does nothing (the rail's empty space around it still drags the window).
 *
 * The kit's raster mark (`@labib/brand/assets/labib-mark.png`, its cream ground cut away) until the brand's SVG lands.
 */
import { t } from '@appubot/chat-core';
import markUrl from '@labib/brand/assets/labib-mark.png';

/** the mark's size on the rail, in px */
export const MARK_SIZE = 32;

export function LabibMark({ size = MARK_SIZE }: { size?: number }) {
  return <img src={markUrl} width={size} height={size} alt={t('labib.rail.mark')} draggable={false} className="lb-rail-logo" />;
}

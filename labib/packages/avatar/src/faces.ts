/** The few fixed looks and swatch rules `pick` and `studio` share (crates/labib-avatar/src/pick.rs). */
import { characterLook } from './catalog';
import { colourForSlot, nearestSlot } from './derive';
import { parseHex } from './colour';
import { shapeStyle, type AvatarStyle } from './style';

/** The swatches the new-agent page offers: the default face's dark gray first, then the hues in order. */
export const PAGE_SWATCHES: readonly number[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

/** The dark gray swatch, the first of the colours. */
export const DARK_GRAY = 0;

/** The face a new agent gets when nobody picked one: the round shape (the circle) in dark gray, wearing its own face. */
export const DEFAULT_FACE: AvatarStyle = Object.freeze(shapeStyle('circle', DARK_GRAY));

/** The colour a page swatch shows a face in: the style's own swatch, or for a character the swatch nearest its own colour. */
export function swatchOf(style: AvatarStyle): number | null {
  if (style.character !== null) {
    const rgb = parseHex(characterLook(style.character).colour) ?? 0;
    return colourForSlot(nearestSlot(rgb));
  }
  return style.colour;
}

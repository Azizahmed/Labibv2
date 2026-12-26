/** The few fixed looks and swatch rules `pick` and `studio` share (crates/labib-avatar/src/pick.rs). */
import { COLOURS, SAGE_SWATCH, characterLook, isPortrait } from './catalog';
import { colourForSlot, nearestSlot } from './derive';
import { parseHex } from './colour';
import { portraitStyle, shapeStyle, type AvatarStyle } from './style';

/** The crate's page swatches (pick.rs): the default face's dark gray first, then the hues in order. "Surprise me" draws
 *  from these, as the crate does, so it picks the same faces for the same nonce. */
export const CRATE_SWATCHES: readonly number[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

/** The swatches the new-agent page offers: the crate's, then Labib's sage (LABIB: the owner, 2026-12-15). */
export const PAGE_SWATCHES: readonly number[] = [...CRATE_SWATCHES, SAGE_SWATCH];

/** The dark gray swatch, the first of the colours. */
export const DARK_GRAY = 0;

/** The kit's default: the round shape (the circle) in dark gray, wearing its own face. */
export const KIT_DEFAULT_FACE: AvatarStyle = Object.freeze(shapeStyle('circle', DARK_GRAY));

/** LABIB: the face an agent wears when nothing says which: the first of the owner's characters. */
export const DEFAULT_FACE: AvatarStyle = Object.freeze(portraitStyle('man-1'));

/** The colour a page swatch shows a face in: the style's own swatch (a portrait on its own background has none), or for a kit character the swatch nearest its own colour. */
export function swatchOf(style: AvatarStyle): number | null {
  // a character on the background it comes on shows that one as picked
  if (isPortrait(style.character)) return style.colour ?? COLOURS.indexOf(characterLook(style.character).colour);
  if (style.character !== null) {
    const rgb = parseHex(characterLook(style.character).colour) ?? 0;
    return colourForSlot(nearestSlot(rgb));
  }
  return style.colour;
}

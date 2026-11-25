/**
 * What the avatar studio's pickers do to a draft style (crates/labib-avatar/src/studio.rs; the kit's
 * `studio-pickers.tsx` and `studio-motion.tsx`): picking a character drops the shape and its colour; picking a shape
 * tints it with the colour the face shows (a character's nearest swatch), or the violet; a colour always applies:
 * a shape takes it, and a character becomes its own body shape in that colour, keeping its face and eyes; the eye
 * size moves in the slider's steps. Every function returns a new style and leaves the draft as it was.
 */
import {
  CHARACTERS, DEFAULT_SWATCH, EYE_SIZE_MAX, EYE_SIZE_MIN, EYE_SIZE_STEP, SHAPES, characterLook,
  type Character, type Expression, type Shape,
} from './catalog';
import { DEFAULT_FACE, swatchOf } from './faces';
import { clamp, roundAway } from './num';
import { bodyKey, type AvatarStyle } from './style';

/** The draft with `character` picked. */
export const pickCharacter = (style: AvatarStyle, character: Character): AvatarStyle => ({
  ...style, character, shape: null, colour: null,
});

/** The draft with the owl picked from the characters' row: the owl in its own colour, keeping the draft's face and eyes. */
export const pickOwl = (style: AvatarStyle): AvatarStyle => ({
  ...style, character: null, shape: 'owl', colour: DEFAULT_FACE.colour,
});

/** Whether the characters' row shows the owl as picked: the owl shape in its own colour. */
export const isOwlPick = (style: AvatarStyle): boolean =>
  style.character === null && style.shape === 'owl' && style.colour === DEFAULT_FACE.colour;

/** The colour a shape picked now is tinted with: the draft's own swatch, a character's nearest one, or the violet. */
export const tint = (style: AvatarStyle): number => swatchOf(style) ?? DEFAULT_SWATCH;

/** The draft with `shape` picked. */
export const pickShape = (style: AvatarStyle, shape: Shape): AvatarStyle => ({
  ...style, character: null, shape, colour: tint(style),
});

export const pickExpression = (style: AvatarStyle, expression: Expression): AvatarStyle => ({ ...style, expression });

/**
 * The draft with swatch `colour`. A shape takes it; a character becomes its own body shape in that colour, keeping
 * the face it wore and its eye size (a character's colour is its own, by the style's rules).
 */
export function pickColour(style: AvatarStyle, colour: number): AvatarStyle {
  if (style.character !== null) {
    const look = characterLook(style.character);
    return {
      character: null,
      shape: look.shape,
      colour,
      expression: style.expression === 'own' ? look.face : style.expression,
      eyeSize: style.eyeSize,
    };
  }
  return { ...style, colour };
}

/** The draft with the eye size `size`, in the slider's steps and range. */
export function setEyeSize(style: AvatarStyle, size: number): AvatarStyle {
  const steps = roundAway((size - EYE_SIZE_MIN) / EYE_SIZE_STEP);
  const stepped = clamp(EYE_SIZE_MIN + steps * EYE_SIZE_STEP, EYE_SIZE_MIN, EYE_SIZE_MAX);
  return { ...style, eyeSize: roundAway(stepped * 100) / 100 };
}

/** A number for the draft's body (the character, or the shape and swatch), which the studio's portrait replays its transition on. */
export function bodyNumber(style: AvatarStyle): number {
  const { character, shape, colour } = bodyKey(style);
  if (character !== null) return CHARACTERS.indexOf(character) + 1;
  return 1000 + (shape === null ? 0 : SHAPES.indexOf(shape) + 1) * 100 + (colour === null ? 99 : colour);
}

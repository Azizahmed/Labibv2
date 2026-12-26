/**
 * One agent's saved choices: a named character, or a shape tinted with a swatch; an expression; an eye size.
 *
 * The rules are the kit's backend's (`schemas.py`, AgenticOS, Apache 2.0), as crates/labib-avatar/src/style.rs
 * keeps them: exactly one of a character or a shape, a character keeps its own colour, a swatch is 0..=12 (Labib's sage is the thirteenth) and the
 * eye size is 0.7..=1.6. A saved style is checked each time it is read.
 *
 * LABIB: the owner's characters ({@link PORTRAITS}) are the one exception: each may stand on a background of
 * `BACKDROPS`, kept in `colour`; without one it stands on its own. They are drawn as they are, so an expression and an
 * eye size change nothing on them.
 */
import {
  BACKDROPS, COLOURS, EYE_SIZE_MAX, EYE_SIZE_MIN, PORTRAITS, SHAPE_SWATCHES, characterLook, isCharacter, isExpression, isPortrait, isShape,
  retiredShape, type Character, type Expression, type Portrait, type Shape,
} from './catalog';
import { channels, parseHex } from './colour';
import { hash } from './hash';

/** A face's saved style. Build one with {@link characterStyle} or {@link shapeStyle}. */
export interface AvatarStyle {
  character: Character | null;
  shape: Shape | null;
  /** A swatch index into COLOURS: a shape's (`null` draws the fallback colour) or a portrait's background (`null`: its own). */
  colour: number | null;
  expression: Expression;
  /** The eyes' scale; a style saved before the slider existed reads as 1. */
  eyeSize: number;
}

/** Why a style breaks the rules. */
export type StyleError = 'oneBody' | 'characterColour' | 'swatch' | 'backdrop' | 'eyeSize';

export const STYLE_ERROR_MESSAGES: Record<StyleError, string> = {
  oneBody: 'Choose a character or a shape, not both and not neither',
  characterColour: 'A character keeps its own colour; pick a shape to tint it',
  swatch: 'A colour is a swatch from 0 to 12',
  backdrop: 'A character stands on a background from 12 to 23',
  eyeSize: 'The eye size is from 0.7 to 1.6',
};

/** A character wearing its own face. */
export const characterStyle = (character: Character): AvatarStyle => ({
  character, shape: null, colour: null, expression: 'own', eyeSize: 1,
});

/** LABIB: one of the owner's characters, on its own background or on one of `BACKDROPS`. */
export const portraitStyle = (portrait: Portrait, backdrop: number | null = null): AvatarStyle => ({
  ...characterStyle(portrait), colour: backdrop,
});

/** A shape in a swatch, wearing its own face. */
export const shapeStyle = (shape: Shape, colour: number | null = null): AvatarStyle => ({
  character: null, shape, colour, expression: 'own', eyeSize: 1,
});

export const withExpression = (style: AvatarStyle, expression: Expression): AvatarStyle => ({ ...style, expression });
export const withEyeSize = (style: AvatarStyle, eyeSize: number): AvatarStyle => ({ ...style, eyeSize });

/** Whether the style keeps the rules: the first rule it breaks, or `null`. */
export function checkStyle(style: AvatarStyle): StyleError | null {
  if ((style.character === null) === (style.shape === null)) return 'oneBody';
  if (isPortrait(style.character)) {
    if (style.colour !== null && !BACKDROPS.includes(style.colour)) return 'backdrop';
  } else {
    if (style.character !== null && style.colour !== null) return 'characterColour';
    if (style.colour !== null && !(Number.isInteger(style.colour) && style.colour >= 0 && style.colour < SHAPE_SWATCHES)) return 'swatch';
  }
  if (!(style.eyeSize >= EYE_SIZE_MIN && style.eyeSize <= EYE_SIZE_MAX)) return 'eyeSize';
  return null;
}

/** The two styles are the same face. */
export const sameStyle = (a: AvatarStyle, b: AvatarStyle): boolean =>
  a.character === b.character && a.shape === b.shape && a.colour === b.colour && a.expression === b.expression && a.eyeSize === b.eyeSize;

/** The same body, for the studio's "has the body changed": the character (and its background), or the shape and swatch. */
export function bodyKey(style: AvatarStyle): { character: Character | null; shape: Shape | null; colour: number | null } {
  if (style.character !== null) return { character: style.character, shape: null, colour: isPortrait(style.character) ? style.colour : null };
  return { character: null, shape: style.shape, colour: style.colour };
}

export const sameBody = (a: AvatarStyle, b: AvatarStyle): boolean => {
  const x = bodyKey(a), y = bodyKey(b);
  return x.character === y.character && x.shape === y.shape && x.colour === y.colour;
};

export type StyleResult = { ok: true; style: AvatarStyle } | { ok: false; error: StyleError | 'unreadable' };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const absent = (v: unknown): boolean => v === undefined || v === null;

/**
 * A style read from somewhere else (parsed JSON), checked against the rules. Reads what the Rust side writes
 * (`{"character":null,"shape":"diamond","colour":11,"expression":"sleepy","eye_size":0.85}`) and the camelCase form
 * (`eyeSize`). Unknown keys are ignored. A missing expression reads as `own`, a missing eye size as 1.
 */
export function parseStyle(input: unknown): StyleResult {
  const unreadable = { ok: false, error: 'unreadable' } as const;
  if (!isRecord(input)) return unreadable;
  const { character, shape, colour } = input;
  if (!absent(character) && !isCharacter(character)) return unreadable;
  if (!absent(shape) && !isShape(shape)) return unreadable;
  if (!absent(colour)) {
    if (typeof colour !== 'number' || !Number.isInteger(colour)) return unreadable;
    if (colour < 0 || colour > 255) return { ok: false, error: 'swatch' };
  }
  const expression = input.expression === undefined ? 'own' : input.expression;
  if (!isExpression(expression)) return unreadable;
  const rawEye = input.eye_size !== undefined ? input.eye_size : input.eyeSize;
  const eyeSize = rawEye === undefined ? 1 : rawEye;
  if (typeof eyeSize !== 'number') return unreadable;
  const style: AvatarStyle = {
    character: absent(character) ? null : (character as Character),
    shape: absent(shape) ? null : (shape as Shape),
    colour: absent(colour) ? null : (colour as number),
    expression,
    eyeSize,
  };
  const error = checkStyle(style);
  return error ? { ok: false, error } : { ok: true, style };
}

/**
 * A saved style as it is worn today: a shape that is no longer offered (the owl) becomes the one that took its
 * place (the circle), keeping its colour, face and eyes. Any other style is returned as it is.
 */
export function currentStyle(style: AvatarStyle): AvatarStyle {
  if (style.shape === null) return style;
  const shape = retiredShape(style.shape);
  return shape === style.shape ? style : { ...style, shape };
}

/** A colour's place on the wheel in degrees; `null` for a grey, which has none. */
function hue(rgb: number): number | null {
  const [r, g, b] = channels(rgb);
  const most = Math.max(r, g, b);
  const range = most - Math.min(r, g, b);
  if (range < 20) return null;
  const at = most === r ? (g - b) / range : most === g ? 2 + (b - r) / range : 4 + (r - g) / range;
  return (at * 60 + 360) % 360;
}

/**
 * The background nearest to `rgb` (`0xrrggbb`): what an older face's or a bot's own colour becomes behind a character.
 * Nearest in hue, since the backgrounds are softer than the colours they stand for: a bright pink is the dusty pink. A
 * grey is the light grey.
 */
export function nearestBackdrop(rgb: number): number {
  const want = hue(rgb);
  let best = BACKDROPS[0]!;
  let least = Infinity;
  for (const n of BACKDROPS) {
    const have = hue(parseHex(COLOURS[n]!) ?? 0);
    if (want === null || have === null) {
      if (want === have) return n;
      continue;
    }
    const apart = Math.abs(want - have);
    const d = Math.min(apart, 360 - apart);
    if (d < least) { least = d; best = n; }
  }
  return best;
}

/** The character `handle` always picks, on the background nearest to `rgb` when a colour was chosen. */
export const portraitFor = (handle: string, rgb: number | null = null): AvatarStyle =>
  portraitStyle(PORTRAITS[(hash(handle) >>> 3) % PORTRAITS.length]!, rgb === null ? null : nearestBackdrop(rgb));

/**
 * LABIB: a saved style as it is worn since the owner's characters replaced the kit (2026-12-26): one of them stays as it
 * is; a kit character or shape becomes the one its look always picks, on the background nearest to its colour.
 */
export function wornStyle(style: AvatarStyle): AvatarStyle {
  if (isPortrait(style.character)) return style;
  const colour = style.character !== null ? characterLook(style.character).colour : style.colour === null ? null : COLOURS[style.colour]!;
  return portraitFor(`${style.character ?? style.shape}:${style.colour}:${style.expression}`, colour === null ? null : parseHex(colour));
}

/**
 * For a record's optional style field: a style that is missing, unreadable or breaks the rules reads as `null`
 * (the derived face), so one hand-edited style never stops the rest of the file from loading. A style saved with the
 * kit reads as one of the owner's characters ({@link wornStyle}), so a bot that wore it is moved over as its record loads.
 */
export function lenient(input: unknown): AvatarStyle | null {
  const r = parseStyle(input);
  return r.ok ? wornStyle(r.style) : null;
}

/** The style as the Rust side saves it (snake_case `eye_size`), for files and wires both read. */
export const styleToWire = (style: AvatarStyle): {
  character: Character | null; shape: Shape | null; colour: number | null; expression: Expression; eye_size: number;
} => ({
  character: style.character, shape: style.shape, colour: style.colour, expression: style.expression, eye_size: style.eyeSize,
});

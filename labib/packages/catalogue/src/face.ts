import {
  EYE_SIZE_MAX, EYE_SIZE_MIN, FACE_BACKDROP_MAX, FACE_BACKDROP_MIN, FACE_CHARACTERS, FACE_EXPRESSIONS, FACE_PORTRAITS, FACE_SHAPES, FACE_SWATCHES,
  type FaceCharacter, type FaceExpression, type FaceLine, type FacePortrait, type FaceShape,
} from './types';

/** A face line the kit's rules refuse (`message` says why). */
export class FaceLineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FaceLineError';
  }
}

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

/**
 * Reads a face line's value (after `face:`), by the rules of Labib (Rust)'s `labib-avatar/src/line.rs`:
 * `character=` or `shape=` (one of them), `colour=` a swatch 0 to 12 for a shape or a background 12 to 23 for a portrait, `expression=` (default `own`),
 * `eyes=` the eye size 0.7 to 1.6 (default 1).
 */
export function parseFaceLine(text: string): FaceLine {
  let character: FaceCharacter | undefined;
  let shape: FaceShape | undefined;
  let colour: number | undefined;
  let expression: FaceExpression = 'own';
  let eyes = 1;
  const seen = new Set<string>();
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const at = word.indexOf('=');
    if (at < 0) throw new FaceLineError(`${JSON.stringify(word)} is not key=value`);
    const key = word.slice(0, at);
    const value = word.slice(at + 1);
    if (seen.has(key)) throw new FaceLineError(`${key} is given twice`);
    seen.add(key);
    switch (key) {
      case 'character':
        if (!(FACE_CHARACTERS as readonly string[]).includes(value)) throw new FaceLineError(`no character ${JSON.stringify(value)}`);
        character = value as FaceCharacter;
        break;
      case 'shape': {
        // the owl is retired (wave 2 item 9): a line that still names it wears the circle, in the colour it gives
        const named = value === 'owl' ? 'circle' : value;
        if (!(FACE_SHAPES as readonly string[]).includes(named)) throw new FaceLineError(`no shape ${JSON.stringify(value)}`);
        shape = named as FaceShape;
        break;
      }
      case 'colour':
        if (!/^\d+$/.test(value) || Number(value) > 255) throw new FaceLineError(`the colour is a swatch 0 to ${FACE_SWATCHES - 1}, not ${JSON.stringify(value)}`);
        colour = Number(value);
        break;
      case 'expression':
        if (!(FACE_EXPRESSIONS as readonly string[]).includes(value)) throw new FaceLineError(`no expression ${JSON.stringify(value)}`);
        expression = value as FaceExpression;
        break;
      case 'eyes':
        if (!NUMBER.test(value)) throw new FaceLineError(`the eye size is a number, not ${JSON.stringify(value)}`);
        eyes = Number(value);
        break;
      default:
        throw new FaceLineError(`${JSON.stringify(key)} is not part of a face`);
    }
  }
  const face: FaceLine = {
    ...(character !== undefined ? { character } : {}),
    ...(shape !== undefined ? { shape } : {}),
    ...(colour !== undefined ? { colour } : {}),
    expression,
    eyes,
  };
  checkFace(face);
  return face;
}

/** One of the owner's twenty characters. */
export const isPortrait = (c: FaceCharacter | undefined): c is FacePortrait => (FACE_PORTRAITS as readonly string[]).includes(c ?? '');

/** Whether a face keeps the kit's rules; throws a `FaceLineError` when it does not. */
export function checkFace(f: FaceLine): void {
  if ((f.character === undefined) === (f.shape === undefined)) throw new FaceLineError('Choose a character or a shape, not both and not neither');
  if (isPortrait(f.character)) {
    if (f.colour !== undefined && !(f.colour >= FACE_BACKDROP_MIN && f.colour <= FACE_BACKDROP_MAX)) throw new FaceLineError(`A character stands on a background from ${FACE_BACKDROP_MIN} to ${FACE_BACKDROP_MAX}`);
  } else if (f.character !== undefined && f.colour !== undefined) throw new FaceLineError('A character keeps its own colour; pick a shape to tint it');
  else if (f.colour !== undefined && f.colour >= FACE_SWATCHES) throw new FaceLineError(`A colour is a swatch from 0 to ${FACE_SWATCHES - 1}`);
  if (!(f.eyes >= EYE_SIZE_MIN && f.eyes <= EYE_SIZE_MAX)) throw new FaceLineError(`The eye size is from ${EYE_SIZE_MIN} to ${EYE_SIZE_MAX}`);
}

/** A face as a face line's value (what `parseFaceLine` reads back). */
export function writeFaceLine(f: FaceLine): string {
  const parts: string[] = [];
  if (f.character !== undefined) parts.push(`character=${f.character}`);
  else if (f.shape !== undefined) parts.push(`shape=${f.shape}`);
  if (f.colour !== undefined) parts.push(`colour=${f.colour}`);
  if (f.expression !== 'own') parts.push(`expression=${f.expression}`);
  if (f.eyes !== 1) parts.push(`eyes=${f.eyes}`);
  return parts.join(' ');
}

/** Labib's default face: the first of the owner's characters, on its own background. Used when an agent names no face. */
export const DEFAULT_FACE: FaceLine = { character: 'man-1', expression: 'own', eyes: 1 };

/** The swatches' colours, by number (Labib (Rust) `labib-avatar` `COLOURS`). */
export const FACE_COLOURS: readonly string[] = [
  '#4a4a55', '#9a6440', '#e8383f', '#f2682a', '#f4c22b', '#36c26a', '#17b3a3', '#3b7be8', '#7b3fe4', '#e83f9a', '#8f8f99', '#d4d4dc',
  '#6e9072', // LABIB: sage, the logo's green (the owner, 2026-12-15)
  // LABIB: the backgrounds behind the owner's characters (2026-12-26)
  '#5a8f7b', '#527999', '#9e5a63', '#b07d5b', '#7a7296', '#649bb5', '#a3738b', '#b5a46d', '#4a8b8c', '#b3726b', '#e2e5e9',
];

const portrait = (colour: string): { shape: FaceShape; colour: string } => ({ shape: 'squircle', colour });

/** A character's body and colour (`Character::look`); a portrait's tile and the background it was drawn on. */
export const CHARACTER_LOOKS: Record<FaceCharacter, { shape: FaceShape; colour: string }> = {
  nexo: { shape: 'squircle', colour: '#f25a24' },
  vita: { shape: 'hexagon', colour: '#36c26a' },
  cloe: { shape: 'triangle', colour: '#ef3d8f' },
  malu: { shape: 'circle', colour: '#7c3aed' },
  yoshi: { shape: 'capsule', colour: '#ef3b3b' },
  fred: { shape: 'hexagon', colour: '#f6c12b' },
  'man-1': portrait('#a3738b'), 'man-2': portrait('#b07d5b'), 'woman-1': portrait('#4a8b8c'), 'woman-2': portrait('#7a7296'), 'man-3': portrait('#e2e5e9'),
  'woman-3': portrait('#649bb5'), 'man-4': portrait('#b5a46d'), 'man-5': portrait('#527999'), 'woman-4': portrait('#5a8f7b'), 'woman-5': portrait('#9e5a63'),
  'man-6': portrait('#b5a46d'), 'woman-6': portrait('#7a7296'), 'man-7': portrait('#a3738b'), 'woman-7': portrait('#6e9072'), 'man-8': portrait('#b3726b'),
  'man-9': portrait('#527999'), 'woman-8': portrait('#7a7296'), 'woman-9': portrait('#9e5a63'), 'man-10': portrait('#649bb5'), 'man-11': portrait('#b07d5b'),
};

/**
 * A face as the avatar package's saved style (`@labib/avatar` `AvatarStyle`: `null` for what is not set, `eyeSize` for the eye
 * size), the form `bots.create` and `bots.update` take as `avatarStyle`. A plain object: this package does not import the avatar.
 */
export interface FaceStyle {
  character: FaceCharacter | null;
  shape: FaceShape | null;
  colour: number | null;
  expression: FaceExpression;
  eyeSize: number;
}

export const faceToStyle = (f: FaceLine): FaceStyle => ({
  character: f.character ?? null, shape: f.shape ?? null, colour: f.colour ?? null, expression: f.expression, eyeSize: f.eyes,
});

/**
 * The other way: a saved style as a catalogue face line's object (what a picker's pick becomes on the new-agent page).
 * The avatar package still draws the retired owl; a style wearing it becomes the circle here.
 */
export const styleToFace = (s: Omit<FaceStyle, 'shape'> & { shape: FaceShape | 'owl' | null }): FaceLine => ({
  ...(s.character !== null ? { character: s.character } : {}),
  ...(s.shape !== null ? { shape: s.shape === 'owl' ? 'circle' : s.shape } : {}),
  ...(s.colour !== null ? { colour: s.colour } : {}),
  expression: s.expression,
  eyes: s.eyeSize,
});

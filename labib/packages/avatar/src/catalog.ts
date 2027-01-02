/**
 * LABIB: the owner's twenty characters (2026-12-26) are the faces an agent wears now: {@link PORTRAITS}, each on a tile
 * whose colour can change ({@link BACKDROPS}). The kit below them (its characters, shapes and expressions) is no longer
 * offered: a style saved with it is worn as one of the twenty (style.ts `wornStyle`). It stays drawable for the Rust fixtures.
 *
 * What a face can be: six characters, twelve shapes (the kit's eleven and Labib's owl, which is drawn but no longer offered), sixteen expressions (and
 * `own`), thirteen colours (the kit's twelve and Labib's sage) and an eye size; nine states to show what the agent is doing (the kit's eight and Labib's
 * `working`), and five body transitions for the studio.
 *
 * A TypeScript port of crates/labib-avatar/src/catalog.rs, which ports the Fluffy Avatars kit's `catalog.ts`
 * (AgenticOS, Apache 2.0; see NOTICE). The lists, their order and their names are the kit's: a style saved by one
 * reads the same in the other.
 */

export const SHAPES = [
  'circle', 'pebble', 'squircle', 'capsule', 'triangle', 'hexagon', 'cloud', 'droplet', 'square', 'diamond', 'pentagon',
  /** (Labib) Not one of the kit's: added last, so the faces the kit's eleven derive stay as they were. */
  'owl',
] as const;
export type Shape = (typeof SHAPES)[number];

/** The kit's eleven, in its order: what a derived face is picked from. */
export const KIT_SHAPES: readonly Shape[] = SHAPES.slice(0, 11);

/**
 * The shapes the pickers offer: the kit's eleven. The owl is no longer one to pick (the owner, wave 2 item 9,
 * 2026-12-07); it stays drawable only so the port keeps the Rust crate's output, and a saved owl reads as the circle
 * ({@link retiredShape}).
 */
export const PICKER_SHAPES: readonly Shape[] = KIT_SHAPES;

/** A shape that is no longer offered, and the one a saved style wearing it switches to (its colour kept). */
export const retiredShape = (shape: Shape): Shape => (shape === 'owl' ? 'circle' : shape);

/** The face a style asks for. `own` stands for the character's face, or {@link SHAPE_FACE} on a bare shape. */
export const EXPRESSIONS = [
  'own', 'neutral', 'attentive', 'surprised', 'excited', 'happy', 'laughing', 'angry', 'sad', 'scared', 'suspicious',
  'confused', 'curious', 'proud', 'shy', 'unimpressed', 'sleepy',
] as const;
export type Expression = (typeof EXPRESSIONS)[number];

/** A face that is drawn: every expression but `own`. */
export type Face = Exclude<Expression, 'own'>;
export const FACES: readonly Face[] = EXPRESSIONS.slice(1) as Face[];

/**
 * What the agent is doing, drawn over the face. Never stored: see `live`. LABIB: `working` (a tool or an app in use) is
 * not one of the kit's: added last, so the kit's keep their places.
 */
export const AVATAR_STATES = ['idle', 'wink', 'wideEyes', 'thinking', 'writing', 'notification', 'asleep', 'failed', 'working'] as const;
export type AvatarState = (typeof AVATAR_STATES)[number];

/** How the studio's portrait moves when its body changes. A preview, like the state: not stored. */
export const TRANSITIONS = ['flip', 'pop', 'warp', 'dissolve', 'cut'] as const;
export type Transition = (typeof TRANSITIONS)[number];

/** The kit's named characters: a body, a colour and a face of its own. */
export const CHARACTERS = ['nexo', 'vita', 'cloe', 'malu', 'yoshi', 'fred'] as const;
export type KitCharacter = (typeof CHARACTERS)[number];

/** LABIB: the owner's characters, in the order of their picture. What an agent wears, and what the pickers offer. */
export const PORTRAITS = [
  'man-1', 'man-2', 'woman-1', 'woman-2', 'man-3', 'woman-3', 'man-4', 'man-5', 'woman-4', 'woman-5',
  'man-6', 'woman-6', 'man-7', 'woman-7', 'man-8', 'man-9', 'woman-8', 'woman-9', 'man-10', 'man-11',
] as const;
export type Portrait = (typeof PORTRAITS)[number];
export type Character = KitCharacter | Portrait;

/** The background each one comes on until somebody picks another: always one of {@link BACKDROPS}, near in kind to the one it was drawn on. */
export const PORTRAIT_COLOUR: Readonly<Record<Portrait, string>> = {
  'man-1': '#a3738b', 'man-2': '#b07d5b', 'woman-1': '#4a8b8c', 'woman-2': '#7a7296', 'man-3': '#e2e5e9',
  'woman-3': '#649bb5', 'man-4': '#b5a46d', 'man-5': '#527999', 'woman-4': '#5a8f7b', 'woman-5': '#9e5a63',
  'man-6': '#b5a46d', 'woman-6': '#7a7296', 'man-7': '#a3738b', 'woman-7': '#6e9072', 'man-8': '#b3726b',
  'man-9': '#527999', 'woman-8': '#7a7296', 'woman-9': '#9e5a63', 'man-10': '#649bb5', 'man-11': '#b07d5b',
};

/**
 * Body colours, by swatch index 0..=12: the index is what a style stores. The first twelve are the kit's (and the
 * Rust crate's); LABIB: the thirteenth is Labib's sage, the logo's green (the owner, 2026-12-15), added at the end so
 * no saved index moves.
 */
export const COLOURS: readonly string[] = [
  '#4a4a55', '#9a6440', '#e8383f', '#f2682a', '#f4c22b', '#36c26a', '#17b3a3', '#3b7be8', '#7b3fe4', '#e83f9a',
  '#8f8f99', '#d4d4dc', '#6e9072',
  // LABIB: the backgrounds behind the twenty characters (the owner, 2026-12-26): his eleven
  '#5a8f7b', '#527999', '#9e5a63', '#b07d5b', '#7a7296', '#649bb5', '#a3738b', '#b5a46d', '#4a8b8c', '#b3726b', '#e2e5e9',
];

/** How many of them a kit shape can take: the kit's twelve and sage. */
export const SHAPE_SWATCHES = 13;

/** LABIB: the backgrounds a character can stand on, as the pickers show them: the owner's eleven and Labib's sage. */
export const BACKDROPS: readonly number[] = [13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 12];

/** LABIB: the sage swatch (`#6e9072`, the logo's green), offered on the new-agent page after the kit's hues. */
export const SAGE_SWATCH = 12;

/** A character's body, colour and face. */
export interface CharacterLook {
  shape: Shape;
  colour: string;
  face: Face;
  /** Degrees to turn the body: Vita stands its hexagon on a corner. */
  turn: number | null;
}

const LOOKS: Record<KitCharacter, CharacterLook> = {
  nexo: { shape: 'squircle', colour: '#f25a24', face: 'angry', turn: null },
  vita: { shape: 'hexagon', colour: '#36c26a', face: 'suspicious', turn: 30 },
  cloe: { shape: 'triangle', colour: '#ef3d8f', face: 'proud', turn: null },
  malu: { shape: 'circle', colour: '#7c3aed', face: 'confused', turn: null },
  yoshi: { shape: 'capsule', colour: '#ef3b3b', face: 'unimpressed', turn: null },
  fred: { shape: 'hexagon', colour: '#f6c12b', face: 'surprised', turn: null },
};

/** What the character looks like. A character keeps its own colour; picking a shape instead is what tints. */
export const characterLook = (character: Character): CharacterLook => (isPortrait(character)
  ? { shape: 'squircle', colour: PORTRAIT_COLOUR[character], face: 'happy', turn: null }
  : { ...LOOKS[character] });

/** The face a bare shape wears when its style says `own`. */
export const SHAPE_FACE: Face = 'neutral';

/** The colour a bare shape takes when its style picks none: the kit's violet. */
export const DEFAULT_COLOUR = '#7b3fe4';

/** The swatch the studio tints a shape with when the style has none yet (the violet, swatch 8). */
export const DEFAULT_SWATCH = 8;

/** The eye-size slider's ends; a style outside them is refused, a drawing clamps to them. */
export const EYE_SIZE_MIN = 0.7;
export const EYE_SIZE_MAX = 1.6;
/** The slider's step in the studio. */
export const EYE_SIZE_STEP = 0.05;

/** The colour a bare shape without a swatch is drawn in, as 0xrrggbb. */
export const FALLBACK = 0x7b3fe4;

const isIn = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value);
export const isShape = (v: unknown): v is Shape => isIn(SHAPES, v);
export const isExpression = (v: unknown): v is Expression => isIn(EXPRESSIONS, v);
export const isPortrait = (v: unknown): v is Portrait => isIn(PORTRAITS, v);
export const isCharacter = (v: unknown): v is Character => isIn(CHARACTERS, v) || isPortrait(v);
export const isAvatarState = (v: unknown): v is AvatarState => isIn(AVATAR_STATES, v);
export const isTransition = (v: unknown): v is Transition => isIn(TRANSITIONS, v);

/** The face an expression draws; `null` for `own`. */
export const faceOf = (expression: Expression): Face | null => (expression === 'own' ? null : expression);

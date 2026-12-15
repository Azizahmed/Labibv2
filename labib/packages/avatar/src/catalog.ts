/**
 * What a face can be: six characters, twelve shapes (the kit's eleven and Labib's owl, which is drawn but no longer offered), sixteen expressions (and
 * `own`), thirteen colours (the kit's twelve and Labib's sage) and an eye size; eight states to show what the agent is doing, and five body transitions
 * for the studio.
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

/** What the agent is doing, drawn over the face. Never stored: see `live`. */
export const AVATAR_STATES = ['idle', 'wink', 'wideEyes', 'thinking', 'writing', 'notification', 'asleep', 'failed'] as const;
export type AvatarState = (typeof AVATAR_STATES)[number];

/** How the studio's portrait moves when its body changes. A preview, like the state: not stored. */
export const TRANSITIONS = ['flip', 'pop', 'warp', 'dissolve', 'cut'] as const;
export type Transition = (typeof TRANSITIONS)[number];

/** A named character: a body, a colour and a face of its own. */
export const CHARACTERS = ['nexo', 'vita', 'cloe', 'malu', 'yoshi', 'fred'] as const;
export type Character = (typeof CHARACTERS)[number];

/**
 * Body colours, by swatch index 0..=12: the index is what a style stores. The first twelve are the kit's (and the
 * Rust crate's); LABIB: the thirteenth is Labib's sage, the logo's green (the owner, 2026-12-15), added at the end so
 * no saved index moves.
 */
export const COLOURS: readonly string[] = [
  '#4a4a55', '#9a6440', '#e8383f', '#f2682a', '#f4c22b', '#36c26a', '#17b3a3', '#3b7be8', '#7b3fe4', '#e83f9a',
  '#8f8f99', '#d4d4dc', '#6e9072',
];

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

const LOOKS: Record<Character, CharacterLook> = {
  nexo: { shape: 'squircle', colour: '#f25a24', face: 'angry', turn: null },
  vita: { shape: 'hexagon', colour: '#36c26a', face: 'suspicious', turn: 30 },
  cloe: { shape: 'triangle', colour: '#ef3d8f', face: 'proud', turn: null },
  malu: { shape: 'circle', colour: '#7c3aed', face: 'confused', turn: null },
  yoshi: { shape: 'capsule', colour: '#ef3b3b', face: 'unimpressed', turn: null },
  fred: { shape: 'hexagon', colour: '#f6c12b', face: 'surprised', turn: null },
};

/** What the character looks like. A character keeps its own colour; picking a shape instead is what tints. */
export const characterLook = (character: Character): CharacterLook => ({ ...LOOKS[character] });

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
export const isCharacter = (v: unknown): v is Character => isIn(CHARACTERS, v);
export const isAvatarState = (v: unknown): v is AvatarState => isIn(AVATAR_STATES, v);
export const isTransition = (v: unknown): v is Transition => isIn(TRANSITIONS, v);

/** The face an expression draws; `null` for `own`. */
export const faceOf = (expression: Expression): Face | null => (expression === 'own' ? null : expression);

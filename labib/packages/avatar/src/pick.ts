/**
 * Faces chosen on purpose: the face a new agent is given when nobody picked one, the one "Surprise me" draws next,
 * and the swatches the new-agent page offers. Ported from crates/labib-avatar/src/pick.rs.
 *
 * LABIB: "Surprise me" draws one of the owner's characters ({@link surpriseRandom}). {@link CURATED} and {@link surprise} are
 * the kit's, kept as the crate has them for the fixtures.
 */
import type { Expression, Shape } from './catalog';
import { BACKDROPS, CHARACTERS, SHAPES } from './catalog';
import { hash } from './derive';
import { portraitsFor, type AgentGender } from './gender';
import { CRATE_SWATCHES, KIT_DEFAULT_FACE } from './faces';
import { pickColour, pickShape } from './studio';
import { characterStyle, currentStyle, portraitStyle, sameBody, shapeStyle, withExpression, type AvatarStyle } from './style';

export { DARK_GRAY, DEFAULT_FACE, KIT_DEFAULT_FACE, PAGE_SWATCHES, swatchOf } from './faces';

const shape = (s: Shape, colour: number, expression: Expression): AvatarStyle =>
  Object.freeze({ ...shapeStyle(s, colour), expression });

/** Looks that were chosen on purpose: the default circle, every named character, then shapes in the brighter swatches with a friendly or attentive face. */
export const CURATED: readonly AvatarStyle[] = Object.freeze([
  KIT_DEFAULT_FACE,
  ...CHARACTERS.map((c) => Object.freeze(characterStyle(c))),
  shape('cloud', 7, 'happy'),
  shape('circle', 6, 'curious'),
  shape('squircle', 8, 'attentive'),
  shape('droplet', 9, 'shy'),
  shape('pebble', 5, 'happy'),
  shape('diamond', 3, 'excited'),
  shape('capsule', 4, 'proud'),
  shape('pentagon', 2, 'curious'),
  shape('hexagon', 7, 'attentive'),
  shape('square', 6, 'neutral'),
  shape('triangle', 8, 'happy'),
  shape('cloud', 9, 'laughing'),
  shape('circle', 3, 'happy'),
  shape('squircle', 5, 'curious'),
  shape('droplet', 7, 'attentive'),
  shape('pebble', 4, 'excited'),
  shape('pentagon', 8, 'proud'),
  shape('diamond', 6, 'happy'),
]);

/** The faces a "Surprise me" draws from: friendly and attentive ones (the studio has the rest). */
const SURPRISE_FACES: readonly Expression[] = ['own', 'happy', 'curious', 'attentive', 'excited', 'proud', 'laughing', 'shy'];

/**
 * "Surprise me": the next face from `nonce` (any whole number that changes between presses), never the body `now`
 * has. A third of the draws a named character, else a shape in a page swatch with a friendly face.
 */
export function surprise(now: AvatarStyle, nonce: number): AvatarStyle {
  let n = nonce;
  for (let attempt = 0; attempt < 32; attempt++) {
    const h = hash(`surprise-${n}`);
    // the draw over all twelve shapes, as the Rust crate makes it; one that lands on the owl wears the circle instead
    const next: AvatarStyle = currentStyle(h % 3 === 0
      ? characterStyle(CHARACTERS[(h >>> 2) % CHARACTERS.length] ?? 'nexo')
      : withExpression(
        shapeStyle(SHAPES[(h >>> 3) % SHAPES.length] ?? 'circle', CRATE_SWATCHES[(h >>> 7) % (CRATE_SWATCHES.length - 1)] ?? 0),
        SURPRISE_FACES[(h >>> 11) % SURPRISE_FACES.length] ?? 'own',
      ));
    if (!sameBody(next, now)) return next;
    n += 1;
  }
  // Every draw matched (it cannot, but never loop): the next curated look.
  const at = CURATED.findIndex((c) => sameBody(c, now));
  const i = at < 0 ? 0 : at + 1;
  return { ...(CURATED[i % CURATED.length] ?? KIT_DEFAULT_FACE) };
}

/**
 * LABIB: "Surprise me": another of the owner's characters, never the one worn `now`; half the time as it was drawn, else on
 * one of the backgrounds. For a name whose gender is known (`genderOfName`), one of that gender's. The random source can be
 * injected (any `() => number` in [0, 1)).
 */
export function surpriseRandom(now: AvatarStyle | null = null, rng: () => number = Math.random, gender?: AgentGender): AvatarStyle {
  const others = portraitsFor(gender).filter((p) => p !== now?.character);
  const portrait = others[Math.floor(rng() * others.length)]!;
  return portraitStyle(portrait, rng() < 0.5 ? null : BACKDROPS[Math.floor(rng() * BACKDROPS.length)]!);
}

/** The style with page swatch `colour`: a shape takes it; a character becomes its own body shape in that colour, keeping its face. */
export const withColour = (style: AvatarStyle, colour: number): AvatarStyle => pickColour(style, colour);

/** The style with body `shape` in the colour it shows now. */
export const withShape = (style: AvatarStyle, s: Shape): AvatarStyle => pickShape(style, s);

/** The curated looks as fresh, editable styles. */
export const curatedStyles = (): AvatarStyle[] => CURATED.map((c) => ({ ...c }));

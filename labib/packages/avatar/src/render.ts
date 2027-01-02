/**
 * A clay face as SVG markup: a body shape, a pair of eyes, and a state drawn over them, in a 100x100 box.
 *
 * Ported from crates/labib-avatar/src/render.rs, which ports the Fluffy Avatars kit's `render.ts` (AgenticOS, Apache
 * 2.0; see NOTICE). The markup is the Rust's to the character: same numbers, same order, same attributes. Every
 * value in it comes from the tables here, never from a person's input (the id is the one string passed in, and
 * {@link safeId} holds it to `[A-Za-z0-9_-]`).
 *
 * The finish is matte clay: one SVG filter on the body's path keeps its edge and gives it form from blurred,
 * shifted copies of its alpha, with a faint grain over a radial gradient lit from the top left. The eyes are
 * pressed into it: an inner shadow under their top edge and a lit lip below.
 */
import {
  COLOURS, EYE_SIZE_MAX, EYE_SIZE_MIN, FALLBACK, SHAPE_FACE, characterLook, faceOf, isPortrait,
  type AvatarState, type Face, type Shape,
} from './catalog';
import { desaturate, hex, parseHex, shade } from './colour';
import { clamp, plain as js } from './num';
import { COG, portraitSvg } from './portrait';
import type { AvatarStyle } from './style';

export { hex, parseHex, shade, desaturate } from './colour';

/** A body: its outline, where its eyes sit (the centre line) and the gap between them. */
export interface Body {
  d: string;
  eyeY: number;
  gap: number;
}

/**
 * Each shape's outline. The kit computes the rounded polygons when it loads; these are its results, as written by
 * its JavaScript, so the markup matches to the last digit.
 */
const BODIES: Record<Shape, Body> = {
  circle: { d: 'M50 14a38 38 0 1 1 0 76a38 38 0 1 1 0-76Z', eyeY: 50, gap: 16 },
  pebble: { d: 'M50 17C74 15 90 32 89 55C88 77 70 89 48 88C26 87 11 74 12 52C13 31 27 18 50 17Z', eyeY: 51, gap: 16 },
  squircle: { d: 'M50 14C80 14 88 22 88 52C88 82 80 90 50 90C20 90 12 82 12 52C12 22 20 14 50 14Z', eyeY: 50, gap: 17 },
  capsule: { d: 'M31 29H69A23 23 0 0 1 69 75H31A23 23 0 0 1 31 29Z', eyeY: 52, gap: 17 },
  triangle: {
    d: 'M41.61 26.78Q50 12 58.39 26.78L83.61 71.22Q92 86 75.00 86.00L25.00 86.00Q8 86 16.39 71.22Z',
    eyeY: 64, gap: 14,
  },
  // Flat on top and bottom, as the studio draws it; Vita turns it onto a corner.
  hexagon: {
    d: 'M86.50 42.47Q92 52 86.50 61.53L76.50 78.85Q71 88.37306695894642 60.00 88.37L40.00 88.37Q29.00000000000001 88.37306695894642 23.50 78.85L13.50 61.53Q8 52.00000000000001 13.50 42.47L23.50 25.15Q28.999999999999982 15.62693304105359 40.00 15.63L60.00 15.63Q71 15.626933041053576 76.50 25.15Z',
    eyeY: 52, gap: 16,
  },
  cloud: {
    d: 'M27 82A15 15 0 0 1 15 56A17 17 0 0 1 33 35A19 19 0 0 1 68 31A17 17 0 0 1 86 54A15 15 0 0 1 74 82Z',
    eyeY: 58, gap: 16,
  },
  droplet: { d: 'M50 10C61 27 84 43 84 62A34 34 0 0 1 16 62C16 43 39 27 50 10Z', eyeY: 63, gap: 15 },
  square: {
    d: 'M15.00 29.00Q15 16 28.00 16.00L72.00 16.00Q85 16 85.00 29.00L85.00 73.00Q85 86 72.00 86.00L28.00 86.00Q15 86 15.00 73.00Z',
    eyeY: 51, gap: 17,
  },
  diamond: {
    d: 'M39.52 18.73Q50 8 60.48 18.73L82.52 41.27Q93 52 82.52 62.73L60.48 85.27Q50 96 39.52 85.27L17.48 62.73Q7 52 17.48 41.27Z',
    eyeY: 52, gap: 14,
  },
  pentagon: {
    d: 'M40.29 19.05Q50 12 59.71 19.05L81.19 34.66Q90.8954302006916 41.712269241877266 87.19 53.12L78.98 78.38Q75.27476584857635 89.78773075812273 63.27 89.79L36.73 89.79Q24.72523415142366 89.78773075812273 21.02 78.38L12.81 53.12Q9.104569799308393 41.712269241877266 18.81 34.66Z',
    eyeY: 57, gap: 16,
  },
  // (Labib) A round owl's head, with an ear horn sweeping up at each top corner; the brow and beak are drawn over it.
  owl: {
    d: 'M50 24C42 24 36 23 31 21C24 17 18 12 13 5C11 13 11 23 13 31C9 41 8 53 9 63C11 78 27 92 50 92C73 92 89 78 91 63C92 53 91 41 87 31C89 23 89 13 87 5C82 12 76 17 69 21C64 23 58 24 50 24Z',
    eyeY: 53, gap: 17,
  },
};

export const body = (shape: Shape): Body => BODIES[shape];

/** (Labib) The owl's dark brow: each ear horn's outer edge, running down and in as a brow that meets the other in a V. */
export const OWL_BROW =
  'M13 5C11 13 11 23 13 31C21 33 32 38 40 43C45 46 48 48 50 51L50 45C46 42 41 37 34 32C26 26 19 17 13 5ZM87 5C89 13 89 23 87 31C79 33 68 38 60 43C55 46 52 48 50 51L50 45C54 42 59 37 66 32C74 26 81 17 87 5Z';

/** (Labib) The owl's beak: a small wedge pointing down, below and between the eyes, a shade darker than the body. */
export const OWL_BEAK = 'M43.5 62.5Q50 60.5 56.5 62.5L51.4 73Q50 75.5 48.6 73Z';

/** (Labib) The beak's V: its two sides drawn in the brow's dark brown. */
export const OWL_BEAK_LINE = 'M43.5 62.5L48.6 73Q50 75.5 51.4 73L56.5 62.5';

/** One eye: a pill (rounded bar), an arc (a closed or smiling eye) or a lid line, in the tables' units. */
export type Eye =
  | { kind: 'pill'; w: number; h: number; rot: number; dx: number; dy: number }
  | { kind: 'arc'; w: number; up: boolean; dy: number }
  | { kind: 'line'; w: number; rot: number; dy: number };

const pill = (w: number, h: number): Eye => ({ kind: 'pill', w, h, rot: 0, dx: 0, dy: 0 });
const pillAt = (w: number, h: number, dx: number, dy: number): Eye => ({ kind: 'pill', w, h, rot: 0, dx, dy });
const pillTurned = (w: number, h: number, rot: number, dy: number): Eye => ({ kind: 'pill', w, h, rot, dx: 0, dy });
const arc = (w: number, up: boolean, dy: number): Eye => ({ kind: 'arc', w, up, dy });
const line = (w: number, rot: number, dy: number): Eye => ({ kind: 'line', w, rot, dy });

/** The two eyes for a face, left then right. */
export function faceEyes(face: Face): [Eye, Eye] {
  switch (face) {
    case 'neutral': return [pill(7, 13), pill(7, 13)];
    case 'attentive': return [pill(9, 17), pill(9, 17)];
    case 'surprised': return [pill(11, 14), pill(11, 14)];
    case 'excited': return [pillAt(9, 19, 0, -3), pillAt(9, 19, 0, -3)];
    case 'happy': return [arc(12, true, 0), arc(12, true, 0)];
    case 'laughing': return [arc(14, true, -1), arc(14, true, -1)];
    case 'angry': return [pillTurned(8, 14, -32, 0), pillTurned(8, 14, 32, 0)];
    case 'sad': return [pillTurned(7, 12, 26, 3), pillTurned(7, 12, -26, 3)];
    case 'scared': return [pillAt(12, 19, 2, 0), pillAt(12, 19, -2, 0)];
    case 'suspicious': return [pillAt(8, 9, 4, 0), line(12, 0, -1)];
    case 'confused': return [pill(9, 16), pillAt(6, 8, 0, 3)];
    case 'curious': return [pillAt(8, 15, 3, -3), pillAt(8, 15, 3, -3)];
    case 'proud': return [line(12, 10, -1), line(12, -10, -1)];
    case 'shy': return [pillAt(6, 9, -2, 4), pillAt(6, 9, -2, 4)];
    case 'unimpressed': return [line(13, 0, 1), line(13, 0, 1)];
    case 'sleepy': return [pillAt(6, 6, 0, 4), pillAt(6, 6, 0, 4)];
  }
}

/** Cream, lit from the top left like the clay around it. */
export const EYE_FILL = '#fbf6ec';
export const EYE_SHADE = '#dcd2c0';

/** The tables above are drawn at this scale: big eyes are most of the character. */
export const EYE_SCALE = 1.4;

/** An eye's drawn geometry, in the 100x100 box. */
export type EyeShape =
  | {
    /** A rounded rectangle (`x`, `y` its top left corner) turned `rot` degrees about (`cx`, `cy`). */
    kind: 'rect'; x: number; y: number; w: number; h: number; rx: number; rot: number; cx: number; cy: number;
  }
  | {
    /** A stroked elliptical arc from (`x0`, `y`) to (`x1`, `y`). */
    kind: 'arc'; x0: number; x1: number; y: number; rx: number; ry: number; sweep: 0 | 1; width: number;
  };

/** The markup the kit writes for this eye. */
export function eyeMarkup(eye: EyeShape): string {
  if (eye.kind === 'rect') {
    const rect = `<rect class="ff-eye" x="${js(eye.x)}" y="${js(eye.y)}" width="${js(eye.w)}" height="${js(eye.h)}" rx="${js(eye.rx)}" stroke="none"/>`;
    return eye.rot !== 0 ? `<g transform="rotate(${js(eye.rot)} ${js(eye.cx)} ${js(eye.cy)})">${rect}</g>` : rect;
  }
  return `<path class="ff-eye" d="M${js(eye.x0)} ${js(eye.y)}A${js(eye.rx)} ${js(eye.ry)} 0 0 ${eye.sweep} ${js(eye.x1)} ${js(eye.y)}" fill="none" stroke-width="${js(eye.width)}" stroke-linecap="round"/>`;
}

/** Where and how big one eye is drawn, centred on (`cx`, `cy`). */
export function eyeShape(eye: Eye, cx: number, cy: number, size: number): EyeShape {
  const k = EYE_SCALE * size;
  switch (eye.kind) {
    case 'pill': {
      const x = cx + eye.dx * k;
      const y = cy + eye.dy * k;
      const w = eye.w * k;
      const h = eye.h * k;
      return { kind: 'rect', x: x - w / 2, y: y - h / 2, w, h, rx: w / 2, rot: eye.rot, cx: x, cy: y };
    }
    case 'line': {
      const y = cy + eye.dy * k;
      const w = eye.w * k;
      return { kind: 'rect', x: cx - w / 2, y: y - 3.2 * size, w, h: 6.4 * size, rx: 3.2 * size, rot: eye.rot, cx, cy: y };
    }
    case 'arc': {
      const y = cy + eye.dy * k + (eye.up ? 3 : -3);
      const half = (eye.w * k) / 2;
      return { kind: 'arc', x0: cx - half, x1: cx + half, y, rx: half, ry: half * 0.85, sweep: eye.up ? 1 : 0, width: 6 * size };
    }
  }
}

/** A component transfer applying one linear curve to R, G and B. */
const grey = (slope: number, intercept: number): string =>
  ['R', 'G', 'B'].map((c) => `<feFunc${c} type="linear" slope="${js(slope)}" intercept="${js(intercept)}"/>`).join('');

/** A style as something drawable: the character's body, or the shape in its colour. */
export interface ResolvedAvatar {
  shape: Shape;
  /** `0xrrggbb`. */
  colour: number;
  face: Face;
  /** Degrees the body is turned, for a character whose body sits on a corner. */
  turn: number | null;
  /** The eyes' scale, 1 by default. */
  eyeSize: number;
}

/** The colour a style that names none falls back to (`fallback`, `0xrrggbb`). */
export function resolveStyle(style: AvatarStyle, fallback: number = FALLBACK): ResolvedAvatar {
  if (style.character !== null) {
    const look = characterLook(style.character);
    return {
      shape: look.shape,
      // LABIB: a portrait's colour is the background it stands on
      colour: parseHex((isPortrait(style.character) && style.colour !== null ? COLOURS[style.colour] : undefined) ?? look.colour) ?? fallback,
      face: faceOf(style.expression) ?? look.face,
      turn: look.turn,
      eyeSize: style.eyeSize,
    };
  }
  const swatch = style.colour === null ? undefined : COLOURS[style.colour];
  return {
    shape: style.shape ?? 'circle',
    colour: (swatch === undefined ? null : parseHex(swatch)) ?? fallback,
    face: faceOf(style.expression) ?? SHAPE_FACE,
    turn: null,
    eyeSize: style.eyeSize,
  };
}

/** The face a state draws, whatever the style's own one is. */
export function stateFace(face: Face, state: AvatarState): Face {
  switch (state) {
    case 'thinking': return 'curious';
    case 'notification': return 'attentive';
    case 'failed': return 'sad';
    default: return face;
  }
}

/** The colour the face is drawn in for a state: greyed when it failed. */
export const stateColour = (colour: number, state: AvatarState): number => (state === 'failed' ? desaturate(colour) : colour);

/** The eye size a drawing uses: the style's, held to the slider's range. */
export const clampEyeSize = (size: number): number => clamp(size, EYE_SIZE_MIN, EYE_SIZE_MAX);

/** The two eyes as they are drawn for `face` in `state`, left then right. */
export function eyes(face: Face, state: AvatarState, shape: Shape, size: number): [EyeShape, EyeShape] {
  const { eyeY, gap } = body(shape);
  let [left, right] = faceEyes(face);
  if (state === 'wideEyes') {
    left = pill(12, 21);
    right = pill(12, 21);
  }
  if (state === 'asleep') {
    left = arc(12, false, 0);
    right = arc(12, false, 0);
  }
  if (state === 'wink') right = line(12, -8, 0);
  // Writing, the eyes drop to the page in its lower corner, where the pencil is.
  const [dx, dy] = state === 'writing' ? [2.5, 5] : [0, 0];
  return [eyeShape(left, 50 - gap + dx, eyeY + dy, size), eyeShape(right, 50 + gap + dx, eyeY + dy, size)];
}

/** The line being written (drawn in by the motion, then started again). */
export const ink = (colour: number): string =>
  `<path class="ff-ink" d="M40 95q4-5 8 0t8 0t8 0t8 0" pathLength="100" fill="none" stroke="${hex(shade(colour, -0.35))}" stroke-width="2.6" stroke-linecap="round"/>`;

/** The pencil writing it. */
export const PENCIL =
  '<g class="ff-pencil"><g transform="rotate(35 84 82)">' +
  '<rect x="80" y="60" width="8.5" height="24" rx="1.6" fill="#ffc83d" stroke="#2b2b2b" stroke-width="1.3"/>' +
  '<rect x="80" y="57" width="8.5" height="5" rx="1.6" fill="#ff8fa3" stroke="#2b2b2b" stroke-width="1.3"/>' +
  '<path d="M80 84l4.25 8l4.25-8z" fill="#f3d9b1" stroke="#2b2b2b" stroke-width="1.3" stroke-linejoin="round"/>' +
  '<path d="M83 89.6l1.25 2.4l1.25-2.4z" fill="#2b2b2b"/>' +
  '</g></g>';

/** The notification's blue dot. */
export const PING = '<circle class="ff-ping" cx="82" cy="20" r="8.5" fill="#2f8cff" stroke="#ffffff" stroke-width="3"/>';

/** Sleep's "zz". */
export const zzz = (colour: number): string =>
  `<g class="ff-zzz" fill="none" stroke="${hex(shade(colour, -0.1))}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M72 14h7l-7 8h7"/><path d="M83 4h5l-5 6h5"/></g>`;

/** The thinking dots: centre, radius and how late each one's pulse starts. */
export const THINKING_DOTS: readonly (readonly [number, number, number, number])[] = [
  [70, 9, 3.2, 0], [80, 7, 3.6, 0.2], [90, 5, 4, 0.4],
];

/** What is drawn over the face for a state, outside the breathing body. */
export function overlay(state: AvatarState, colour: number): string {
  switch (state) {
    case 'thinking': {
      const dot = hex(shade(colour, -0.15));
      return `<g class="ff-thinking"><circle cx="70" cy="9" r="3.2" fill="${dot}"/><circle cx="80" cy="7" r="3.6" fill="${dot}"/><circle cx="90" cy="5" r="4" fill="${dot}"/></g>`;
    }
    case 'writing': return ink(colour) + PENCIL;
    case 'notification': return PING;
    case 'asleep': return zzz(colour);
    // Labib's own state: the Rust has no such markup to match
    case 'working': return `<g class="ff-badge">${COG}</g>`;
    default: return '';
  }
}

/**
 * The body's gradient, clay filter and eye gradient (`#{id}-g`, `#{id}-f`, `#{id}-e`).
 *
 * Clay, not fur: the edge stays the path's own, and the form comes from copies of the shape's alpha, blurred and
 * shifted in the box's units (so a face looks the same at every size): a rounded rim darker all round, a lit
 * crescent inside the top left edge and a shaded one inside the bottom right, a faint matte grain over the
 * gradient, and a soft contact shadow below.
 */
export function bodyDefs(id: string, base: number): string {
  let out = `<radialGradient id="${id}-g" cx="36%" cy="28%" r="80%"><stop offset="0" stop-color="${hex(shade(base, 0.2))}"/><stop offset="0.55" stop-color="${hex(base)}"/><stop offset="1" stop-color="${hex(shade(base, -0.3))}"/></radialGradient>`;
  out += `<linearGradient id="${id}-e" x1="0" y1="0" x2="0.6" y2="1"><stop offset="0" stop-color="${EYE_FILL}"/><stop offset="1" stop-color="${EYE_SHADE}"/></linearGradient>`;
  out += `<filter id="${id}-f" x="-20%" y="-20%" width="140%" height="150%" color-interpolation-filters="sRGB">`;
  // The matte grain: a faint, fine mottle laid in by soft light.
  out += '<feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" seed="4" result="noise"/>';
  out += '<feColorMatrix in="noise" type="saturate" values="0" result="noiseGrey"/>';
  out += `<feComponentTransfer in="noiseGrey" result="grain">${grey(0.3, 0.35)}</feComponentTransfer>`;
  out += '<feBlend in="grain" in2="SourceGraphic" mode="soft-light" result="matte"/>';
  out += '<feComposite in="matte" in2="SourceAlpha" operator="in" result="clay"/>';
  // The rounded rim: darker wherever the edge is near.
  out += '<feGaussianBlur in="SourceAlpha" stdDeviation="5" result="wide"/>';
  out += '<feComposite in="SourceAlpha" in2="wide" operator="out" result="rimBand"/>';
  out += `<feFlood flood-color="${hex(shade(base, -0.55))}" flood-opacity="0.3"/><feComposite in2="rimBand" operator="in" result="rim"/>`;
  // The shaded crescent inside the bottom right edge.
  out += '<feGaussianBlur in="SourceAlpha" stdDeviation="2.6" result="soft"/>';
  out += '<feOffset in="soft" dx="-2.5" dy="-3.5" result="up"/>';
  out += '<feComposite in="SourceAlpha" in2="up" operator="out" result="lowBand"/>';
  out += `<feFlood flood-color="${hex(shade(base, -0.6))}" flood-opacity="0.45"/><feComposite in2="lowBand" operator="in" result="shadow"/>`;
  // The lit crescent inside the top left edge.
  out += '<feOffset in="soft" dx="2" dy="3" result="down"/>';
  out += '<feComposite in="SourceAlpha" in2="down" operator="out" result="highBand"/>';
  out += `<feFlood flood-color="${hex(shade(base, 0.55))}" flood-opacity="0.5"/><feComposite in2="highBand" operator="in" result="light"/>`;
  // The contact shadow, below the body.
  out += '<feGaussianBlur in="SourceAlpha" stdDeviation="2.2" result="cast"/>';
  out += '<feOffset in="cast" dx="0.5" dy="3" result="castDown"/>';
  out += `<feFlood flood-color="${hex(shade(base, -0.8))}" flood-opacity="0.35"/><feComposite in2="castDown" operator="in" result="ground"/>`;
  out += '<feMerge><feMergeNode in="ground"/><feMergeNode in="clay"/><feMergeNode in="rim"/><feMergeNode in="shadow"/><feMergeNode in="light"/></feMerge>';
  out += '</filter>';
  return out;
}

/**
 * The eyes' filter (`#{id}-s`), with its region as the kit writes it (`region` = `null`) or fixed in the box's own
 * units. The eyes are pressed into the clay: a soft shadow inside their top left edge, and a lit lip of clay just
 * below them.
 */
export function eyeFilter(id: string, base: number, region: readonly [number, number, number, number] | null = null): string {
  let out = region === null
    ? `<filter id="${id}-s" x="-30%" y="-30%" width="160%" height="170%" color-interpolation-filters="sRGB">`
    : `<filter id="${id}-s" filterUnits="userSpaceOnUse" x="${js(region[0])}" y="${js(region[1])}" width="${js(region[2])}" height="${js(region[3])}" color-interpolation-filters="sRGB">`;
  // The shadow inside the top left edge.
  out += '<feOffset in="SourceAlpha" dx="0.5" dy="1.2" result="sunk"/>';
  out += '<feComposite in="SourceAlpha" in2="sunk" operator="out" result="edge"/>';
  out += '<feGaussianBlur in="edge" stdDeviation="0.7" result="edgeSoft"/>';
  out += `<feFlood flood-color="${hex(shade(base, -0.55))}" flood-opacity="0.5"/><feComposite in2="edgeSoft" operator="in"/><feComposite in2="SourceAlpha" operator="in" result="inner"/>`;
  // The lit lip below.
  out += '<feOffset in="SourceAlpha" dx="0" dy="1" result="below"/>';
  out += '<feComposite in="below" in2="SourceAlpha" operator="out" result="lipBand"/>';
  out += '<feGaussianBlur in="lipBand" stdDeviation="0.4" result="lipSoft"/>';
  out += `<feFlood flood-color="${hex(shade(base, 0.45))}" flood-opacity="0.6"/><feComposite in2="lipSoft" operator="in" result="lip"/>`;
  out += '<feMerge><feMergeNode in="lip"/><feMergeNode in="SourceGraphic"/><feMergeNode in="inner"/></feMerge>';
  out += '</filter>';
  return out;
}

/** The body path's markup. */
export function bodyPath(id: string, avatar: ResolvedAvatar): string {
  const turn = avatar.turn !== null && avatar.turn !== 0 ? ` transform="rotate(${js(avatar.turn)} 50 52)"` : '';
  let out = `<path d="${body(avatar.shape).d}" fill="url(#${id}-g)" filter="url(#${id}-f)"${turn}/>`;
  if (avatar.shape === 'owl') {
    // The brow in the body's clay filter, so it reads as a separate piece of clay laid on; the beak crisp over a
    // soft shadow, its sides lined in the brow's brown.
    const dark = hex(shade(avatar.colour, -0.5));
    out += `<path d="${OWL_BROW}" fill="${dark}" filter="url(#${id}-f)"/>`;
    out += `<filter id="${id}-b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.2"/></filter>`;
    out += `<path d="${OWL_BEAK}" fill="${dark}" opacity="0.45" transform="translate(-0.8 1.6)" filter="url(#${id}-b)"/>`;
    out += `<linearGradient id="${id}-k" x1="0.2" y1="0" x2="0.6" y2="1"><stop offset="0" stop-color="${hex(shade(avatar.colour, -0.06))}"/><stop offset="1" stop-color="${hex(shade(avatar.colour, -0.3))}"/></linearGradient>`;
    out += `<path d="${OWL_BEAK}" fill="url(#${id}-k)"/>`;
    out += `<path d="${OWL_BEAK_LINE}" fill="none" stroke="${dark}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  return out;
}

/** Options for {@link fluffySvg}. */
export interface FluffyOptions {
  /** Unique within a page that holds several: filter and gradient ids are document-global. Only `[A-Za-z0-9_-]`. */
  id: string;
  state?: AvatarState;
  /** A soft disc behind the body. */
  framed?: boolean;
}

/** An id held to `[A-Za-z0-9_-]` (anything else becomes `_`), for the ids of a markup that lives in a page. */
export const safeId = (id: string): string => id.replace(/[^A-Za-z0-9_-]/g, '_');

/** The whole face, as an `<svg>` sized by its container: the kit's `fluffySvg`, to the character. */
export function fluffySvg(avatar: ResolvedAvatar, options: FluffyOptions): string {
  const { id } = options;
  const state: AvatarState = options.state ?? 'idle';
  const framed = options.framed ?? false;
  const base = stateColour(avatar.colour, state);
  const face = stateFace(avatar.face, state);
  const eyeSize = clampEyeSize(avatar.eyeSize);
  let out = `<svg class="ff" viewBox="0 0 100 100" width="100%" height="100%" aria-hidden="true" focusable="false" data-state="${state}">`;
  out += '<defs>';
  out += bodyDefs(id, base);
  out += eyeFilter(id, base, null);
  out += '</defs>';
  if (framed) out += `<circle cx="50" cy="50" r="50" fill="${hex(shade(base, 0.82))}"/>`;
  // The body in the state's colour, as its layer draws it (the owl's beak takes its shade from it).
  out += `<g class="ff-body">${bodyPath(id, { ...avatar, colour: base })}`;
  out += `<g class="ff-eyes" filter="url(#${id}-s)" fill="url(#${id}-e)" stroke="url(#${id}-e)">`;
  for (const eye of eyes(face, state, avatar.shape, eyeSize)) out += eyeMarkup(eye);
  out += '</g></g>';
  out += overlay(state, base);
  out += '</svg>';
  return out;
}

/** A style drawn: one of the owner's characters (portrait.ts), else {@link resolveStyle} then {@link fluffySvg}. */
export const styleSvg = (style: AvatarStyle, options: FluffyOptions & { fallback?: number }): string => {
  const avatar = resolveStyle(style, options.fallback ?? FALLBACK);
  return isPortrait(style.character) ? portraitSvg(style.character, avatar.colour, options) : fluffySvg(avatar, options);
};

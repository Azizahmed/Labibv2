/**
 * One of the owner's twenty characters as SVG markup, in a 100x100 box: a rounded tile in the background's colour, the
 * fine dots over its lower part, and the person standing on its foot, exactly as drawn (portraitArt.ts). Only the tile's
 * colour ever changes.
 *
 * What the agent is doing shows as a small white bubble in the top corner (dots while it thinks, a line while it writes, zz
 * while it sleeps), readable on any background, or as the kit's blue dot when it waits for the person. The `ff-*` classes
 * are the kit's, so avatar.css moves them.
 */
import type { AvatarState, Portrait } from './catalog';
import { desaturate, hex } from './colour';
import { PORTRAIT_ART } from './portraitArt';

/** The tile's corner. */
const RADIUS = 22;
const INK = '#26262c';

const bubble = (inside: string): string =>
  `<rect x="55" y="4" width="41" height="21" rx="10.5" fill="#ffffff" stroke="#000000" stroke-opacity="0.12" stroke-width="1"/>${inside}`;

/** What is drawn over the tile for a state. */
export function portraitOverlay(state: AvatarState): string {
  switch (state) {
    case 'thinking':
      return bubble(`<g class="ff-thinking"><circle cx="66" cy="14.5" r="3" fill="${INK}"/><circle cx="75.5" cy="14.5" r="3" fill="${INK}"/><circle cx="85" cy="14.5" r="3" fill="${INK}"/></g>`);
    case 'writing':
      return bubble(`<path class="ff-ink" d="M63.5 14.5q3-4 6 0t6 0t6 0t6 0" pathLength="100" fill="none" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>`);
    case 'notification':
      return '<circle class="ff-ping" cx="87" cy="13" r="9" fill="#2f8cff" stroke="#ffffff" stroke-width="3"/>';
    case 'asleep':
      return bubble(`<g class="ff-zzz" fill="none" stroke="${INK}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M65 10h8l-8 9h8"/><path d="M79 12h6l-6 6h6"/></g>`);
    default:
      return '';
  }
}

export interface PortraitOptions {
  /** Unique within the page, already held to `[A-Za-z0-9_-]` (`safeId`): the clip's and the dots' ids are document-global. */
  id: string;
  state?: AvatarState;
  /** The background fills the square, for a place that crops the picture to a shape of its own (Telegram's circle). */
  framed?: boolean;
}

/** `portrait` on a tile of `colour` (`0xrrggbb`), as an `<svg>` sized by its container. */
export function portraitSvg(portrait: Portrait, colour: number, { id, state = 'idle', framed = false }: PortraitOptions): string {
  const failed = state === 'failed';
  const away = failed || state === 'asleep';
  return `<svg class="ff" viewBox="0 0 100 100" width="100%" height="100%" aria-hidden="true" focusable="false" data-state="${state}">`
    + `<defs><clipPath id="${id}-c"><rect x="0" y="0" width="100" height="100" rx="${framed ? 0 : RADIUS}"/></clipPath>`
    + `<pattern id="${id}-d" width="5.8" height="5.8" patternUnits="userSpaceOnUse"><path d="M0 0h1.8v1.8h-1.8zM2.9 2.9h1.8v1.8h-1.8z" fill="#000000" fill-opacity="0.13"/></pattern></defs>`
    + `<g class="ff-tile" clip-path="url(#${id}-c)"><rect x="0" y="0" width="100" height="100" fill="${hex(failed ? desaturate(colour) : colour)}"/>`
    + `<rect x="0" y="58" width="100" height="42" fill="url(#${id}-d)"/>`
    // a little larger than the tile, so its own cut edges are never seen
    + `<g class="ff-body"${away ? ' opacity="0.6"' : ''}><image href="data:image/webp;base64,${PORTRAIT_ART[portrait]}" x="-2" y="-2.5" width="104" height="104"/></g></g>`
    // light grey, or a colour close to the page's, still has an edge
    + (framed ? '' : `<rect x="0.5" y="0.5" width="99" height="99" rx="${RADIUS - 0.5}" fill="none" stroke="#000000" stroke-opacity="0.1" stroke-width="1"/>`)
    + `${portraitOverlay(state)}</svg>`;
}

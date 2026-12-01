/**
 * A workspace's mark: one of 12 colours and one of 12 geometric patterns, and an uploaded logo (BACKLOG §2, decision
 * 16). No two workspaces on one computer wear the same colour and pattern, archived ones included, so the pair alone
 * tells them apart in the switcher. Pure: the window (2B), the phone (2D) and the mock import it too.
 *
 * The colours and patterns are data, so every screen draws the same mark: a rounded square filled with the colour, and
 * the pattern's dots on a 3×3 grid over it in the colour's own ink.
 */
import { COLORS } from '@labib/brand';

/**
 * One of the twelve colours. `fill` is the tile; `ink` the dots on it, cream on the deep colours and navy on the light
 * ones, at 3:1 or more against the fill (tested). The fills are Labib's four brand colours and eight companions of the
 * same weight (earth, palm and oasis tones beside the amber), each one readable on the window's light and dark grounds.
 * `id` names it (the strings are `labib.workspaces.colour.<id>`); the index is what a mark stores.
 */
export interface MarkColour { id: string; fill: string; ink: string }

/** the light ink, the owl's eye cream */
const CREAM = '#FBF3E6';
const NAVY = COLORS.navy;

export const MARK_COLOURS: readonly MarkColour[] = [
  { id: 'amber', fill: COLORS.amber, ink: NAVY },
  { id: 'rust', fill: COLORS.rust, ink: CREAM },
  { id: 'gold', fill: COLORS.gold, ink: NAVY },
  // the brand's navy, lifted a step so it still reads as a tile on the dark ground; its dots are the gold
  { id: 'night', fill: '#345872', ink: COLORS.gold },
  { id: 'palm', fill: '#6F8A3C', ink: CREAM },
  { id: 'oasis', fill: '#2F8C82', ink: CREAM },
  { id: 'sky', fill: '#4A7DB3', ink: CREAM },
  { id: 'indigo', fill: '#5D5AA6', ink: CREAM },
  { id: 'date', fill: '#8B4C78', ink: CREAM },
  { id: 'rose', fill: '#C45F6B', ink: CREAM },
  { id: 'sand', fill: '#D6BF94', ink: NAVY },
  { id: 'slate', fill: '#66788A', ink: CREAM },
];

/**
 * One of the twelve patterns: which of the 3×3 grid's dots are drawn, as a 9-bit mask read row by row from the top
 * left (bit 0 the top-left dot, bit 2 the top-right, bit 8 the bottom-right). The grid is drawn as it is in both
 * directions: a mark is a picture, not text, and never mirrors.
 */
export interface MarkPattern { id: string; mask: number }

/** a pattern drawn as three rows of three, top first, `x` a dot: `grid('.x.', 'x.x', '.x.')` */
function grid(...rows: [string, string, string]): number {
  let mask = 0;
  rows.forEach((row, r) => [...row].forEach((c, col) => { if (c === 'x') mask |= 1 << (r * 3 + col); }));
  return mask;
}

export const MARK_PATTERNS: readonly MarkPattern[] = [
  { id: 'diamond', mask: grid('.x.', 'x.x', '.x.') },
  { id: 'grid', mask: grid('xxx', 'xxx', 'xxx') },
  { id: 'cross', mask: grid('x.x', '.x.', 'x.x') },
  { id: 'plus', mask: grid('.x.', 'xxx', '.x.') },
  { id: 'corners', mask: grid('x.x', '...', 'x.x') },
  { id: 'ring', mask: grid('xxx', 'x.x', 'xxx') },
  { id: 'diagonal', mask: grid('x..', '.x.', '..x') },
  { id: 'bars', mask: grid('xxx', '...', 'xxx') },
  { id: 'columns', mask: grid('x.x', 'x.x', 'x.x') },
  { id: 'triangle', mask: grid('.x.', '...', 'x.x') },
  { id: 'line', mask: grid('.x.', '.x.', '.x.') },
  { id: 'cup', mask: grid('x.x', 'x.x', 'xxx') },
];

/** the grid's dots a pattern draws, as [column, row] from the top left (0..2 each) */
export function patternDots(pattern: number): [number, number][] {
  const mask = MARK_PATTERNS[pattern]?.mask ?? 0;
  const dots: [number, number][] = [];
  for (let i = 0; i < 9; i++) if (mask & (1 << i)) dots.push([i % 3, Math.floor(i / 3)]);
  return dots;
}

/**
 * What drawing a mark takes, for a screen with its own drawing (the phone's SVG, the copy dialog's tile): the tile's
 * fill, the dots' ink, and which of the nine dots show, row by row from the top left.
 */
export function markPaint(m: Pick<Mark, 'colour' | 'pattern'>): { fill: string; ink: string; dots: boolean[] } {
  const c = markColour(m);
  const mask = MARK_PATTERNS[m.pattern]?.mask ?? MARK_PATTERNS[0]!.mask;
  return { fill: c.fill, ink: c.ink, dots: Array.from({ length: 9 }, (_, i) => ((mask >> i) & 1) === 1) };
}

/** a mark's colour (the first one for an index out of range, as an old or hand-edited registry could hold) */
export const markColour = (m: Pick<Mark, 'colour'>): MarkColour => MARK_COLOURS[m.colour] ?? MARK_COLOURS[0]!;

export interface Mark { colour: number; pattern: number; logo?: string }

/** Personal's mark when nobody chose one: the first colour and the first pattern (the amber diamond) */
export const PERSONAL_MARK: Mark = { colour: 0, pattern: 0 };

/** the colour and pattern as one number, 0..143 */
export const markKey = (m: Pick<Mark, 'colour' | 'pattern'>): number => m.colour * MARK_PATTERNS.length + m.pattern;

export function validMark(m: Pick<Mark, 'colour' | 'pattern'>): boolean {
  return Number.isInteger(m.colour) && Number.isInteger(m.pattern) && m.colour >= 0 && m.colour < MARK_COLOURS.length && m.pattern >= 0 && m.pattern < MARK_PATTERNS.length;
}

/** whether another item (not `exceptId`) already wears this colour and pattern */
export function markTaken(items: readonly { id: string; mark: Pick<Mark, 'colour' | 'pattern'> }[], mark: Pick<Mark, 'colour' | 'pattern'>, exceptId?: string): boolean {
  const k = markKey(mark);
  return items.some((i) => i.id !== exceptId && markKey(i.mark) === k);
}

/**
 * A free colour and pattern (Shuffle, or a new workspace's first suggestion): random among the pairs nobody wears;
 * null once all 144 are taken.
 */
export function freeMark(items: readonly { id: string; mark: Pick<Mark, 'colour' | 'pattern'> }[], random: () => number = Math.random): Mark | null {
  const taken = new Set(items.map((i) => markKey(i.mark)));
  const free: number[] = [];
  for (let k = 0; k < MARK_COLOURS.length * MARK_PATTERNS.length; k++) if (!taken.has(k)) free.push(k);
  if (!free.length) return null;
  const k = free[Math.min(free.length - 1, Math.floor(random() * free.length))]!;
  return { colour: Math.floor(k / MARK_PATTERNS.length), pattern: k % MARK_PATTERNS.length };
}

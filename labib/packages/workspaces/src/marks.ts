/**
 * A workspace's mark as the registry keeps it: one of 12 colours and one of 12 slots, and an optional logo (BACKLOG §2,
 * decision 16). No two workspaces on one computer hold the same colour and slot, archived ones included. Pure: the
 * window (2B), the phone (2D) and the mock import it too.
 *
 * Nothing draws a mark any more: a workspace shows as its name alone (finding #75, the owner's word; the dot patterns
 * that the slot once picked are gone). The mark stays on disk and on the wire (protocol, registry, backend) so that
 * existing workspaces and older apps keep working; a new workspace is given a free one, unseen.
 */
import { COLORS } from '@labib/brand';

/**
 * One of the twelve colours. `fill` was the tile and `ink` what was drawn on it, cream on the deep colours and navy on
 * the light ones, at 3:1 or more against the fill (tested). The fills are Labib's four brand colours and eight companions
 * of the same weight, each one readable on the window's light and dark grounds. `id` names it; the index is what a mark
 * stores.
 */
export interface MarkColour { id: string; fill: string; ink: string }

/** the light ink, the owl's eye cream */
const CREAM = '#FBF3E6';
const NAVY = COLORS.navy;

export const MARK_COLOURS: readonly MarkColour[] = [
  { id: 'amber', fill: COLORS.amber, ink: NAVY },
  { id: 'rust', fill: COLORS.rust, ink: CREAM },
  { id: 'gold', fill: COLORS.gold, ink: NAVY },
  // the brand's navy, lifted a step so it still reads as a tile on the dark ground; its ink is the gold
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

/** how many slots each colour has (the stored `pattern`, 0..11): twelve workspaces can share a colour */
export const MARK_SLOTS = 12;

/** a mark's colour (the first one for an index out of range, as an old or hand-edited registry could hold) */
export const markColour = (m: Pick<Mark, 'colour'>): MarkColour => MARK_COLOURS[m.colour] ?? MARK_COLOURS[0]!;

export interface Mark { colour: number; pattern: number; logo?: string }

/** Personal's mark when nobody chose one: the first colour (amber), its first slot */
export const PERSONAL_MARK: Mark = { colour: 0, pattern: 0 };

/** the colour and slot as one number, 0..143 */
export const markKey = (m: Pick<Mark, 'colour' | 'pattern'>): number => m.colour * MARK_SLOTS + m.pattern;

export function validMark(m: Pick<Mark, 'colour' | 'pattern'>): boolean {
  return Number.isInteger(m.colour) && Number.isInteger(m.pattern) && m.colour >= 0 && m.colour < MARK_COLOURS.length && m.pattern >= 0 && m.pattern < MARK_SLOTS;
}

/** whether another item (not `exceptId`) already holds this colour and slot */
export function markTaken(items: readonly { id: string; mark: Pick<Mark, 'colour' | 'pattern'> }[], mark: Pick<Mark, 'colour' | 'pattern'>, exceptId?: string): boolean {
  const k = markKey(mark);
  return items.some((i) => i.id !== exceptId && markKey(i.mark) === k);
}

/**
 * A free colour and slot (a new workspace's mark): random among the pairs nobody holds; null once all 144 are taken.
 */
export function freeMark(items: readonly { id: string; mark: Pick<Mark, 'colour' | 'pattern'> }[], random: () => number = Math.random): Mark | null {
  const taken = new Set(items.map((i) => markKey(i.mark)));
  const free: number[] = [];
  for (let k = 0; k < MARK_COLOURS.length * MARK_SLOTS; k++) if (!taken.has(k)) free.push(k);
  if (!free.length) return null;
  const k = free[Math.min(free.length - 1, Math.floor(random() * free.length))]!;
  return { colour: Math.floor(k / MARK_SLOTS), pattern: k % MARK_SLOTS };
}

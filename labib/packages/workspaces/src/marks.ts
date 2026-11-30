/**
 * A workspace's mark: one of 12 colours and one of 12 geometric patterns, and an uploaded logo (BACKLOG §2, decision
 * 16). No two workspaces on one computer wear the same colour and pattern, archived ones included, so the pair alone
 * tells them apart in the switcher. Pure: the window (2B), the phone (2D) and the mock import it too.
 */

export const MARK_COLOURS = 12;
export const MARK_PATTERNS = 12;

export interface Mark { colour: number; pattern: number; logo?: string }

/** Personal's mark when nobody chose one: the first colour and the first pattern */
export const PERSONAL_MARK: Mark = { colour: 0, pattern: 0 };

/** the colour and pattern as one number, 0..143 */
export const markKey = (m: Pick<Mark, 'colour' | 'pattern'>): number => m.colour * MARK_PATTERNS + m.pattern;

export function validMark(m: Pick<Mark, 'colour' | 'pattern'>): boolean {
  return Number.isInteger(m.colour) && Number.isInteger(m.pattern) && m.colour >= 0 && m.colour < MARK_COLOURS && m.pattern >= 0 && m.pattern < MARK_PATTERNS;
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
  for (let k = 0; k < MARK_COLOURS * MARK_PATTERNS; k++) if (!taken.has(k)) free.push(k);
  if (!free.length) return null;
  const k = free[Math.min(free.length - 1, Math.floor(random() * free.length))]!;
  return { colour: Math.floor(k / MARK_PATTERNS), pattern: k % MARK_PATTERNS };
}

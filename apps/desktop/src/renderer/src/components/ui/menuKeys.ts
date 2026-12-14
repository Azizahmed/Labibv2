/**
 * Where a key moves focus in a menu of `count` items whose focused one is `at` (-1: none, the menu just opened from
 * outside it): ↓/↑ step and wrap around, Home/End jump to the ends. null: the key isn't the menu's to handle.
 */
export function menuTarget(key: string, at: number, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case 'ArrowDown': return at < 0 ? 0 : (at + 1) % count;
    case 'ArrowUp': return at <= 0 ? count - 1 : at - 1;
    case 'Home': return 0;
    case 'End': return count - 1;
    default: return null;
  }
}

/**
 * Where a key moves the choice in a radio group of `count` choices whose chosen one is `at`: →/↓ step to the next
 * choice and wrap around, ←/↑ step to the previous choice and wrap around, Home/End jump to the ends. null: the
 * key isn't the group's to handle.
 */
export function radioTarget(key: string, at: number, count: number, rtl = false): number | null {
  if (count <= 0) return null;
  // LABIB: in Arabic the choices run right to left, so ← is the next one and → the one before
  if (rtl && (key === 'ArrowLeft' || key === 'ArrowRight')) key = key === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft';
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown': return (at + 1) % count;
    case 'ArrowLeft':
    case 'ArrowUp': return (at - 1 + count) % count;
    case 'Home': return 0;
    case 'End': return count - 1;
    default: return null;
  }
}

/* ---------- LABIB: right to left (Arabic) ---------- */

/** Whether the interface reads right to left now (lib/i18n.ts sets `<html dir>` from the language). */
export const pageIsRtl = (): boolean => typeof document !== 'undefined' && document.documentElement.dir === 'rtl';

/**
 * The left edge of a menu or popover lined up with its trigger: `start` on the side the reading begins (the trigger's
 * left in English, its right in Arabic), `end` on the other.
 */
export function alignedLeft(anchor: { left: number; right: number }, width: number, align: 'start' | 'end', rtl: boolean): number {
  return (align === 'end') !== rtl ? anchor.right - width : anchor.left;
}

/**
 * The left edge of a submenu beside its item: on the side the reading goes (right in English, left in Arabic), or the
 * other side when there is no room there.
 */
export function besideLeft(item: { left: number; right: number }, width: number, viewport: number, rtl: boolean, gap = 4, edge = 8): number {
  const after = item.right + gap, before = item.left - gap - width;
  if (rtl) return before >= edge ? before : Math.min(after, viewport - edge - width);
  return after + width > viewport - edge ? Math.max(edge, before) : after;
}

/** The arrow key that opens a submenu (the way the reading goes) and the one that closes it. */
export const subMenuKeys = (rtl: boolean): { open: string; close: string } =>
  (rtl ? { open: 'ArrowLeft', close: 'ArrowRight' } : { open: 'ArrowRight', close: 'ArrowLeft' });

/** How long a pause in typing starts a new word for type-ahead. */
export const TYPE_AHEAD_MS = 500;

/** Type-ahead: the item to focus for what was typed in a menu. */
export function typeAheadTarget(labels: readonly string[], at: number, typed: string): number | null {
  const q = typed.toLocaleLowerCase();
  const n = labels.length;
  if (!n || !q.trim()) return null;
  const repeat = [...q].every((c) => c === q[0]);
  const needle = repeat ? q[0]! : q;
  const from = repeat || at < 0 ? at + 1 : at;
  for (let k = 0; k < n; k++) {
    const i = (((from + k) % n) + n) % n;
    if (labels[i]!.trim().toLocaleLowerCase().startsWith(needle)) return i;
  }
  return null;
}

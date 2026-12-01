/**
 * The pinned row at the top of the sidebar (the owner's call, 2026-11-30): the Office manager's tile first, the other
 * pinned tiles after it in the order the app gives them (bots in the order they were made, then pinned groups), three to
 * a row, each a third of the row wide, and a row with fewer than three tiles centred.
 *
 * Pure, so it is tested without a window. The sidebar draws the tiles on a grid of twice as many columns as tiles in a
 * row, each tile two columns wide: a short row starts its first tile `start` columns in, which centres it at the same
 * width. Grid columns follow the writing direction, so the row mirrors in Arabic as the rest of the sidebar does.
 */

/** tiles in a full row */
export const PINNED_PER_ROW = 3;
/** the grid's columns: each tile spans two, so a short row can be offset by half a tile */
export const PINNED_GRID_COLUMNS = PINNED_PER_ROW * 2;

export interface PinnedTile<T> {
  item: T;
  /** the grid column the tile starts on (1-based), set on the first tile of a short row only; absent: the next free one */
  start?: number;
}

/**
 * The tiles in their order, with the start column that centres a short row. `isManager` says which item is the Office
 * manager's (none, or one the app does not know: the order is left as it is).
 */
export function pinnedTiles<T>(items: readonly T[], isManager: (item: T) => boolean, perRow = PINNED_PER_ROW): PinnedTile<T>[] {
  const at = items.findIndex(isManager);
  const ordered = at > 0 ? [items[at]!, ...items.slice(0, at), ...items.slice(at + 1)] : [...items];
  const tiles: PinnedTile<T>[] = ordered.map((item) => ({ item }));
  const short = ordered.length % perRow;
  if (short) {
    // the short row is the last; its first tile moves in by half a tile for each tile it lacks
    const first = tiles[ordered.length - short]!;
    first.start = perRow - short + 1;
  }
  return tiles;
}

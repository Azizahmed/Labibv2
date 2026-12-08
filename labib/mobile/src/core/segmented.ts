/**
 * The phone's one look for a row of choices, the desktop's (@labib/ui Segmented, wave 4, the owner's screenshots of
 * 2026-12-08): a shaded rounded bar, the chosen entry a filled block inside it, its words in the text colour and the rest
 * muted. In dark the block is darker than the bar (the owner's Light / Dark / System example); in light it is the raised
 * white (the Labib theme's own cream), lifted a hair. Pure: ui/Segmented.tsx draws it.
 */
import type { Palette, Scheme } from './theme';

export interface SegmentColors {
  bar: string;
  block: string;
  /** the block's lift: a light shadow in light, none in dark (the block sits lower than the bar there) */
  lift: boolean;
  on: string;
  off: string;
}

export function segmentColors(scheme: Scheme, c: Palette): SegmentColors {
  const dark = scheme === 'dark';
  return {
    bar: c.surface2,
    block: dark ? 'rgba(0,0,0,0.42)' : c.raised,
    lift: !dark,
    on: c.fg,
    off: c.muted,
  };
}

/** The bar's sizes, as on the computer: `sm` 30, `md` 36 tall (a phone's touch wants a little more than the window's). */
export const SEGMENT_SIZE = {
  sm: { height: 30, pad: 10, bar: 10, block: 8, inset: 2 },
  md: { height: 36, pad: 14, bar: 12, block: 9, inset: 3 },
} as const;

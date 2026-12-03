/** The marks as data: twelve colours from Labib's brand and twelve slots each, kept by the registry and drawn nowhere. */
import { describe, expect, it } from 'vitest';
import { COLORS } from '@labib/brand';
import * as marks from '../src/marks';
import { MARK_COLOURS, MARK_SLOTS, PERSONAL_MARK, freeMark, markColour, markKey, validMark } from '../src/marks';

/** WCAG relative luminance and contrast */
const lum = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string): number => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
/** the window's grounds: light page and side, dark page and side (packages/theme backgrounds, neutral) */
const LIGHT = ['#ffffff', '#f7f7f7'];
const DARK = ['#121212', '#0e0e0e'];

describe('the twelve colours', () => {
  it('are twelve, all different, and Labib’s brand colours lead them', () => {
    expect(MARK_COLOURS).toHaveLength(12);
    expect(new Set(MARK_COLOURS.map((c) => c.fill.toLowerCase())).size).toBe(12);
    expect(new Set(MARK_COLOURS.map((c) => c.id)).size).toBe(12);
    expect(MARK_COLOURS.slice(0, 3).map((c) => c.fill)).toEqual([COLORS.amber, COLORS.rust, COLORS.gold]);
    for (const c of MARK_COLOURS) expect(c.fill, c.id).toMatch(/^#[0-9A-Fa-f]{6}$/);
  });

  it('keep an ink that stands out from its fill (3:1, the bar for a picture)', () => {
    for (const c of MARK_COLOURS) expect(contrast(c.fill, c.ink), c.id).toBeGreaterThanOrEqual(3);
  });

  it('read as a tile on the light ground and on the dark one', () => {
    for (const c of MARK_COLOURS) for (const g of [...LIGHT, ...DARK]) expect(contrast(c.fill, g), `${c.id} on ${g}`).toBeGreaterThanOrEqual(1.6);
  });
});

describe('a mark (finding #75: nothing draws it)', () => {
  it('leaves nothing to draw: no dot patterns, no initial, no paint', () => {
    for (const gone of ['MARK_PATTERNS', 'patternDots', 'markInitial', 'markPaint', 'slotFor']) expect(marks, gone).not.toHaveProperty(gone);
    expect(markColour({ colour: 40 })).toBe(MARK_COLOURS[0]);
  });

  it('keeps the registry’s rules on the wire: 12 colours × 12 slots, and a new workspace gets a free pair', () => {
    expect(MARK_SLOTS).toBe(12);
    expect(PERSONAL_MARK).toEqual({ colour: 0, pattern: 0 });
    expect(freeMark([{ id: 'personal', mark: PERSONAL_MARK }], () => 0)).toEqual({ colour: 0, pattern: 1 });
    expect(validMark({ colour: 11, pattern: 11 })).toBe(true);
    expect(validMark({ colour: 12, pattern: 0 })).toBe(false);
    expect(markKey({ colour: 11, pattern: 11 })).toBe(143);
    const all = Array.from({ length: 144 }, (_, k) => ({ id: `w${k}`, mark: { colour: Math.floor(k / 12), pattern: k % 12 } }));
    expect(freeMark(all)).toBeNull();
    expect(freeMark(all.slice(1))).toEqual({ colour: 0, pattern: 0 });
  });
});

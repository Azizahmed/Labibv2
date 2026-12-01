/** The marks as data: twelve colours from Labib's brand, readable on both grounds, and twelve distinct dot patterns. */
import { describe, expect, it } from 'vitest';
import { COLORS } from '@labib/brand';
import { MARK_COLOURS, MARK_PATTERNS, PERSONAL_MARK, freeMark, markColour, markKey, markPaint, patternDots, validMark } from '../src/marks';

/** WCAG relative luminance and contrast */
const lum = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string): number => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
/** the window's grounds: light page and side, dark page and side (packages/theme backgrounds, neutral) */
const LIGHT = ['#ffffff', '#f7f7f7'];
const DARK = ['#121212', '#0e0e0e'];
const mirror = (mask: number): number => { let m = 0; for (let i = 0; i < 9; i++) if (mask & (1 << i)) m |= 1 << (Math.floor(i / 3) * 3 + (2 - (i % 3))); return m; };

describe('the twelve colours', () => {
  it('are twelve, all different, and Labib’s brand colours lead them', () => {
    expect(MARK_COLOURS).toHaveLength(12);
    expect(new Set(MARK_COLOURS.map((c) => c.fill.toLowerCase())).size).toBe(12);
    expect(new Set(MARK_COLOURS.map((c) => c.id)).size).toBe(12);
    expect(MARK_COLOURS.slice(0, 3).map((c) => c.fill)).toEqual([COLORS.amber, COLORS.rust, COLORS.gold]);
    for (const c of MARK_COLOURS) expect(c.fill, c.id).toMatch(/^#[0-9A-Fa-f]{6}$/);
  });

  it('carry dots that stand out from their tile (3:1, the bar for a picture)', () => {
    for (const c of MARK_COLOURS) expect(contrast(c.fill, c.ink), c.id).toBeGreaterThanOrEqual(3);
  });

  it('read as a tile on the light ground and on the dark one', () => {
    for (const c of MARK_COLOURS) for (const g of [...LIGHT, ...DARK]) expect(contrast(c.fill, g), `${c.id} on ${g}`).toBeGreaterThanOrEqual(1.6);
  });
});

describe('the twelve patterns', () => {
  it('are twelve 9-bit masks, all different, none empty, and none another one mirrored', () => {
    expect(MARK_PATTERNS).toHaveLength(12);
    const masks = MARK_PATTERNS.map((p) => p.mask);
    expect(new Set(masks).size).toBe(12);
    for (const m of masks) { expect(m).toBeGreaterThan(0); expect(m).toBeLessThan(1 << 9); }
    for (const m of masks) if (mirror(m) !== m) expect(masks, `the mirror of ${m.toString(2)}`).not.toContain(mirror(m));
    expect(new Set(MARK_PATTERNS.map((p) => p.id)).size).toBe(12);
  });

  it('read row by row from the top left (Personal’s diamond, the diagonal from the top left)', () => {
    expect(patternDots(0)).toEqual([[1, 0], [0, 1], [2, 1], [1, 2]]);
    expect(patternDots(MARK_PATTERNS.findIndex((p) => p.id === 'diagonal'))).toEqual([[0, 0], [1, 1], [2, 2]]);
    expect(patternDots(99)).toEqual([]);
  });
});

describe('a mark', () => {
  it('paints the same for every screen: the fill, the ink and the nine dots', () => {
    expect(markPaint(PERSONAL_MARK)).toEqual({ fill: COLORS.amber, ink: COLORS.navy, dots: [false, true, false, true, false, true, false, true, false] });
    expect(markPaint({ colour: 3, pattern: 1 }).dots.every(Boolean)).toBe(true);
    expect(markColour({ colour: 40 })).toBe(MARK_COLOURS[0]);
  });

  it('keeps the registry’s rules: 144 pairs, and Shuffle finds a free one', () => {
    expect(validMark({ colour: 11, pattern: 11 })).toBe(true);
    expect(validMark({ colour: 12, pattern: 0 })).toBe(false);
    expect(markKey({ colour: 11, pattern: 11 })).toBe(143);
    const all = Array.from({ length: 144 }, (_, k) => ({ id: `w${k}`, mark: { colour: Math.floor(k / 12), pattern: k % 12 } }));
    expect(freeMark(all)).toBeNull();
    expect(freeMark(all.slice(1))).toEqual({ colour: 0, pattern: 0 });
  });
});

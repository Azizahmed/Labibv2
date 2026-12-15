import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GLYPH_SIZES, MARK_SIZES, drawGlyph, drawMark } from './trayGlyph';

// LABIB: the tray shows the owner's new logo (2026-12-15), made from its master picture (make-icons.py)
const logo = readFileSync(new URL('../../../../../labib/packages/brand/src/logoSvg.ts', import.meta.url), 'utf8');
const colour = (name: string) => {
  const hex = new RegExp(`${name}: '#([0-9a-f]{6})'`).exec(logo)![1]!;
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
};
const SAGE = colour('sage');
const CREAM = colour('cream');

const alpha = (buf: Buffer, size: number, x: number, y: number) => buf[(y * size + x) * 4 + 3]!;
const rgb = (buf: Buffer, size: number, x: number, y: number) => {
  const o = (y * size + x) * 4;
  return [buf[o + 2]!, buf[o + 1]!, buf[o]!];
};
const near = (a: number[], b: number[], by: number) => a.every((v, i) => Math.abs(v - b[i]!) <= by);

describe('the tray draws Labib\'s mark (the owner\'s decision, 2026-12-04; the new logo, 2026-12-15)', () => {
  it('has every size the tray asks for', () => {
    // tray.ts: Windows 16/20/24/32, Linux 32/64; macOS 18 and 36
    for (const n of [16, 20, 24, 32, 64]) expect(MARK_SIZES).toContain(n);
    expect(GLYPH_SIZES.sort((a, b) => a - b)).toEqual([18, 36]);
    for (const n of MARK_SIZES) expect(drawMark(n).length).toBe(n * n * 4);
    for (const n of GLYPH_SIZES) expect(drawGlyph(n).length).toBe(n * n * 4);
    expect(() => drawMark(17)).toThrow();
  });

  it('macOS: a template glyph in black ink, the tile solid and the glasses cut out', () => {
    const g = drawGlyph(36);
    // black ink only: a template image takes its colour from the menu bar
    expect(g.filter((_, i) => i % 4 !== 3).every((v) => v === 0)).toBe(true);
    // a margin, then the tile: its lower face is solid ink
    expect(alpha(g, 36, 0, 0)).toBe(0);
    expect(alpha(g, 36, 14, 28)).toBeGreaterThan(200);
    // the glasses' row has holes where the cream was (the rims and pupils), ink between them
    const row = [...Array(36).keys()].map((x) => alpha(g, 36, x, 16));
    expect(row.some((a) => a < 80)).toBe(true);
    expect(row.some((a) => a > 200)).toBe(true);
  });

  it('Windows and Linux: the mark in its own colours, the sage face and the cream glasses', () => {
    const m = drawMark(32);
    // the face below the glasses is the logo's sage, opaque
    expect(alpha(m, 32, 12, 24)).toBe(255);
    expect(near(rgb(m, 32, 12, 24), SAGE, 24)).toBe(true);
    // the glasses' row holds cream
    expect([...Array(32).keys()].some((x) => near(rgb(m, 32, x, 13), CREAM, 40))).toBe(true);
    // the corner outside the tile is clear
    expect(alpha(m, 32, 0, 31)).toBeLessThan(64);
  });
});

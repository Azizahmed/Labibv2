import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MARK, MARK_COLORS, drawGlyph, drawMark } from './trayGlyph';

// the brand's vector of the mark (made by make-logo.mjs): the tray draws the same rectangles
const markSvg = readFileSync(new URL('../../../../../labib/packages/brand/assets/logo/labib-mark.svg', import.meta.url), 'utf8');

const alpha = (buf: Buffer, size: number, x: number, y: number) => buf[(y * size + x) * 4 + 3]!;
const rgb = (buf: Buffer, size: number, x: number, y: number) => {
  const o = (y * size + x) * 4;
  return [buf[o + 2], buf[o + 1], buf[o]];
};

describe('the tray draws Labib\'s mark (the owner\'s decision, 2026-12-04)', () => {
  it('uses the rectangles and colours of the brand\'s vector mark', () => {
    const rects = [...markSvg.matchAll(/<rect ([^>]*)\/>/g)].map(([, a = '']) => {
      const v = (k: string) => Number(new RegExp(`\\b${k}="([^"]+)"`).exec(a)?.[1] ?? 0);
      return { x: v('x'), y: v('y'), w: v('width'), h: v('height'), r: v('rx'), fill: /fill="([^"]+)"/.exec(a)?.[1] };
    });
    const hex = (c: readonly number[]) => `#${c.map((n) => n.toString(16).padStart(2, '0')).join('')}`;
    expect(rects[0]).toMatchObject({ x: 0, y: 0, w: MARK.face.w, h: MARK.face.w, r: MARK.face.r, fill: hex(MARK_COLORS.sage) });
    expect(rects.slice(1)).toEqual(MARK.rects.map((q) => ({ ...q, fill: hex(MARK_COLORS[q.fill]) })));
  });

  it('macOS: a template glyph whose face is ink and whose ring and eyes are cut out, on whole pixels', () => {
    const g = drawGlyph(18);
    expect(g.length).toBe(18 * 18 * 4);
    // the margin, the border, the ring's gap, the face
    expect([0, 1, 2, 4].map((x) => alpha(g, 18, x, 9))).toEqual([0, 255, 0, 255]);
    // the two eye slots in the face's middle row (their rounded ends leave a trace), the face between them
    expect([6, 7, 8, 10, 11].map((x) => alpha(g, 18, x, 8) < 64)).toEqual([true, true, false, true, true]);
    expect(alpha(g, 18, 8, 8)).toBe(255);
    // black ink only: a template image takes its colour from the menu bar
    expect(g.filter((_, i) => i % 4 !== 3).every((v) => v === 0)).toBe(true);
  });

  it('Windows and Linux: the mark in its own colours, sharp at 16 px', () => {
    const m = drawMark(16);
    expect(rgb(m, 16, 8, 0)).toEqual([...MARK_COLORS.sage]); // the border
    expect(rgb(m, 16, 8, 1)).toEqual([...MARK_COLORS.cream]); // the ring
    expect(rgb(m, 16, 8, 8)).toEqual([...MARK_COLORS.sage]); // the face, between the eyes
    expect(rgb(m, 16, 5, 7)[0]!).toBeGreaterThan(0xc0); // an eye, cream
    // edge to edge and opaque but for the rounded corners: nothing a taskbar would show as a blur
    for (let y = 2; y < 14; y++) for (let x = 0; x < 16; x++) expect(alpha(m, 16, x, y)).toBe(255);
    expect(alpha(m, 16, 0, 0)).toBeLessThan(255);
  });
});

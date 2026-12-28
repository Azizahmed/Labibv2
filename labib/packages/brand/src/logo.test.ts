/** The logo: the owner's of 2026-12-28, drawn as shapes by scripts/make-mark.py, reversed on a dark ground. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOGO_COLORS, LOGO_COLORS_DARK, logoDarkSvg, logoSvg, markDarkSvg, markParts, markSvg, wordmarkSvg } from './index';

const dir = join(__dirname, '../assets/logo');
const files: Record<string, string> = {
  'labib-logo.svg': logoSvg, 'labib-logo-dark.svg': logoDarkSvg, 'labib-mark.svg': markSvg, 'labib-mark-dark.svg': markDarkSvg, 'labib-wordmark.svg': wordmarkSvg,
};

describe('the logo', () => {
  it('reads LABIB in every SVG, each equal to its file', () => {
    for (const [f, svg] of Object.entries(files)) {
      expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 [\d.]+ [\d.]+" role="img" aria-label="LABIB"><title>LABIB<\/title>/);
      expect(readFileSync(join(dir, f), 'utf8').trim()).toBe(svg);
    }
    expect(readdirSync(dir).sort()).toEqual([...Object.keys(files), 'email-mark.png', 'labib-logo-source.jpg', 'labib-mark-white.jpg', 'labib-mark.png'].sort());
  });

  it('is charcoal and white, the two swapped on a dark ground, with none of the old green', () => {
    expect(LOGO_COLORS).toEqual({ tile: '#2e3136', eyes: '#ffffff', word: '#2e3136' });
    expect(LOGO_COLORS_DARK).toEqual({ tile: '#ffffff', eyes: '#2e3136', word: '#ffffff' });
    for (const svg of Object.values(files)) for (const m of svg.matchAll(/fill="([^"]+)"/g)) expect(['#2e3136', '#ffffff']).toContain(m[1]);
    expect((markSvg.match(/<rect /g) ?? []).length).toBe(3);
    expect(markSvg).not.toMatch(/<image|<text/);
  });

  it('puts the word, five letters as one path, after the unchanged mark', () => {
    const shapes = markSvg.replace(/^<svg[^>]*><title>LABIB<\/title>/, '').replace(/<\/svg>$/, '');
    expect(logoSvg).toContain(shapes);
    expect((wordmarkSvg.match(/<path /g) ?? []).length).toBe(1);
  });

  it('has the same face as the one whose eyes move (mark.ts)', () => {
    const eyes = (s: string, k: number) => [...s.matchAll(/<rect (?:class="eye" )?x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)].map((m) => m.slice(1, 5).map((v) => Number(v) * k));
    const still = eyes(markSvg, 100 / 256), moving = eyes(markParts('labib').inner.split('class="shut"')[0]!, 1);
    expect(moving).toHaveLength(2);
    still.forEach((e, i) => e.forEach((v, j) => expect(Math.abs(v - moving[i]![j]!)).toBeLessThan(0.1)));
  });
});

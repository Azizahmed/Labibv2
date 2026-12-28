/**
 * The web page's template (templates/labib.html): Labib's colours and fonts, logical CSS only, and nothing to fetch. The
 * page itself is checked with the real Weavon in golden.test.ts.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LABIB_TOKENS } from '@labib/brand';
import { DEFAULT_TEMPLATE } from '../src/cli.mjs';
import { FONTS } from '../src/reference';

const template = readFileSync(DEFAULT_TEMPLATE, 'utf8');
const css = /<style>([\s\S]*?)<\/style>/.exec(template)![1]!;

describe('the web page template', () => {
  it('uses the brand colours of @labib/brand', () => {
    const L = LABIB_TOKENS.light;
    const colours = { paper: L.surfaceRaised, ink: L.ink, muted: L.inkMuted, charcoal: L.moss, sunken: L.surfaceSunken, line: L.line, marked: L.warningSoft };
    for (const [name, value] of Object.entries(colours)) expect(css, name).toContain(`--${name}: ${value};`);
    // and no colour of its own: the last is the page's, under every second row of a table
    expect(new Set(css.match(/#[0-9a-f]{6}\b/gi))).toEqual(new Set([...Object.values(colours), L.surface]));
  });

  it('uses the fonts of the Word files: Noto Sans, Noto Naskh Arabic, Noto Sans Arabic for headings, Noto Sans Mono', () => {
    expect(css).toContain(`--latin: "${FONTS.latin}"`);
    expect(css).toContain(`--arabic: "Labib Naskh", "${FONTS.arabic}"`);
    // Labib Naskh is the installed Naskh, a little larger, never a download
    expect(css).toContain(`src: local("${FONTS.arabic}")`);
    expect(css).toContain(`--arabic-heading: "${FONTS.arabicHeading}"`);
    expect(css).toContain(`--mono: "${FONTS.mono}"`);
  });

  it('lays out with logical properties only, so one sheet serves both directions', () => {
    expect(css).not.toMatch(/(?:margin|padding|border)-(?:left|right)\b/);
    expect(css).not.toMatch(/text-align:\s*(?:left|right)\b/);
    expect(css).not.toMatch(/(?:^|[\s;{])(?:left|right|float):/m);
    expect(css).toMatch(/text-align: start/);
    expect(css).toMatch(/margin-inline-start/);
    expect(css).toMatch(/padding-inline-start/);
  });

  it('fetches nothing, fits a phone and prints', () => {
    expect(template).not.toMatch(/https?:\/\/|<link\b|<script\b|@import|url\(/);
    expect(template).toContain('<meta name="viewport" content="width=device-width, initial-scale=1" />');
    expect(css).toMatch(/@media \(max-width: 40rem\)/);
    expect(css).toMatch(/@media print/);
  });

  it('gives the page its language and direction, and drops the math script Weavon would add', () => {
    expect(template).toMatch(/^<!DOCTYPE html>\n<html\$if\(lang\)\$ lang="\$lang\$"\$endif\$\$if\(dir\)\$ dir="\$dir\$"\$endif\$>/);
    expect(template).not.toContain('$math$');
  });
});

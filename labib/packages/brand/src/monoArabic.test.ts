/**
 * Arabic in a code-styled place (wave 2 #14): Settings › Instructions' editor and its placeholder «تعليمات لكل وكيل»,
 * code in the chat, a font-mono field. A monospace face draws each Arabic letter in a cell of its own, apart and
 * unjoined, so Thmanyah Sans Arabic leads the code face for Arabic and Latin keeps JetBrains Mono.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_LABIB_FONT, LABIB_FONT_IDS, isLabibFontId } from './index';

const pkg = join(__dirname, '..');
const css = readFileSync(join(__dirname, 'theme.css'), 'utf8');
const fontsCss = readFileSync(join(__dirname, 'fonts.css'), 'utf8');
const stack = (name: string) => css.match(new RegExp(`:root \\{[^}]*${name}: ([^;]+);`))?.[1] ?? '';
const fontFace = css.match(/@font-face \{ font-family: 'Thmanyah Sans Arabic';[^}]*\}/)?.[0] ?? '';

describe('Arabic in code-styled text', () => {
  it('puts Thmanyah Sans Arabic first in the code face, before JetBrains Mono', () => {
    const mono = stack('--font-mono').split(',').map((f) => f.trim().replace(/"/g, ''));
    expect(mono[0]).toBe('Thmanyah Sans Arabic');
    expect(mono[1]).toBe('JetBrains Mono Variable');
    expect(mono.at(-1)).toBe('monospace');
  });

  it('keeps Latin in JetBrains Mono: Thmanyah Sans Arabic only covers Arabic', () => {
    const range = fontFace.match(/unicode-range: ([^;]+);/)?.[1] ?? '';
    expect(range).toContain('U+0600-06FF');
    // nothing below U+0600: Latin letters, digits and spaces fall through to the next face
    for (const part of range.split(',').map((r) => r.trim())) {
      const start = parseInt(part.replace('U+', '').split('-')[0]!, 16);
      expect(start, part).toBeGreaterThanOrEqual(0x600);
    }
  });

  it("gives the Notes editor's name for the code face the same stack", () => {
    expect(stack('--ab-font-mono')).toBe('var(--font-mono)');
  });

  it('sets Thmanyah Sans as the default system font and bundles every referenced font file', () => {
    expect(DEFAULT_LABIB_FONT).toBe('thmanyah');
    expect(isLabibFontId('thmanyah')).toBe(true);
    expect(isLabibFontId('unknown')).toBe(false);
    expect(stack('--font-sans')).toMatch(/^"Thmanyah Sans"/);
    expect(stack('--font-chat')).toMatch(/^"Thmanyah Sans"/);
    expect(stack('--font-display')).toMatch(/^"Thmanyah Sans"/);
    for (const src of [css, fontsCss]) {
      for (const m of src.matchAll(/url\('\.\.\/([^']+)'\)/g)) {
        expect(existsSync(join(pkg, m[1]!)), m[1]).toBe(true);
      }
    }
    for (const id of LABIB_FONT_IDS) {
      expect(fontsCss).toContain(`html[data-labib-font="${id}"]`);
    }
  });
});

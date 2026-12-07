/**
 * Arabic in a code-styled place (wave 2 #14): Settings › Instructions' editor and its placeholder «تعليمات لكل وكيل»,
 * code in the chat, a font-mono field. A monospace face draws each Arabic letter in a cell of its own, apart and
 * unjoined, so Noto Naskh Arabic leads the code face for Arabic and Latin keeps JetBrains Mono.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(__dirname, 'theme.css'), 'utf8');
const stack = (name: string) => css.match(new RegExp(`:root \\{[^}]*${name}: ([^;]+);`))?.[1] ?? '';
const fontFace = css.match(/@font-face \{ font-family: 'Noto Naskh Arabic';[^}]*\}/)?.[0] ?? '';

describe('Arabic in code-styled text', () => {
  it('puts Noto Naskh Arabic first in the code face, before JetBrains Mono', () => {
    const mono = stack('--font-mono').split(',').map((f) => f.trim().replace(/"/g, ''));
    expect(mono[0]).toBe('Noto Naskh Arabic');
    expect(mono[1]).toBe('JetBrains Mono Variable');
    expect(mono.at(-1)).toBe('monospace');
  });

  it('keeps Latin in JetBrains Mono: Naskh only covers Arabic', () => {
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
});

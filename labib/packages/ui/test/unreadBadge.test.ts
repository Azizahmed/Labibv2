/**
 * The unread count on an agent's avatar (`.lb-bot-unread`, BotAvatar) wears the logo's sage, #6e9072 (the owner,
 * 2026-12-15), not purple, in every theme; its number is dark ink, readable at 10 to 11 px (AA: 4.5:1).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(__dirname, '..', 'src', 'ui.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const decl = (selector: string, prop: string): string | undefined => {
  for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    if (!m[1]!.split(',').map((s) => s.trim()).includes(selector)) continue;
    const d = new RegExp(`(?:^|;)\\s*${prop.replace(/[-]/g, '\\-')}\\s*:\\s*([^;]+)`).exec(m[2]!);
    if (d) return d[1]!.trim();
  }
  return undefined;
};
const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
};
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };

describe('the unread count on an agent’s avatar', () => {
  it('is the logo’s sage, #6e9072, through a theme token, with no purple left', () => {
    expect(decl(':root', '--lb-unread-badge')).toBe('#6e9072');
    expect(decl('.lb-bot-unread', 'background')).toBe('var(--lb-unread-badge)');
    expect(css).not.toMatch(/#6d3fa0/i);
  });

  it('has a number readable on it (dark ink, at least 4.5:1)', () => {
    const ink = decl(':root', '--lb-unread-badge-ink')!;
    expect(decl('.lb-bot-unread', 'color')).toBe('var(--lb-unread-badge-ink)');
    expect(contrast('#6e9072', ink)).toBeGreaterThanOrEqual(4.5);
  });
});

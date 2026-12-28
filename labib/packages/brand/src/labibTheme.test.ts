/** Labib's own colours (the phone, the web pages, shared pages, documents): every word reads on every ground it is drawn on. */
import { describe, expect, it } from 'vitest';
import { LABIB_ACCENT, LABIB_TOKENS } from './index';

const lum = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string): number => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x! + 0.05) / (y! + 0.05); };

describe('Labib’s own colours', () => {
  it('read in light and dark: 4.5 to 1 for every word', () => {
    for (const mode of ['light', 'dark'] as const) {
      const k = LABIB_TOKENS[mode];
      for (const ground of [k.surface, k.surfaceRaised, k.surfaceSunken]) {
        for (const word of [k.ink, k.inkMuted, k.sageDeep, k.success, k.warning, k.danger]) expect(contrast(word, ground), `${mode} ${word} on ${ground}`).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast(k.onMoss, k.moss), mode).toBeGreaterThanOrEqual(4.5);
      expect(contrast(LABIB_ACCENT[mode], k.surface), mode).toBeGreaterThanOrEqual(4.5);
    }
  });
});

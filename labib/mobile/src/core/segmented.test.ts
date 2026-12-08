import { describe, expect, it } from 'vitest';
import { SEGMENT_SIZE, segmentColors } from './segmented';
import { paletteOf } from './theme';

describe('the phone\'s bar of choices (the desktop\'s Segmented)', () => {
  it('in dark: a shaded bar and a filled block darker than it, the chosen words in the text colour', () => {
    for (const look of ['default', 'labib'] as const) {
      const c = paletteOf('dark', look);
      const s = segmentColors('dark', c);
      expect(s.bar).toBe(c.surface2);
      expect(s.block).toBe('rgba(0,0,0,0.42)');
      expect(s.lift).toBe(false);
      expect(s.on).toBe(c.fg);
      expect(s.off).toBe(c.muted);
    }
  });

  it('in light: the block is the raised tone (the Labib theme\'s cream), lifted a hair', () => {
    for (const look of ['default', 'labib'] as const) {
      const c = paletteOf('light', look);
      const s = segmentColors('light', c);
      expect(s.bar).toBe(c.surface2);
      expect(s.block).toBe(c.raised);
      expect(s.lift).toBe(true);
    }
    expect(segmentColors('light', paletteOf('light', 'labib')).block).not.toBe(segmentColors('light', paletteOf('light', 'default')).block);
  });

  it('its block sits inside the bar: a smaller radius than the bar\'s, inset by the bar\'s padding', () => {
    for (const z of Object.values(SEGMENT_SIZE)) {
      expect(z.block).toBeLessThan(z.bar);
      expect(z.inset).toBeGreaterThan(0);
    }
  });
});

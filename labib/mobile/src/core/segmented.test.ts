import { describe, expect, it } from 'vitest';
import { SEGMENT_SIZE, segmentColors } from './segmented';
import { paletteOf } from './theme';

describe('the phone\'s bar of choices (the desktop\'s Segmented)', () => {
  it('in dark: a shaded bar and a filled block darker than it, the chosen words in the text colour', () => {
    const c = paletteOf('dark');
    expect(segmentColors('dark', c)).toEqual({ bar: c.surface2, block: 'rgba(0,0,0,0.42)', lift: false, on: c.fg, off: c.muted });
  });

  it('in light: the block is the raised white, lifted a hair', () => {
    const c = paletteOf('light');
    expect(segmentColors('light', c)).toEqual({ bar: c.surface2, block: c.raised, lift: true, on: c.fg, off: c.muted });
  });

  it('its block sits inside the bar: a smaller radius than the bar\'s, inset by the bar\'s padding', () => {
    for (const z of Object.values(SEGMENT_SIZE)) {
      expect(z.block).toBeLessThan(z.bar);
      expect(z.inset).toBeGreaterThan(0);
    }
  });
});

import { describe, expect, it } from 'vitest';
import { LOGO_COLORS, LOGO_COLORS_DARK } from '@labib/brand';
import { LOGO_RATIO, brandLogoSvg } from './brandLogo';

describe('the phone\'s logo', () => {
  it('is the mark with LABIB beside it, reversed on a dark page', () => {
    const fills = (svg: string) => [...svg.matchAll(/fill="(#[0-9a-f]+)"/g)].map((m) => m[1]);
    for (const [scheme, logo] of [['light', LOGO_COLORS], ['dark', LOGO_COLORS_DARK]] as const) {
      const svg = brandLogoSvg(scheme);
      expect(fills(svg)).toEqual([logo.tile, logo.eyes, logo.eyes, logo.word]);
      expect(svg).toContain('viewBox="0 0 945.11 256"');
      expect(svg).not.toContain('<title>');
    }
    expect(LOGO_RATIO).toBeCloseTo(945.11 / 256, 3);
  });
});

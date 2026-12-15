import { describe, expect, it } from 'vitest';
import { LOGO_COLORS, markSvg } from '@labib/brand';
import { LOGO_RATIO, brandLogoSvg } from './brandLogo';

describe('the phone\'s logo (welcome and pairing), the new brand kit\'s', () => {
  it('is the mark with LABIB beside it, its letters moss on light and cream on dark, the mark the same in both', () => {
    const light = brandLogoSvg('light');
    const dark = brandLogoSvg('dark');
    expect(light).toContain(`fill="${LOGO_COLORS.moss}"`);
    expect(dark).not.toContain(`fill="${LOGO_COLORS.moss}"`);
    expect(dark).toContain(`fill="${LOGO_COLORS.cream}"`);
    // the mark's own picture (the owner's new logo, 2026-12-15) is in both, unchanged
    const picture = /<image [^>]*\/>/.exec(markSvg)![0];
    for (const svg of [light, dark]) {
      expect(svg).toContain(picture);
      expect(svg).toContain('viewBox="0 0 945.11 256"');
      expect(svg).not.toContain('<title>');
    }
    expect(markSvg).toContain('viewBox="0 0 256 256"');
    expect(LOGO_RATIO).toBeCloseTo(945.11 / 256, 3);
  });
});

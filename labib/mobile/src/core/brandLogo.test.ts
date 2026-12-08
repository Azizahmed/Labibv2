import { describe, expect, it } from 'vitest';
import { LOGO_COLORS, markSvg } from '@labib/brand';
import { LOGO_RATIO, brandLogoSvg } from './brandLogo';

describe('the phone\'s logo (welcome and pairing), the new brand kit\'s', () => {
  it('is the mark with LABIB beside it, its letters moss on light and cream on dark, the mark the same in both', () => {
    const light = brandLogoSvg('light');
    const dark = brandLogoSvg('dark');
    expect(light).toContain(`fill="${LOGO_COLORS.moss}"`);
    expect(dark).not.toContain(`fill="${LOGO_COLORS.moss}"`);
    expect(dark.split(`fill="${LOGO_COLORS.cream}"`).length).toBeGreaterThan(light.split(`fill="${LOGO_COLORS.cream}"`).length);
    // the mark's own shapes (its sage body and cream face) are in both
    for (const svg of [light, dark]) {
      expect(svg).toContain(`fill="${LOGO_COLORS.sage}"`);
      expect(svg).toContain('viewBox="0 0 624.23 168"');
      expect(svg).not.toContain('<title>');
    }
    expect(markSvg).toContain('viewBox="0 0 172 168"');
    expect(LOGO_RATIO).toBeCloseTo(3.716, 2);
  });
});

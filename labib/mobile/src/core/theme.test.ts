import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { LABIB_ACCENT, LABIB_TOKENS } from '@labib/brand';
import { appearanceOverride, chartColor, DARK, familyFor, hasArabic, isThemeSetting, latinRuns, LABIB_DARK, LABIB_LIGHT, LIGHT, lineFor, paletteOf, resolveScheme, startsArabic, textAlignStyle } from './theme';

describe('light or dark', () => {
  test('a chosen scheme is itself, whatever the phone says', () => {
    expect(resolveScheme('dark', 'light')).toBe('dark');
    expect(resolveScheme('light', 'dark')).toBe('light');
  });
  test('like the phone follows it, light when the phone says nothing yet', () => {
    expect(resolveScheme('auto', 'dark')).toBe('dark');
    expect(resolveScheme('auto', 'light')).toBe('light');
    expect(resolveScheme('auto', null)).toBe('light');
    expect(resolveScheme('auto', 'unspecified')).toBe('light');
    expect(resolveScheme(undefined, 'dark')).toBe('dark');
    expect(resolveScheme('sepia', 'dark')).toBe('dark');
  });
  test('the system’s own parts are told the choice, or to follow the phone again', () => {
    expect(appearanceOverride('auto')).toBe('unspecified');
    expect(appearanceOverride('dark')).toBe('dark');
  });
  test('only the three settings are taken', () => {
    expect(['auto', 'light', 'dark'].every(isThemeSetting)).toBe(true);
    expect(isThemeSetting('system')).toBe(false);
  });
});

describe('the desktop’s tokens', () => {
  const css = (p: string) => readFileSync(join(__dirname, p), 'utf8');
  const tokens = css('../../../../packages/theme/src/tokens.css');
  const block = (src: string, selector: string) => src.slice(src.indexOf(`${selector} {`), src.indexOf('}', src.indexOf(`${selector} {`)));
  const value = (src: string, name: string) => new RegExp(`--ab-${name}:\\s*([^;]+);`).exec(src)?.[1]?.trim().replace(/\s/g, '');

  test('light: the page, ink and bubbles are AppuBot’s, the accent Labib’s green', () => {
    const root = block(tokens, ':root');
    expect(value(root, 'fg')).toBe(LIGHT.fg);
    expect(value(root, 'danger')).toBe(LIGHT.danger);
    expect(value(root, 'agent-bubble')).toBe(LIGHT.agentBubble.replace(/0\./g, '.'));
    expect(LIGHT.accent).toBe('#6b8f73');
    expect(LIGHT.accentStrong).toBe('#53735b');
  });
  test('dark: the same from `.dark`', () => {
    const dark = block(tokens, '.dark');
    expect(value(dark, 'fg')).toBe(DARK.fg);
    expect(value(dark, 'danger')).toBe(DARK.danger);
    expect(value(dark, 'success')).toBe(DARK.success);
    expect(DARK.accent).toBe('#6b8f73');
  });
  test('each scheme has its palette, and charts take six colours round', () => {
    expect(paletteOf('dark')).toBe(LABIB_DARK);
    expect(paletteOf('dark', 'default')).toBe(DARK);
    expect(paletteOf('light', 'default').bg).toBe('#fdfdfd');
    expect(chartColor(LIGHT, 0)).toBe(LIGHT.chart[0]);
    expect(chartColor(LIGHT, 7)).toBe(LIGHT.chart[1]);
  });
});

describe('the Labib theme (finding #71)', () => {
  const css = readFileSync(join(__dirname, '../../../packages/brand/src/labib-theme.css'), 'utf8');
  const block = (selector: string) => css.slice(css.indexOf(`${selector} {`), css.indexOf('}', css.indexOf(`${selector} {`)));
  const value = (src: string, name: string) => new RegExp(`--ab-${name}:\\s*([^;]+);`).exec(src)?.[1]?.trim();

  test('the default look uses the Labib theme unless default is explicitly picked, in both schemes', () => {
    expect(paletteOf('light')).toBe(LABIB_LIGHT);
    expect(paletteOf('light', 'default')).toBe(LIGHT);
    expect(paletteOf('dark', 'default')).toBe(DARK);
  });
  test('the Labib theme is the brand kit’s cream and greens, light and dark', () => {
    expect(paletteOf('light', 'labib')).toBe(LABIB_LIGHT);
    expect(paletteOf('dark', 'labib')).toBe(LABIB_DARK);
    expect(LABIB_LIGHT.bg).toBe(LABIB_TOKENS.light.surface);
    expect(LABIB_DARK.bg).toBe(LABIB_TOKENS.dark.surface);
    expect(LABIB_LIGHT.primary).toBe('#627060');
    expect(LABIB_DARK.statusBar).toBe('light');
  });
  test('the phone draws the same colours as the desktop’s Labib theme', () => {
    for (const [p, sel] of [[LABIB_LIGHT, 'html[data-labib-theme="labib"]'], [LABIB_DARK, 'html[data-labib-theme="labib"].dark']] as const) {
      const b = block(sel);
      expect(value(b, 'fg')).toBe(p.fg);
      expect(value(b, 'muted')).toBe(p.muted);
      expect(value(b, 'accent')).toBe(p.accent);
      expect(value(b, 'primary')).toBe(p.primary);
      expect(value(b, 'primary-fg')).toBe(p.primaryFg);
      expect(value(b, 'link')).toBe(p.link);
      expect(value(b, 'danger')).toBe(p.danger);
      expect(value(b, 'border')).toBe(p.border);
    }
    expect(LABIB_DARK.accent).toBe(LABIB_ACCENT.dark);
  });
});

describe('type', () => {
  test('Arabic words take Naskh, the rest Geist; the app’s own words follow its language', () => {
    expect(familyFor('en', 'شريحة اتصال')).toBe('naskh');
    expect(familyFor('ar', 'Renew passport')).toBe('geist');
    expect(familyFor('ar')).toBe('naskh');
    expect(familyFor('en')).toBe('geist');
    expect(familyFor('en', 'Call محمد')).toBe('naskh');
  });
  test('an Arabic text’s Latin words come apart, to be set in the Latin face', () => {
    expect(latinRuns('اسأل Labib عن Gmail أو Google Drive.')).toEqual([
      { text: 'اسأل ', latin: false }, { text: 'Labib', latin: true }, { text: ' عن ', latin: false },
      { text: 'Gmail', latin: true }, { text: ' أو ', latin: false }, { text: 'Google Drive.', latin: true },
    ]);
    expect(latinRuns('لم تُرسَل')).toEqual([{ text: 'لم تُرسَل', latin: false }]);
    expect(latinRuns('١٢ رسالة')).toEqual([{ text: '١٢ رسالة', latin: false }]);
  });
  test('a text’s direction by its first letter', () => {
    expect(startsArabic('  ١٢ مرحبا')).toBe(true);
    expect(startsArabic('12 hello مرحبا')).toBe(false);
    expect(hasArabic('hello')).toBe(false);
  });
  test('Arabic gets a taller line', () => {
    expect(lineFor('body', 'naskh')).toBeGreaterThan(lineFor('body', 'geist'));
    // Naskh's own height (1.07em above, 0.63em below): a 16px body line holds 27px
    expect(lineFor('body', 'naskh')).toBeGreaterThanOrEqual(27);
  });
  test('nested inline AppText omits textAlign and writingDirection so parent RTL alignment holds', () => {
    expect(textAlignStyle({ auto: true, inline: true })).toEqual({});
    expect(textAlignStyle({ auto: true, inline: true, own: { textAlign: 'right', writingDirection: 'rtl' } })).toEqual({});
    expect(textAlignStyle({ auto: true, own: { textAlign: 'right', writingDirection: 'rtl' } })).toEqual({ textAlign: 'right', writingDirection: 'rtl' });
    expect(textAlignStyle({ auto: true })).toEqual({ textAlign: 'auto', writingDirection: 'auto' });
    expect(textAlignStyle({ auto: false })).toEqual({});
  });
});

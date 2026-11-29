import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { appearanceOverride, chartColor, DARK, familyFor, hasArabic, isThemeSetting, LIGHT, lineFor, paletteOf, resolveScheme, startsArabic } from './theme';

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
  const brand = css('../../../packages/brand/src/theme.css');
  const block = (src: string, selector: string) => src.slice(src.indexOf(`${selector} {`), src.indexOf('}', src.indexOf(`${selector} {`)));
  const value = (src: string, name: string) => new RegExp(`--ab-${name}:\\s*([^;]+);`).exec(src)?.[1]?.trim().replace(/\s/g, '');

  test('light: the page, ink and bubbles are AppuBot’s, the accent Labib’s amber', () => {
    const root = block(tokens, ':root');
    expect(value(root, 'fg')).toBe(LIGHT.fg);
    expect(value(root, 'danger')).toBe(LIGHT.danger);
    expect(value(root, 'agent-bubble')).toBe(LIGHT.agentBubble.replace(/0\./g, '.'));
    expect(value(block(brand, ':root'), 'accent')).toBe(LIGHT.accent);
    expect(value(block(brand, ':root'), 'accent-strong')).toBe(LIGHT.accentStrong);
  });
  test('dark: the same from `.dark`', () => {
    const dark = block(tokens, '.dark');
    expect(value(dark, 'fg')).toBe(DARK.fg);
    expect(value(dark, 'danger')).toBe(DARK.danger);
    expect(value(dark, 'success')).toBe(DARK.success);
    expect(value(block(brand, '.dark'), 'accent')).toBe(DARK.accent);
  });
  test('each scheme has its palette, and charts take six colours round', () => {
    expect(paletteOf('dark')).toBe(DARK);
    expect(paletteOf('light').bg).toBe('#fdfdfd');
    expect(chartColor(LIGHT, 0)).toBe(LIGHT.chart[0]);
    expect(chartColor(LIGHT, 7)).toBe(LIGHT.chart[1]);
  });
});

describe('type', () => {
  test('Arabic words take Plex, the rest Geist; the app’s own words follow its language', () => {
    expect(familyFor('en', 'شريحة اتصال')).toBe('plex');
    expect(familyFor('ar', 'Renew passport')).toBe('geist');
    expect(familyFor('ar')).toBe('plex');
    expect(familyFor('en')).toBe('geist');
    expect(familyFor('en', 'Call محمد')).toBe('plex');
  });
  test('a text’s direction by its first letter', () => {
    expect(startsArabic('  ١٢ مرحبا')).toBe(true);
    expect(startsArabic('12 hello مرحبا')).toBe(false);
    expect(hasArabic('hello')).toBe(false);
  });
  test('Arabic gets a taller line', () => {
    expect(lineFor('body', 'plex')).toBeGreaterThan(lineFor('body', 'geist'));
  });
});

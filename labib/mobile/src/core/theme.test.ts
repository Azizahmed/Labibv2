import { createRequire } from 'node:module';
import { describe, expect, test } from 'vitest';
import { LOGO_COLORS } from '@labib/brand';
import { contrast, PALETTES } from '../../../../packages/theme/src/palettes';
import { appearanceOverride, chartColor, familyFor, hasArabic, isThemeSetting, latinRuns, lineFor, MONO, paletteOf, resolveScheme, startsArabic, textAlignStyle, type Palette } from './theme';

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

describe('the one look, the desktop’s Mono', () => {
  const schemes = ['light', 'dark'] as const;

  test('its five colours are the desktop’s, light and dark', () => {
    const mono = PALETTES.find((p) => p.id === 'mono')!;
    for (const s of schemes) expect(mono[s]).toMatchObject(MONO[s]);
    for (const s of schemes) {
      const c = paletteOf(s);
      expect([c.side, c.bg, c.raised, c.fg, c.accent]).toEqual([MONO[s].side, MONO[s].page, MONO[s].raised, MONO[s].ink, MONO[s].accent]);
      expect(c.statusBar).toBe(s === 'light' ? 'dark' : 'light');
    }
  });

  /** a colour as it shows on an opaque ground: an `rgba()` mixed into it */
  const over = (ground: string, colour: string): string => {
    const m = /^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/.exec(colour);
    if (!m) return colour;
    const under = [1, 3, 5].map((i) => parseInt(ground.slice(i, i + 2), 16));
    return `#${under.map((u, i) => Math.round(u + (Number(m[i + 1]) - u) * Number(m[4])).toString(16).padStart(2, '0')).join('')}`;
  };

  test('every pair of words and ground reads, light and dark', () => {
    const poor: string[] = [];
    for (const s of schemes) {
      const c = paletteOf(s);
      const need = (words: keyof Palette, on: readonly (keyof Palette)[], ratio: number) => {
        for (const ground of on) {
          // a fill lies on the page or on a card
          for (const base of [c.bg, c.raised]) {
            const g = over(base, c[ground] as string);
            const r = contrast(over(g, c[words] as string), g);
            if (r < ratio) poor.push(`${s}: ${words} on ${ground} ${r.toFixed(2)}`);
          }
        }
      };
      need('fg', ['bg', 'side', 'raised', 'surface2', 'surface3', 'agentBubble', 'codeBg', 'accentSoft', 'warningSoft'], 7);
      need('fg2', ['bg', 'side', 'raised', 'surface2', 'agentBubble', 'accentSoft', 'warningSoft'], 4.5);
      need('muted', ['bg', 'side', 'raised', 'surface2', 'agentBubble'], 4.5);
      need('faint', ['bg', 'side', 'raised', 'surface2'], 3);
      need('primaryFg', ['primary'], 4.5);
      need('onAccent', ['accent'], 4.5);
      need('onSent', ['sent'], 4.5);
      need('accentStrong', ['bg', 'side', 'raised', 'accentSoft', 'surface2'], 4.5);
      need('link', ['bg', 'raised', 'surface2'], 4.5);
      for (const [words, soft] of [['success', 'successSoft'], ['warning', 'warningSoft'], ['danger', 'dangerSoft']] as const) need(words, ['bg', 'raised', soft], 4.5);
      // the dots and a chosen thing's edge
      for (const dot of ['unread', 'danger', 'success', 'accent'] as const) need(dot, ['bg', 'raised'], 3);
    }
    expect(poor).toEqual([]);
  });

  test('charts take six colours round', () => {
    const c = paletteOf('light');
    expect(new Set(c.chart).size).toBe(6);
    expect(chartColor(c, 0)).toBe(c.chart[0]);
    expect(chartColor(c, 7)).toBe(c.chart[1]);
  });

  test('the splash and the window behind the app are the page, the mark reversed on the dark one', () => {
    const config = createRequire(import.meta.url)('../../app.config.js') as { backgroundColor: string; android: { adaptiveIcon: { backgroundColor: string } }; plugins: (string | [string, Record<string, unknown>])[] };
    expect(config.backgroundColor).toBe(MONO.light.page);
    expect(config.android.adaptiveIcon.backgroundColor).toBe(LOGO_COLORS.tile);
    const splash = config.plugins.find((p) => Array.isArray(p) && p[0] === 'expo-splash-screen')![1];
    expect(splash).toMatchObject({ image: './assets/brand/splash-mark.png', backgroundColor: MONO.light.page, dark: { image: './assets/brand/splash-mark-dark.png', backgroundColor: MONO.dark.page } });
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

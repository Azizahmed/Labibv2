/**
 * Labib's look on a phone, the desktop's own (core/theme.ts): light or dark by the phone or the person's choice, the
 * desktop's colour tokens with the brand's amber, Geist for Latin and IBM Plex Sans Arabic for Arabic. A screen reads
 * it with `useTheme()`; its styles are made once per scheme and language with `makeStyles`.
 */
import { useColorScheme, StyleSheet, Platform } from 'react-native';
import { FONT_NAMES, RADIUS, SPACE, TAP, TYPE, familyFor, paletteOf, resolveScheme, type FontFamily, type Palette, type Scheme, type Weight } from '../core/theme';
import { useApp } from './hooks';

export interface Theme {
  scheme: Scheme;
  c: Palette;
  lang: 'ar' | 'en';
  rtl: boolean;
  /** the app's own words' fonts (by its language) */
  font: Record<Weight, string> & { mono: string };
  family: FontFamily;
}

const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' }) as string;

/** The scheme the app draws now: the person's choice, else the phone's. */
export function useScheme(): Scheme {
  const system = useColorScheme();
  const setting = useApp((m) => m.settings.theme);
  return resolveScheme(setting, system);
}

const themes = new Map<string, Theme>();

export function themeFor(scheme: Scheme, lang: 'ar' | 'en'): Theme {
  const key = `${scheme}-${lang}`;
  let t = themes.get(key);
  if (!t) {
    const family = familyFor(lang);
    t = { scheme, c: paletteOf(scheme), lang, rtl: lang === 'ar', font: { ...FONT_NAMES[family], mono: MONO }, family };
    themes.set(key, t);
  }
  return t;
}

export function useTheme(): Theme {
  const scheme = useScheme();
  const lang = useApp((m) => m.lang);
  return themeFor(scheme, lang);
}

/**
 * Styles that depend on the theme, made once per scheme and language: `const useStyles = makeStyles((t) => ({ … }))`
 * at the top of a file, `const s = useStyles()` in the component.
 */
type Styles = Parameters<typeof StyleSheet.create>[0];
export function makeStyles<T extends Styles>(make: (t: Theme) => T & Styles): () => Readonly<T> {
  const cache = new Map<Theme, Readonly<T>>();
  return function useStyles(): Readonly<T> {
    const t = useTheme();
    const held = cache.get(t);
    if (held) return held;
    const made = StyleSheet.create(make(t));
    cache.set(t, made);
    return made;
  };
}

export const space = SPACE;
export const radius = RADIUS;
export const type = TYPE;
export const tap = TAP;
export { FONT_NAMES, familyFor };
export type { Palette, Scheme };

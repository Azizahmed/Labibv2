/**
 * The phone's look, the desktop's own: the same colour tokens (packages/theme/src/tokens.css `--ab-*`, light by
 * default and `.dark`) with Labib's brand over them (labib/packages/brand/src/theme.css: the owl's amber as the accent),
 * the same type roles and radii, and the cards' chart colours (labib/packages/ui/src/genui/genui.css `--lb-c*`).
 * Light or dark follows the phone unless the person picks one in Settings. Pure: the screens read it through ui/theme.ts.
 */

import { DEFAULT_LABIB_THEME, LABIB_ACCENT, LABIB_ATTENTION, LABIB_THEMES, LABIB_TOKENS, isLabibThemeId, type LabibThemeId } from '@labib/brand';

export type Scheme = 'light' | 'dark';
/** What the person chose: follow the phone, or one of the two. */
export type ThemeSetting = 'auto' | Scheme;
export const THEME_SETTINGS: readonly ThemeSetting[] = ['auto', 'light', 'dark'];

export const isThemeSetting = (s: unknown): s is ThemeSetting => s === 'auto' || s === 'light' || s === 'dark';

/**
 * The scheme to draw: a chosen one is itself; `auto` is the phone's (React Native's `useColorScheme()`, which may be
 * null or 'unspecified' before the OS says), light when the phone doesn't say.
 */
export function resolveScheme(setting: string | null | undefined, system: string | null | undefined): Scheme {
  if (setting === 'light' || setting === 'dark') return setting;
  return system === 'dark' ? 'dark' : 'light';
}

/**
 * What React Native's `Appearance.setColorScheme` should be told, so the system's own parts (alerts, the keyboard,
 * the date picker) match the app: the choice, or 'unspecified' to follow the phone again.
 */
export const appearanceOverride = (setting: ThemeSetting): 'light' | 'dark' | 'unspecified' => (setting === 'auto' ? 'unspecified' : setting);

export interface Palette {
  /** the page: chats, lists, settings (`--ab-tone-page`) */
  bg: string;
  /** a step below the page: the tab bar, grouped settings' ground (`--ab-tone-side`) */
  side: string;
  /** what is raised on the page: cards, the composer, sheets (`--ab-surface`) */
  raised: string;
  /** a fill on the page or a card: chips, fields, quiet buttons (`--ab-surface-2`) */
  surface2: string;
  /** the fill above that: a pressed chip, a skeleton's light (`--ab-surface-3`) */
  surface3: string;
  fg: string;
  fg2: string;
  muted: string;
  /** quieter than muted: placeholders, a disabled control's words */
  faint: string;
  border: string;
  borderSubtle: string;
  /** a raised thing's edge (cards, the composer) */
  hairline: string;
  /** the strong button (black on light, white on dark) */
  primary: string;
  primaryFg: string;
  accent: string;
  accentStrong: string;
  accentSoft: string;
  /** words on the accent */
  onAccent: string;
  link: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  /** a dot that needs you: a bot waiting, reconnecting */
  attention: string;
  danger: string;
  dangerSoft: string;
  codeBg: string;
  /** the bot's reply bubble (the answers chat view) */
  agentBubble: string;
  /** a reply that isn't read yet */
  unread: string;
  /** the cards' series colours */
  chart: readonly string[];
  /** the shadow under a raised thing */
  shadow: string;
  /** the status bar's text over the page */
  statusBar: 'dark' | 'light';
}

// packages/theme/src/tokens.css `:root` with labib/packages/brand/src/theme.css `:root`
export const LIGHT: Palette = {
  bg: '#fdfdfd',
  side: '#f7f7f7',
  raised: '#ffffff',
  surface2: 'rgba(28,28,28,0.05)',
  surface3: 'rgba(28,28,28,0.09)',
  fg: '#1c1c1c',
  fg2: 'rgba(28,28,28,0.76)',
  muted: 'rgba(28,28,28,0.6)',
  faint: 'rgba(28,28,28,0.38)',
  border: 'rgba(28,28,28,0.1)',
  borderSubtle: 'rgba(28,28,28,0.06)',
  hairline: 'rgba(28,28,28,0.12)',
  primary: '#1c1c1c',
  primaryFg: '#ffffff',
  accent: '#6b8f73',
  accentStrong: '#53735b',
  accentSoft: 'rgba(107,143,115,0.14)',
  onAccent: '#ffffff',
  link: '#53735b',
  success: '#3f7f1f',
  successSoft: 'rgba(110,163,53,0.14)',
  warning: '#8a5f1a',
  warningSoft: 'rgba(254,177,43,0.18)',
  attention: '#e8a21f',
  danger: '#b81514',
  dangerSoft: 'rgba(184,21,20,0.09)',
  codeBg: 'rgba(28,28,28,0.04)',
  agentBubble: 'rgba(28,28,28,0.06)',
  unread: '#2e8eff',
  chart: ['#ee7944', '#2e8eff', '#3f9f1f', '#d99a1a', '#8a5cf6', '#e0457b'],
  shadow: '#000000',
  statusBar: 'dark',
};

// tokens.css `.dark` with brand theme.css `.dark`
export const DARK: Palette = {
  bg: '#121212',
  side: '#0e0e0e',
  raised: '#1f1f1f',
  surface2: 'rgba(252,252,252,0.056)',
  surface3: 'rgba(252,252,252,0.1)',
  fg: '#fcfcfc',
  fg2: 'rgba(252,252,252,0.78)',
  muted: 'rgba(252,252,252,0.58)',
  faint: 'rgba(252,252,252,0.36)',
  border: 'rgba(252,252,252,0.072)',
  borderSubtle: 'rgba(252,252,252,0.046)',
  hairline: 'rgba(255,255,255,0.09)',
  primary: '#fcfcfc',
  primaryFg: '#0d0d0d',
  accent: '#6b8f73',
  accentStrong: '#88ab8f',
  accentSoft: 'rgba(107,143,115,0.20)',
  onAccent: '#ffffff',
  link: '#88ab8f',
  success: '#90c85b',
  successSoft: 'rgba(144,200,91,0.16)',
  warning: '#ffb94a',
  warningSoft: 'rgba(255,185,74,0.16)',
  attention: '#ffb94a',
  danger: '#e02e2a',
  dangerSoft: 'rgba(224,46,42,0.16)',
  codeBg: 'rgba(252,252,252,0.026)',
  agentBubble: 'rgba(252,252,252,0.055)',
  unread: '#4c9dff',
  chart: ['#f58056', '#4c9dff', '#90c85b', '#ffb94a', '#b48cff', '#ff6f91'],
  shadow: '#000000',
  statusBar: 'light',
};

/* ---------- the Labib theme ---------- */

/**
 * The phone's look, as on the desktop (finding #71): the app's own (`default`, as it has always been, and the default)
 * or the Labib theme, the owner's brand kit (`@labib/brand` labibTheme.ts, the same values as the desktop's
 * labib-theme.css). Settings › Theme; light and dark stay the choice above it and work in either.
 */
export type Look = LabibThemeId;
export const LOOKS: readonly Look[] = LABIB_THEMES;
export const DEFAULT_LOOK: Look = DEFAULT_LABIB_THEME;
export const isLook = isLabibThemeId;

const kit = (scheme: Scheme): Palette => {
  const k = LABIB_TOKENS[scheme];
  const dark = scheme === 'dark';
  const ink = dark ? '238,235,221' : '38,44,36';
  return {
    bg: k.surface,
    side: k.surfaceSunken,
    raised: k.surfaceRaised,
    surface2: `rgba(${ink},${dark ? 0.06 : 0.05})`,
    surface3: `rgba(${ink},${dark ? 0.1 : 0.09})`,
    fg: k.ink,
    fg2: `rgba(${ink},0.82)`,
    muted: k.inkMuted,
    faint: `rgba(${ink},0.4)`,
    border: k.line,
    borderSubtle: `rgba(${ink},${dark ? 0.05 : 0.07})`,
    hairline: k.line,
    primary: k.moss,
    primaryFg: k.onMoss,
    // the accent the desktop draws under white words: moss in light, a deeper sage in dark
    accent: LABIB_ACCENT[scheme],
    accentStrong: k.sageDeep,
    accentSoft: k.sageSoft,
    onAccent: '#ffffff',
    link: k.sageDeep,
    success: k.sageDeep,
    successSoft: k.sageSoft,
    warning: k.warning,
    warningSoft: k.warningSoft,
    attention: LABIB_ATTENTION[scheme],
    danger: k.danger,
    dangerSoft: k.dangerSoft,
    codeBg: `rgba(${ink},${dark ? 0.035 : 0.05})`,
    agentBubble: `rgba(${ink},${dark ? 0.06 : 0.065})`,
    unread: k.info,
    chart: [k.moss, k.info, k.warning, k.danger, k.sage, k.lineStrong],
    shadow: dark ? '#000000' : k.ink,
    statusBar: dark ? 'light' : 'dark',
  };
};
export const LABIB_LIGHT: Palette = kit('light');
export const LABIB_DARK: Palette = kit('dark');

/** A scheme's colours in a look: the app's own unless the person chose the Labib theme. */
export const paletteOf = (scheme: Scheme, look: Look = DEFAULT_LOOK): Palette =>
  look === 'labib' ? (scheme === 'dark' ? LABIB_DARK : LABIB_LIGHT) : (scheme === 'dark' ? DARK : LIGHT);

/** A series' colour on a chart: the six of the scheme, round again past six. */
export const chartColor = (p: Pick<Palette, 'chart'>, i: number): string => p.chart[((i % p.chart.length) + p.chart.length) % p.chart.length]!;

/* ---------- type ---------- */

/**
 * The desktop's type: Geist for Latin, Noto Naskh Arabic for Arabic (brand theme.css); the Labib theme's Latin is IBM
 * Plex Sans Arabic. A phone's font can't fall back to Naskh for Arabic letters inside a Geist line, so each piece of
 * text takes one: the app's own words by the app's language, a bot's or a person's words by their own letters.
 * Naskh ships as static weights (assets/fonts, SIL OFL 1.1): a phone can't pick a weight from the variable file.
 */
export type FontFamily = 'geist' | 'plex' | 'naskh';
export type Weight = 'regular' | 'medium' | 'semibold' | 'bold';

/** Names as `useFonts` registers them (app/_layout.tsx). */
export const FONT_NAMES: Record<FontFamily, Record<Weight, string>> = {
  geist: { regular: 'Geist-Regular', medium: 'Geist-Medium', semibold: 'Geist-SemiBold', bold: 'Geist-Bold' },
  plex: { regular: 'PlexArabic-Regular', medium: 'PlexArabic-Medium', semibold: 'PlexArabic-SemiBold', bold: 'PlexArabic-Bold' },
  naskh: { regular: 'NaskhArabic-Regular', medium: 'NaskhArabic-Medium', semibold: 'NaskhArabic-SemiBold', bold: 'NaskhArabic-Bold' },
};

const ARABIC = /[؀-ۿݐ-ݿࡰ-ࣿﭐ-﷿ﹰ-﻿]/;
const STRONG = /\p{L}/u;

/** Whether a text's first letter is Arabic (its reading direction and its font). */
export function startsArabic(text: string): boolean {
  const m = STRONG.exec(text);
  return !!m && ARABIC.test(m[0]);
}

/** A piece of text's own reading direction, by its first letter; none when it has no letters (a number, a dash). */
export function textDir(text: string | undefined): 'rtl' | 'ltr' | undefined {
  if (!text || !STRONG.test(text)) return undefined;
  return startsArabic(text) ? 'rtl' : 'ltr';
}

/** Reading direction for a block container (bullets, numbered lists, quotes), falling back to the app's direction. */
export const blockDir = (text: string | undefined, appRtl: boolean): 'rtl' | 'ltr' => textDir(text) ?? (appRtl ? 'rtl' : 'ltr');

/** Alignment/direction style for `AppText`: nested `inline` spans omit both so they never overwrite a parent paragraph's alignment in Fabric. */
export function textAlignStyle(opts: {
  auto?: boolean;
  own?: { textAlign: 'left' | 'right'; writingDirection: 'rtl' | 'ltr' };
  inline?: boolean;
}): { textAlign?: 'auto' | 'left' | 'right'; writingDirection?: 'auto' | 'rtl' | 'ltr' } {
  if (opts.inline || !opts.auto) return {};
  return opts.own ?? { textAlign: 'auto', writingDirection: 'auto' };
}

/** Whether a text has any Arabic letter. */
export const hasArabic = (text: string): boolean => ARABIC.test(text);

/** The family for a piece of text: its own letters when it is someone's words, else the app's language. */
export function familyFor(lang: 'ar' | 'en', text?: string): FontFamily {
  if (text !== undefined && text !== '') return hasArabic(text) ? 'naskh' : 'geist';
  return lang === 'ar' ? 'naskh' : 'geist';
}

const LATIN_WORD = /[A-Za-z\u00C0-\u024F][\w\u00C0-\u024F'’.@/:&+#-]*/;
const LATIN_RUN = new RegExp(`${LATIN_WORD.source}(?:[ \\t]+${LATIN_WORD.source})*`, 'g');

/**
 * An Arabic text's Latin words, to set in the Latin face: Naskh has Latin letters of its own (serif ones), so without
 * this an English name inside an Arabic line would change look. Runs of Latin words with the spaces between them;
 * the rest (Arabic, digits, punctuation) stays as it is.
 */
export function latinRuns(text: string): { text: string; latin: boolean }[] {
  const out: { text: string; latin: boolean }[] = [];
  let at = 0;
  for (const m of text.matchAll(LATIN_RUN)) {
    if (m.index > at) out.push({ text: text.slice(at, m.index), latin: false });
    out.push({ text: m[0], latin: true });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at), latin: false });
  return out;
}

/** The type roles (tokens.css: note 12, ui 13, copy 14, lead 15, title 16, heading 22, h2 28), a touch larger for a phone. */
export const TYPE = {
  hero: { size: 30, line: 38 },
  title: { size: 26, line: 32 },
  heading: { size: 20, line: 26 },
  body: { size: 16, line: 23 },
  lead: { size: 15, line: 22 },
  small: { size: 14, line: 20 },
  note: { size: 12, line: 16 },
} as const;
export type TypeRole = keyof typeof TYPE;

/**
 * Arabic letters sit taller than Latin ones. Naskh's marks reach 1.07em above the line and 0.63em below (Geist's
 * 1.0 and 0.3), so its lines are a fifth taller, about its own natural height, and a hamza or a kasra isn't cut off.
 */
const TALLER: Record<FontFamily, number> = { geist: 1, plex: 1.12, naskh: 1.2 };
export const lineFor = (role: TypeRole, family: FontFamily): number => Math.round(TYPE[role].line * TALLER[family]);

/** tokens.css radii: controls 10/12, a card 16, a sheet 22; the chat's bubbles 18 (yours) and 16 (the bot's). */
export const RADIUS = { sm: 8, control: 10, controlLg: 12, card: 16, sent: 18, reply: 16, sheet: 22, pill: 999 } as const;
export const SPACE = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
/** a tap target's least size (Android's 48dp) */
export const TAP = 48;

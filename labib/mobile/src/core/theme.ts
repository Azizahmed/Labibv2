/**
 * The phone's one look: the desktop's Mono theme (packages/theme/src/palettes.ts, held to it by theme.test.ts), light by
 * default, dark, or like the phone (Settings › Appearance). Everything drawn is made of Mono's five colours the way the
 * desktop makes it: quieter words, edges and fills are the ink at low alpha. What a colour means (worked, careful,
 * failed) is the brand's own (LABIB_TOKENS). Pure: the screens read it through ui/theme.ts.
 */

import { LABIB_ATTENTION, LABIB_TOKENS } from '@labib/brand';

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
  /** your messages and the send button, and the words on them (`--ab-sent`, `--ab-sent-fg`) */
  sent: string;
  onSent: string;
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

/** The desktop's Mono: the sidebar, the page, what is raised on it, the ink, the accent and your messages' fill. */
export const MONO = {
  light: { side: '#ececec', page: '#fcfcfc', raised: '#ffffff', ink: '#141414', accent: '#2e2e2e', sent: '#484b50' },
  dark: { side: '#1f1e1d', page: '#262624', raised: '#30302e', ink: '#eceae2', accent: '#c2c0b6', sent: '#55585e' },
} as const;

const rgba = (hex: string, alpha: number): string => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',')},${alpha})`;

function palette(scheme: Scheme): Palette {
  const m = MONO[scheme];
  const k = LABIB_TOKENS[scheme];
  const dark = scheme === 'dark';
  const ink = (alpha: number) => rgba(m.ink, alpha);
  return {
    bg: m.page,
    side: m.side,
    raised: m.raised,
    surface2: ink(dark ? 0.056 : 0.05),
    surface3: ink(dark ? 0.1 : 0.09),
    fg: m.ink,
    fg2: ink(dark ? 0.78 : 0.76),
    muted: ink(dark ? 0.62 : 0.64),
    faint: ink(dark ? 0.44 : 0.5),
    border: ink(dark ? 0.072 : 0.1),
    borderSubtle: ink(dark ? 0.046 : 0.06),
    hairline: ink(dark ? 0.09 : 0.12),
    primary: m.ink,
    primaryFg: dark ? m.page : m.raised,
    accent: m.accent,
    accentStrong: m.accent,
    accentSoft: rgba(m.accent, dark ? 0.16 : 0.13),
    // white is hard to read on dark mode's gray
    onAccent: dark ? m.page : m.raised,
    sent: m.sent,
    onSent: '#ffffff',
    link: m.accent,
    success: k.success,
    successSoft: k.successSoft,
    warning: k.warning,
    warningSoft: k.warningSoft,
    attention: LABIB_ATTENTION[scheme],
    danger: k.danger,
    dangerSoft: k.dangerSoft,
    codeBg: ink(dark ? 0.026 : 0.04),
    agentBubble: ink(dark ? 0.055 : 0.06),
    unread: k.info,
    // the desktop's cards' own (labib/packages/ui/src/genui/genui.css `--lb-c*`)
    chart: dark
      ? ['#f58056', '#4c9dff', '#90c85b', '#ffb94a', '#b48cff', '#ff6f91']
      : ['#ee7944', '#2e8eff', '#3f9f1f', '#d99a1a', '#8a5cf6', '#e0457b'],
    shadow: '#000000',
    statusBar: dark ? 'light' : 'dark',
  };
}
const PALETTES: Record<Scheme, Palette> = { light: palette('light'), dark: palette('dark') };

/** A scheme's colours. */
export const paletteOf = (scheme: Scheme): Palette => PALETTES[scheme];

/** A series' colour on a chart: the six of the scheme, round again past six. */
export const chartColor = (p: Pick<Palette, 'chart'>, i: number): string => p.chart[((i % p.chart.length) + p.chart.length) % p.chart.length]!;

/* ---------- type ---------- */

/**
 * Geist for Latin, Noto Naskh Arabic for Arabic. A phone's font can't fall back to Naskh for Arabic letters inside a Geist line, so each piece of
 * text takes one: the app's own words by the app's language, a bot's or a person's words by their own letters.
 * Naskh ships as static weights (assets/fonts, SIL OFL 1.1): a phone can't pick a weight from the variable file.
 */
export type FontFamily = 'geist' | 'naskh';
export type Weight = 'regular' | 'medium' | 'semibold' | 'bold';

/** Names as `useFonts` registers them (app/_layout.tsx). */
export const FONT_NAMES: Record<FontFamily, Record<Weight, string>> = {
  geist: { regular: 'Geist-Regular', medium: 'Geist-Medium', semibold: 'Geist-SemiBold', bold: 'Geist-Bold' },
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
const TALLER: Record<FontFamily, number> = { geist: 1, naskh: 1.2 };
export const lineFor = (role: TypeRole, family: FontFamily): number => Math.round(TYPE[role].line * TALLER[family]);

/** tokens.css radii: controls 10/12, a card 16, a sheet 22; the chat's bubbles 18 (yours) and 16 (the bot's). */
export const RADIUS = { sm: 8, control: 10, controlLg: 12, card: 16, sent: 18, reply: 16, sheet: 22, pill: 999 } as const;
export const SPACE = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
/** a tap target's least size (Android's 48dp) */
export const TAP = 48;

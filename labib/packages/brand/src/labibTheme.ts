/**
 * The Labib theme («ثيم لبيب», finding #71): the owner's brand kit (2026-12) as data. One place for its tokens, read by
 * the desktop's CSS (labib-theme.css, held to these values by labibTheme.test.ts) and the phone's palette
 * (labib/mobile/src/core/theme.ts). The kit's word for the product is replaced by Labib everywhere a person sees it.
 *
 * The theme is a choice beside the app's own look, which stays the default: Settings › Appearance › Theme on the
 * desktop (`@labib/ui/theme`), Settings › Theme on the phone. Light and dark both work in each.
 */

/** The app's looks: `labib` (the brand kit's) is the default, `default` is the classic neutral look beside it. */
export type LabibThemeId = 'default' | 'labib';
export const LABIB_THEMES: readonly LabibThemeId[] = ['default', 'labib'];
export const DEFAULT_LABIB_THEME: LabibThemeId = 'labib';
export const isLabibThemeId = (v: unknown): v is LabibThemeId => v === 'default' || v === 'labib';

export interface LabibTokens {
  /** the page */
  surface: string;
  /** cards, inputs, menus: what sits on the page */
  surfaceRaised: string;
  /** wells, code blocks, the track behind progress (and here, the sidebar) */
  surfaceSunken: string;
  /** body text and headings */
  ink: string;
  /** secondary text, hints, captions */
  inkMuted: string;
  /** the logo's charcoal: the primary action's fill, display headings */
  moss: string;
  /** words on moss */
  onMoss: string;
  /** the mark's face: decorative fills only */
  sage: string;
  /** links, the focus ring, selected states */
  sageDeep: string;
  /** the tint behind selected rows, highlights */
  sageSoft: string;
  /** the logo's extrusion: only inside the block shadow */
  shadowInk: string;
  /** hairlines and card outlines */
  line: string;
  /** an input's or a secondary button's border */
  lineStrong: string;
  /** green, only for "this worked" and "available": words, and the tint behind them */
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  info: string;
  infoSoft: string;
}

/**
 * The brand's colours since the owner's new logo (2026-12-28): the logo's charcoal on white, grays between them, and no
 * green, which stays only for "this worked" and "available" (`success`). The names `moss` and `sage` are older than the
 * colours they hold.
 */
export const LABIB_TOKENS: Record<'light' | 'dark', LabibTokens> = {
  light: {
    surface: '#fcfcfc', surfaceRaised: '#ffffff', surfaceSunken: '#f0f1f2',
    ink: '#1b1d20', inkMuted: '#5a5e65',
    moss: '#2e3136', onMoss: '#ffffff', sage: '#2e3136', sageDeep: '#2e3136', sageSoft: '#e9eaec', shadowInk: '#14161a',
    line: '#dfe1e4', lineStrong: '#858a92',
    success: '#2b6a3a', successSoft: '#e0f0e3',
    warning: '#8a5a0b', warningSoft: '#f8ecd0', danger: '#a3402b', dangerSoft: '#f9e3dc', info: '#2f5f7e', infoSoft: '#e0ebf2',
  },
  dark: {
    surface: '#16171a', surfaceRaised: '#1f2124', surfaceSunken: '#0f1012',
    ink: '#f3f4f5', inkMuted: '#a9adb4',
    moss: '#f3f4f5', onMoss: '#16171a', sage: '#f3f4f5', sageDeep: '#e4e6e9', sageSoft: '#2b2d31', shadowInk: '#08090a',
    line: '#33363b', lineStrong: '#7d828a',
    success: '#9fd0a6', successSoft: '#21362a',
    warning: '#e0b55e', warningSoft: '#3a3020', danger: '#ee9a85', dangerSoft: '#3d2620', info: '#8dbbda', infoSoft: '#1f2e38',
  },
};

/** The accent: the logo's charcoal in light; in dark a gray light enough to read as text and to carry dark words. */
export const LABIB_ACCENT = { light: '#2e3136', dark: '#c9ccd1' } as const;

/** A dot that needs the person (a bot waiting, reconnecting): the warning's hue, bright enough for a dot. */
export const LABIB_ATTENTION = { light: '#d29a2a', dark: '#e0b55e' } as const;

/** The kit's shape and depth: corners 4/8/14, the hard block shadow from the logo's extrusion, a 4px spacing base. */
export const LABIB_SHAPE = {
  radius: { sm: 4, md: 8, lg: 14, pill: 999 },
  /** the signature hard offset (primary buttons, one featured card); `lg` for a hero */
  shadowBlock: 4,
  shadowBlockLg: 8,
  space: { 1: 4, 2: 8, 3: 12, 4: 16, 6: 24, 8: 32, 12: 48, 16: 64 },
} as const;

/** The kit's type: Barlow Condensed for Latin display headings, Noto Naskh Arabic for Arabic, IBM Plex Sans Arabic for the rest. */
export const LABIB_FONTS = {
  display: '"Barlow Condensed", "Noto Naskh Arabic", "Labib Plex", "Arial Narrow", sans-serif',
  sans: '"Noto Naskh Arabic", "Labib Plex", system-ui, -apple-system, "Segoe UI", sans-serif',
} as const;

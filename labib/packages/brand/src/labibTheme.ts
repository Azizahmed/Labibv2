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
  /** the page: the logo's cream */
  surface: string;
  /** cards, inputs, menus: what sits on the page */
  surfaceRaised: string;
  /** wells, code blocks, the track behind progress (and here, the sidebar) */
  surfaceSunken: string;
  /** body text and headings */
  ink: string;
  /** secondary text, hints, captions */
  inkMuted: string;
  /** the wordmark's green: the primary action's fill, display headings */
  moss: string;
  /** words on moss */
  onMoss: string;
  /** the mark's face: decorative fills only */
  sage: string;
  /** links, the focus ring, selected states, success text */
  sageDeep: string;
  /** the tint behind success badges, selected rows, highlights */
  sageSoft: string;
  /** the logo's extrusion: only inside the block shadow */
  shadowInk: string;
  /** hairlines and card outlines */
  line: string;
  /** an input's or a secondary button's border */
  lineStrong: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  info: string;
  infoSoft: string;
}

/** tokens.css `:root` (light) and `[data-theme="dark"]`, as the kit ships them. */
export const LABIB_TOKENS: Record<'light' | 'dark', LabibTokens> = {
  light: {
    surface: '#f2efe1', surfaceRaised: '#faf8f0', surfaceSunken: '#e8e4d2',
    ink: '#262c24', inkMuted: '#56604f',
    moss: '#627060', onMoss: '#faf8f0', sage: '#779878', sageDeep: '#486649', sageSoft: '#dce5d3', shadowInk: '#5e6d5a',
    line: '#cfcab4', lineStrong: '#7f8878',
    warning: '#8a5a0b', warningSoft: '#f2e6c8', danger: '#a3402b', dangerSoft: '#f5ded5', info: '#2f5f7e', infoSoft: '#dce7ee',
  },
  dark: {
    surface: '#1c211b', surfaceRaised: '#252b24', surfaceSunken: '#151913',
    ink: '#eeebdd', inkMuted: '#b4baa9',
    moss: '#a9b7a4', onMoss: '#1c211b', sage: '#8fb38f', sageDeep: '#a6c8a5', sageSoft: '#2f3d30', shadowInk: '#0e120d',
    line: '#3e473b', lineStrong: '#7c8676',
    warning: '#e0b55e', warningSoft: '#3a3020', danger: '#ee9a85', dangerSoft: '#3d2620', info: '#8dbbda', infoSoft: '#1f2e38',
  },
};

/**
 * The accent, which the app uses both as a fill under white words (a badge, a chosen chip, the accent button) and as
 * coloured text: moss in light (white on it 5.2:1, it on the cream 4.5:1); in dark a green between moss and sage that
 * keeps white words on it (3.6:1, above the app's own orange at 2.6:1) and reads as text on the dark ground (4.5:1).
 */
export const LABIB_ACCENT = { light: '#627060', dark: '#6b8f6c' } as const;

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

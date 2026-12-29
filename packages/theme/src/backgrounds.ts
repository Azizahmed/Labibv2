/**
 * Backgrounds: the app's flat tones in a tint of the person's choosing (Settings › Appearance › Background).
 *
 * A background is nothing but three tones for each colour scheme: the sidebar, the page (the chat, pages, dialogs)
 * and what is raised on them (cards, the composer, menus). Everything else, the inks, hairlines, bubbles and
 * controls, is an alpha of ink over those, so it follows by itself. `neutral` is the app as it has always been.
 *
 * The tinted ones sit on the neutral one's own lightness steps (OKLCH), with a little chroma in one hue, so every
 * background keeps the same contrast: the sidebar a step darker than the page in both schemes, raised a step
 * lighter in dark and white in light. The desktop paints whole themes instead (palettes.ts). The phone lays them
 * over `light` / `dark` with `withBackground`.
 */
import type { SemanticColors } from './index';

export type BackgroundId = 'neutral' | 'slate' | 'ocean' | 'moss' | 'cocoa' | 'rose' | 'plum' | 'indigo';

export interface BackgroundTones {
  /** the sidebar and Settings' nav */
  side: string;
  /** the chat, pages and dialogs */
  page: string;
  /** cards, the composer, menus */
  raised: string;
}

export interface Background {
  id: BackgroundId;
  /** its English name (the apps translate it: `appearance.background.<id>`) */
  name: string;
  light: BackgroundTones;
  dark: BackgroundTones;
}

export const DEFAULT_BACKGROUND: BackgroundId = 'neutral';

export const BACKGROUNDS: readonly Background[] = [
  { id: 'neutral', name: 'Neutral', light: { side: '#ececec', page: '#fcfcfc', raised: '#ffffff' }, dark: { side: '#1f1e1d', page: '#262624', raised: '#30302e' } }, // LABIB: Mono's tones, the default theme
  { id: 'slate', name: 'Slate', light: { side: '#e9eef4', page: '#fafcff', raised: '#ffffff' }, dark: { side: '#1a1f25', page: '#22262d', raised: '#28313a' } },
  { id: 'ocean', name: 'Ocean', light: { side: '#e6eff1', page: '#f9fdfe', raised: '#ffffff' }, dark: { side: '#172021', page: '#1e282a', raised: '#233336' } },
  { id: 'moss', name: 'Moss', light: { side: '#e9f0ea', page: '#fafdfb', raised: '#ffffff' }, dark: { side: '#1a201b', page: '#212822', raised: '#29332b' } },
  { id: 'cocoa', name: 'Cocoa', light: { side: '#f3ece7', page: '#fefcf9', raised: '#ffffff' }, dark: { side: '#231d18', page: '#2b251f', raised: '#372e25' } },
  { id: 'rose', name: 'Rose', light: { side: '#f4ebec', page: '#fffbfb', raised: '#ffffff' }, dark: { side: '#241c1d', page: '#2c2323', raised: '#3a2c2d' } },
  { id: 'plum', name: 'Plum', light: { side: '#f0ebf2', page: '#fdfbfe', raised: '#ffffff' }, dark: { side: '#211c23', page: '#29242a', raised: '#342d37' } },
  { id: 'indigo', name: 'Indigo', light: { side: '#ebedf7', page: '#fbfcff', raised: '#ffffff' }, dark: { side: '#1c1d27', page: '#24252f', raised: '#2c2f3f' } },
];

export function isBackgroundId(value: unknown): value is BackgroundId {
  return typeof value === 'string' && BACKGROUNDS.some((b) => b.id === value);
}

/** The background by id; an id this build doesn't know is the neutral one. */
export function backgroundOf(id: string | null | undefined): Background {
  return BACKGROUNDS.find((b) => b.id === id) ?? BACKGROUNDS[0]!;
}

/** A scheme's colours on a background: its page, raised tone, composer and menus (the phone's theme). */
export function withBackground(colors: SemanticColors, tones: BackgroundTones): SemanticColors {
  return { ...colors, bg: tones.page, surface: tones.raised, composer: tones.raised, popover: tones.raised };
}

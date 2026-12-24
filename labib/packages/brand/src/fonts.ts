/**
 * System typography choices (Settings › Appearance › Font): Thmanyah Sans is the default main font across the app
 * (especially Arabic), with Thmanyah Serif, Noto Naskh, IBM Plex and the OS system font available beside it.
 */
export type LabibFontId = 'thmanyah' | 'thmanyah-serif' | 'naskh' | 'plex' | 'system';

export const LABIB_FONT_IDS: readonly LabibFontId[] = ['thmanyah', 'thmanyah-serif', 'naskh', 'plex', 'system'];
export const DEFAULT_LABIB_FONT: LabibFontId = 'thmanyah';
/** The web version's: Thmanyah may not be served from a website without a written licence (webFonts.ts leaves it out). */
export const WEB_LABIB_FONT_IDS: readonly LabibFontId[] = ['plex', 'naskh', 'system'];
export const DEFAULT_WEB_LABIB_FONT: LabibFontId = 'plex';

const SET = new Set<string>(LABIB_FONT_IDS);
export const isLabibFontId = (v: unknown): v is LabibFontId => typeof v === 'string' && SET.has(v);

/** CSS font-family preview stacks for each choice (used by the Settings › Appearance › Font specimen tiles). */
export const LABIB_FONT_PREVIEW: Record<LabibFontId, { display: string; body: string }> = {
  thmanyah: {
    display: '"Thmanyah Sans", "Geist Variable", "Geist", system-ui, sans-serif',
    body: '"Thmanyah Sans", "Geist Variable", "Geist", system-ui, sans-serif',
  },
  'thmanyah-serif': {
    display: '"Thmanyah Serif Display", "Thmanyah Serif Text", Georgia, serif',
    body: '"Thmanyah Serif Text", Georgia, serif',
  },
  naskh: {
    display: '"Noto Naskh Arabic", "Geist Variable", "Geist", system-ui, sans-serif',
    body: '"Noto Naskh Arabic", "Geist Variable", "Geist", system-ui, sans-serif',
  },
  plex: {
    display: '"Labib Plex", system-ui, sans-serif',
    body: '"Labib Plex", system-ui, sans-serif',
  },
  system: {
    display: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif',
    body: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif',
  },
};

/**
 * The look of what Labib shows in a browser before (or outside) the app: the backend's pages, the website's sign-in, the
 * web version's first screens. The colours are the kit's own (LABIB_TOKENS), as custom properties.
 */
import { LABIB_TOKENS } from './labibTheme';
import { LOGO_COLORS, LOGO_COLORS_DARK } from './logoSvg';

/**
 * The font of those pages' text, and the one place to change it. It is IBM Plex Sans Arabic (the Open Font License, its text
 * beside the files), whole and unchanged but for the woff2 wrapping. Their titles are WEB_TITLE, below. The web version's
 * window gets the same two, in its own stylesheets: webFonts.ts.
 */
export const WEB_FONT = {
  family: 'Labib Web',
  /** what shows until the files arrive, and if they never do */
  stack: '"Labib Web", "Segoe UI", Tahoma, system-ui, -apple-system, sans-serif',
  /** in assets/fonts */
  files: [
    { weight: 400, file: 'IBMPlexSansArabic-Regular.woff2' },
    { weight: 700, file: 'IBMPlexSansArabic-Bold.woff2' },
  ],
} as const;
/**
 * The titles of the backend's pages (sign-in, account, deletion): Thmanyah Serif Display, as on the website and in the app,
 * drawn small, so a tenth larger, as the website has it (the owner, 2026-12-28; why it may be served: labib/site/components/Root.tsx).
 * To take them back to Plex, revert the commit that added this.
 */
export const WEB_TITLE = {
  family: 'Labib Title',
  stack: `"Labib Title", ${WEB_FONT.stack}`,
  /** in assets/fonts */
  file: 'thmanyahserifdisplay-Bold.woff2',
} as const;

const face = (family: string, weight: number, src: string, more = ''): string => `@font-face{font-family:"${family}";font-weight:${weight};${more}font-style:normal;font-display:swap;src:url("${src}") format("woff2")}`;
/** the text's `@font-face` rules; `url`: where a file is served */
export const webFontCss = (url: (file: string) => string): string => WEB_FONT.files.map((f) => face(WEB_FONT.family, f.weight, url(f.file))).join('');
/** the titles' */
export const webTitleCss = (url: (file: string) => string): string => face(WEB_TITLE.family, 700, url(WEB_TITLE.file), 'size-adjust:110%;');

/** the pages' custom properties, one theme's */
export function webVars(theme: 'light' | 'dark'): string {
  const k = LABIB_TOKENS[theme];
  const logo = theme === 'light' ? LOGO_COLORS : LOGO_COLORS_DARK;
  return [
    `--page:${k.surface}`, `--raised:${k.surfaceRaised}`, `--sunken:${k.surfaceSunken}`,
    `--ink:${k.ink}`, `--muted:${k.inkMuted}`,
    `--moss:${k.moss}`, `--on-moss:${k.onMoss}`, `--deep:${k.sageDeep}`, `--soft:${k.sageSoft}`,
    // the hard shadow under a button: in light a gray, or it would melt into the charcoal
    `--block:${theme === 'light' ? '#a4a8ae' : k.shadowInk}`,
    `--line:${k.line}`, `--line-2:${k.lineStrong}`,
    `--ok:${k.success}`, `--ok-soft:${k.successSoft}`,
    `--danger:${k.danger}`, `--danger-soft:${k.dangerSoft}`, `--warn:${k.warning}`, `--warn-soft:${k.warningSoft}`,
    `--mark-tile:${logo.tile}`, `--mark-eye:${logo.eyes}`, `--mark-asleep:${theme === 'light' ? '#8b8f96' : '#8d9199'}`, `--mark-wire:${k.lineStrong}`,
    `color-scheme:${theme}`,
  ].join(';');
}

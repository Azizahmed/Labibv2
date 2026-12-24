/**
 * The look of what Labib shows in a browser before (or outside) the app: the backend's pages, the website's sign-in, the
 * web version's first screens. The colours are the kit's own (LABIB_TOKENS), as custom properties.
 */
import { LABIB_TOKENS } from './labibTheme';
import { LOGO_COLORS } from './logoSvg';

/**
 * The font of those pages, and the one place to change it. It is IBM Plex Sans Arabic (the Open Font License, its text
 * beside the files), whole and unchanged but for the woff2 wrapping. Thmanyah, the app's own font, needs a written
 * licence before it is served from a website; with one, name its files here. The web version's
 * window gets Plex too, in its own stylesheets: webFonts.ts.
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
/** its `@font-face` rules; `url`: where a file is served */
export const webFontCss = (url: (file: string) => string): string =>
  WEB_FONT.files.map((f) => `@font-face{font-family:"${WEB_FONT.family}";font-weight:${f.weight};font-style:normal;font-display:swap;src:url("${url(f.file)}") format("woff2")}`).join('');

/** the pages' custom properties, one theme's */
export function webVars(theme: 'light' | 'dark'): string {
  const k = LABIB_TOKENS[theme];
  return [
    `--page:${k.surface}`, `--raised:${k.surfaceRaised}`, `--sunken:${k.surfaceSunken}`,
    `--ink:${k.ink}`, `--muted:${k.inkMuted}`,
    `--moss:${k.moss}`, `--on-moss:${k.onMoss}`, `--deep:${k.sageDeep}`, `--soft:${k.sageSoft}`,
    // the hard shadow under a button: a step darker than the kit's in light, so it reads under so little moss
    `--block:${theme === 'light' ? '#4b5a48' : k.shadowInk}`,
    `--line:${k.line}`, `--line-2:${k.lineStrong}`,
    `--danger:${k.danger}`, `--danger-soft:${k.dangerSoft}`, `--warn:${k.warning}`, `--warn-soft:${k.warningSoft}`,
    `--mark-tile:${LOGO_COLORS.sage}`, `--mark-eye:${LOGO_COLORS.cream}`, `--mark-asleep:${theme === 'light' ? '#8a978a' : '#465246'}`, `--mark-wire:${k.lineStrong}`,
    `color-scheme:${theme}`,
  ].join(';');
}

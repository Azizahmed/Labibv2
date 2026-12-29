/**
 * Themes: the whole app's colour in light and in dark (Settings › Appearance › Theme, and a bot's `set_theme`).
 *
 * A theme is five colours for each scheme: the sidebar (`side`), the page (the chat, pages, dialogs), what is raised
 * on it (cards, the composer, menus), the ink (text) and the accent (buttons, links, rings, the chosen thing).
 * Everything else the app draws is made of those (`paletteVars`): muted text, hairlines, borders and fills are the ink
 * at low alpha; your messages, the main buttons and what is chosen are the accent, with an ink that reads on it; soft
 * fills, code and a reply's bubble are the accent at low alpha; and the link is a darker (light) or lighter (dark)
 * accent that reads on all of them.
 *
 * LABIB: `mono` is the default and comes first (the owner, 2026-12-28). tokens.css holds its colours, for the frame
 * before a theme is painted (lib/palettes.test.ts keeps the two the same); every theme writes all of its own.
 *
 * The built-in ones keep the default's lightness steps (the sidebar a step darker than the page, raised white in
 * light and a step lighter in dark) with a little chroma in one hue, and put the colour in the accent.
 */

export interface PaletteScheme {
  side: string;
  page: string;
  raised: string;
  ink: string;
  accent: string;
  /** LABIB: your messages' fill, with white words (dark ones where white doesn't read); the accent when left out */
  sent?: string;
  /** LABIB: how much of the accent lies in a reply's bubble, in percent; `TINT` when left out */
  reply?: number;
  /** LABIB: the ground of code in the chat; a tint of the accent when left out */
  code?: string;
}

export interface Palette {
  id: string;
  /** its English name (the app translates a built-in one: `appearance.theme.<id>`) */
  name: string;
  light: PaletteScheme;
  dark: PaletteScheme;
}

export const DEFAULT_PALETTE = 'mono'; // LABIB: it was 'appubot', the orange one

/**
 * LABIB: the dark sides are a lighter, softer gray than AppuBot's near black (the owner, 2026-12-29 #1): Mono's are the dark
 * colours of the owner's own theme, and each of the others has the same lightness (OKLab) in its own tint.
 * `sent` is each theme's own colour made colder and calmer, with white words on it (the owner, 2026-12-29).
 */
export const PALETTES: readonly Palette[] = [
  {
    id: 'mono', name: 'Mono',
    light: { side: '#ececec', page: '#fcfcfc', raised: '#ffffff', ink: '#141414', accent: '#2e2e2e', sent: '#484b50' },
    dark: { side: '#1f1e1d', page: '#262624', raised: '#30302e', ink: '#eceae2', accent: '#c2c0b6', sent: '#55585e', reply: 6.5, code: '#1f1e1d' },
  },
  {
    id: 'appubot', name: 'Orange theme', // LABIB: shown as "Orange theme" (feedback 2026-12-20 #1); the id stays so saved choices keep working
    light: { side: '#efeff0', page: '#fdfdfd', raised: '#ffffff', ink: '#1c1c1c', accent: '#ee7944', sent: '#b2503c' },
    dark: { side: '#1e1e1e', page: '#262626', raised: '#303030', ink: '#eaeaea', accent: '#f58056', sent: '#b4543f' },
  },
  {
    id: 'paper', name: 'Paper',
    light: { side: '#eae5db', page: '#fbf8f1', raised: '#fffdf8', ink: '#29231b', accent: '#2f5fb8', sent: '#3b5b96' },
    dark: { side: '#201e1a', page: '#292520', raised: '#332f29', ink: '#efe9de', accent: '#7c9fe4', sent: '#45659f' },
  },
  {
    id: 'slate', name: 'Slate',
    light: { side: '#e9eef4', page: '#fafcff', raised: '#ffffff', ink: '#18202b', accent: '#3567e0', sent: '#3d62b8' },
    dark: { side: '#1a1f25', page: '#22262d', raised: '#28313a', ink: '#e5eaf1', accent: '#6e9bff', sent: '#4268be' },
  },
  {
    id: 'ocean', name: 'Ocean',
    light: { side: '#e6eff1', page: '#f9fdfe', raised: '#ffffff', ink: '#132326', accent: '#0f8689', sent: '#17707c' },
    dark: { side: '#172021', page: '#1e282a', raised: '#233336', ink: '#e1edee', accent: '#2fb0b0', sent: '#1f7480' },
  },
  {
    id: 'moss', name: 'Moss',
    light: { side: '#e9f0ea', page: '#fafdfb', raised: '#ffffff', ink: '#17221a', accent: '#3d8a3d', sent: '#33755a' },
    dark: { side: '#1a201b', page: '#212822', raised: '#29332b', ink: '#e4ece5', accent: '#6aae5b', sent: '#39785e' },
  },
  {
    id: 'cocoa', name: 'Cocoa',
    light: { side: '#f3ece7', page: '#fefcf9', raised: '#ffffff', ink: '#2a1f17', accent: '#b2621c', sent: '#7d5b4e' },
    dark: { side: '#231d18', page: '#2b251f', raised: '#372e25', ink: '#f4ece4', accent: '#d18f3f', sent: '#866457' },
  },
  {
    id: 'rose', name: 'Rose',
    light: { side: '#f4ebec', page: '#fffbfb', raised: '#ffffff', ink: '#2a1a1d', accent: '#d23a6a', sent: '#a83f68' },
    dark: { side: '#241c1d', page: '#2c2323', raised: '#3a2c2d', ink: '#f6eaec', accent: '#ef6a92', sent: '#ad466e' },
  },
  {
    id: 'plum', name: 'Plum',
    light: { side: '#f0ebf2', page: '#fdfbfe', raised: '#ffffff', ink: '#231a28', accent: '#7a4bd8', sent: '#6a4fb0' },
    dark: { side: '#211c23', page: '#29242a', raised: '#342d37', ink: '#f1ebf3', accent: '#a98af2', sent: '#7156b7' },
  },
];

/** Whether `id` names a built-in theme. */
export function isBuiltInPalette(id: unknown): boolean {
  return typeof id === 'string' && PALETTES.some((p) => p.id === id);
}

/** The theme by id among the built-in ones and the person's own; an id neither knows is the default. */
export function paletteOf(id: string | null | undefined, custom: readonly Palette[] = []): Palette {
  return PALETTES.find((p) => p.id === id) ?? custom.find((p) => p.id === id) ?? PALETTES[0]!;
}

/* ---------- colour arithmetic (sRGB hex) ---------- */

const HEX = /^#[0-9a-f]{6}$/i;
type Rgb = [number, number, number];

function rgb(color: string): Rgb {
  const n = parseInt(color.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function hex([r, g, b]: Rgb): string {
  return '#' + [r, g, b].map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, '0')).join('');
}

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function luminance(color: string): number {
  const [r, g, b] = rgb(color).map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

function mix(a: string, b: string, t: number): string {
  const x = rgb(a);
  const y = rgb(b);
  return hex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
}

/** LABIB: the dark ink for words on a light fill. */
const DARK_INK = '#1a1a1a';

/**
 * LABIB: the accent as a fill with words on it (your messages, buttons, a chosen chip), and the ink for those words,
 * 4.5:1 or better: white where it reads, a shade darker fill where white nearly does, else a dark ink on the accent.
 */
export function accentFill(accent: string): { fill: string; ink: string } {
  if (contrast(accent, '#ffffff') < 3.6) return { fill: accent, ink: DARK_INK };
  return { fill: readableTone(accent, ['#ffffff'], false) ?? accent, ink: '#ffffff' };
}

/** How much of the accent lies in a reply's bubble and in a soft fill (a badge, a chosen row), in percent. */
const TINT = { light: { bubble: 10, soft: 13 }, dark: { bubble: 13, soft: 16 } } as const;

/** LABIB: every ground the app sets words on: its three tones, a well, a reply's bubble and a soft fill. */
function grounds(s: PaletteScheme, dark: boolean): string[] {
  const { fill } = accentFill(s.accent);
  const { bubble, soft } = TINT[dark ? 'dark' : 'light'];
  return [s.side, s.page, s.raised, mix(s.page, s.ink, 0.056), mix(s.page, fill, bubble / 100), mix(s.page, fill, soft / 100), mix(s.raised, fill, soft / 100)];
}

/**
 * The accent as text (links, an accent label): the accent itself when it reads on every ground (4.5:1), else the
 * smallest darker (light) or lighter (dark) step of it that does.
 */
export function linkTone(s: PaletteScheme, dark: boolean): string {
  return readableTone(s.accent, grounds(s, dark), dark) ?? s.ink;
}

/** LABIB: the least of an ink, in percent and `from` or more, that still reads (4.5:1) over every ground. */
function readableAlpha(ink: string, over: readonly string[], from: number): number {
  let pct = from;
  while (pct < 100 && over.some((g) => contrast(mix(g, ink, pct / 100), g) < 4.5)) pct += 1;
  return pct;
}

/**
 * `color` as text on `on` (each of them): itself when it reads there (4.5:1), else its smallest lighter (dark) or darker
 * (light) step that does. LABIB: darker takes the gray out of it first, so an orange stays orange and not brown.
 */
function readableTone(color: string, on: readonly string[], dark: boolean): string | null {
  const c = rgb(color);
  const pure = hex(c.map((v) => v - Math.min(...c)) as Rgb);
  const steps = dark ? [[color, '#ffffff']] as const : [[color, pure], [pure, '#000000']] as const;
  for (const [from, to] of steps) {
    for (let i = 0; i <= 50; i += 1) {
      const step = mix(from, to, i * 0.02);
      if (on.every((g) => contrast(step, g) >= 4.5)) return step;
    }
  }
  return null;
}

/** The ink for text on a fill of `color`: white while it reads at 2.5:1 (where the app's own accents sit), else black. */
export function inkOn(color: string): string {
  return contrast(color, '#ffffff') >= 2.5 ? '#ffffff' : '#000000';
}

/**
 * A bot's colour as the accent of its chat: the fill, the ink on it, and the colour as text on the chat's bubbles and
 * cards in light and in dark. One that isn't a hex colour is the neutral grey.
 */
export function botAccent(color: string): { fill: string; ink: string; text: string; textDark: string } {
  const short = /^#[0-9a-f]{3}$/i.test(color) ? '#' + [...color.slice(1)].map((c) => c + c).join('') : color;
  const fill = HEX.test(short) ? short.toLowerCase() : '#8e8e93';
  return {
    fill,
    ink: inkOn(fill),
    text: readableTone(fill, ['#efefef'], false) ?? '#000000',
    textDark: readableTone(fill, ['#1f1f1f'], true) ?? '#ffffff',
  };
}

/** `botAccent` as the custom properties desktop's `.bot-accent` reads. */
export function botAccentVars(color: string): Record<string, string> {
  const a = botAccent(color);
  return { '--ab-bot': a.fill, '--ab-bot-ink': a.ink, '--ab-bot-text': a.text, '--ab-bot-text-dark': a.textDark };
}

/**
 * What keeps a theme from working, a few words each (empty: it works): a colour that isn't #rrggbb, a light scheme
 * that isn't light (or a dark one that isn't dark), text that doesn't read, an accent that doesn't show, or tones out of
 * order.
 */
export function paletteProblems(p: Pick<Palette, 'light' | 'dark'>): string[] {
  const out: string[] = [];
  for (const scheme of ['light', 'dark'] as const) {
    const s = p[scheme];
    const bad = (['side', 'page', 'raised', 'ink', 'accent'] as const).filter((k) => typeof s?.[k] !== 'string' || !HEX.test(s[k]));
    if (bad.length) { out.push(`${scheme}: ${bad.join(', ')} must be #rrggbb`); continue; }
    const page = luminance(s.page);
    if (scheme === 'light' && page < 0.75) out.push('light: page must be a light colour');
    if (scheme === 'dark' && page > 0.05) out.push('dark: page must be a dark colour');
    for (const tone of ['page', 'raised'] as const) {
      const c = contrast(s.ink, s[tone]);
      if (c < 7) out.push(`${scheme}: ink needs more contrast with ${tone} (${c.toFixed(1)}:1, at least 7:1)`);
    }
    if (contrast(s.accent, s.page) < (scheme === 'dark' ? 3 : 2.2)) out.push(`${scheme}: accent barely shows on page`);
    if (luminance(s.side) > page + 0.001) out.push(`${scheme}: side must be a step darker than page, or the same`);
    if (scheme === 'dark' && luminance(s.raised) < page) out.push('dark: raised must be a step lighter than page');
    if (scheme === 'light' && luminance(s.raised) < page - 0.02) out.push('light: raised must be as light as page or lighter');
  }
  return out;
}

/**
 * A scheme's colours as the custom properties tokens.css draws with. LABIB: the one place a theme's reach is decided:
 * a colour that should follow the theme reads one of these.
 */
export function paletteVars(s: PaletteScheme, dark: boolean): Record<string, string> {
  const ink = (pct: number) => `color-mix(in srgb, ${s.ink} ${pct}%, transparent)`;
  const { fill, ink: onFill } = accentFill(s.accent);
  const accent = (pct: number) => `color-mix(in srgb, ${fill} ${pct}%, transparent)`;
  const { bubble, soft } = TINT[dark ? 'dark' : 'light'];
  const link = linkTone(s, dark);
  const sent = s.sent ?? fill;
  const onSent = !s.sent ? onFill : contrast(s.sent, '#ffffff') >= 4.5 ? '#ffffff' : DARK_INK;
  // a chip or a code block in your message: a step of its ink over the fill, or away from it where the words wouldn't read
  const step = mix(sent, onSent, 0.12);
  const well = contrast(onSent, step) >= 4.5 ? step : mix(sent, onSent === '#ffffff' ? '#000000' : '#ffffff', 0.14);
  return {
    '--ab-tone-side': s.side,
    '--ab-tone-page': s.page,
    '--ab-tone-raised': s.raised,
    '--ab-hairline': ink(dark ? 9 : 12),
    '--ab-surface-2': ink(dark ? 5.6 : 5),
    '--ab-surface-3': ink(dark ? 10 : 9),
    '--ab-fg': s.ink,
    '--ab-fg-2': ink(dark ? 78 : 76),
    '--ab-muted': ink(readableAlpha(s.ink, grounds(s, dark), dark ? 58 : 60)),
    '--ab-inverse': s.page,
    '--ab-border': ink(dark ? 7.2 : 10),
    '--ab-border-subtle': ink(dark ? 4.6 : 6),
    '--ab-surface-border': ink(dark ? 4 : 12),
    '--ab-accent': fill,
    '--ab-on-accent': onFill,
    '--ab-accent-strong': link,
    '--ab-accent-soft': accent(soft),
    '--ab-link': link,
    '--ab-ring': accent(dark ? 65 : 70),
    // the main buttons and switches, and the knob of a switch (a shape, not words: white wherever it shows)
    '--ab-primary': fill,
    '--ab-primary-fg': onFill,
    '--ab-knob': inkOn(fill),
    '--ab-unread': fill,
    // your messages, and the quieter words in them
    '--ab-sent': sent,
    '--ab-sent-fg': onSent,
    '--ab-sent-well': well,
    '--ab-sent-muted': `color-mix(in srgb, ${onSent} ${readableAlpha(onSent, [sent, well], 74)}%, transparent)`,
    // the agents': a reply's bubble, a chip in the transcript, code
    '--ab-agent-bubble': accent(s.reply ?? bubble),
    '--ab-user-bubble': accent(dark ? 8 : 6),
    '--ab-code-bg': s.code ?? accent(dark ? 10 : 8),
  };
}

/**
 * A theme as a stylesheet laid over tokens.css: its light colours on <html>, its dark ones on <html class="dark">,
 * both specific enough to win over tokens.css whatever the order. LABIB: the default writes its own too.
 */
export function paletteCss(p: Palette): string {
  const block = (selector: string, vars: Record<string, string>) =>
    `${selector}{${Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';')}}`;
  return block(':root:root', paletteVars(p.light, false)) + '\n' + block(':root:root.dark', paletteVars(p.dark, true));
}

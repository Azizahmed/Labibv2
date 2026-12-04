/**
 * The window buttons' colours on Windows and Linux (Electron's titleBarOverlay): the system draws minimise, maximise
 * and close over the window's top-right corner on a block of one colour, which used to be AppuBot's neutral palette
 * fixed in main (`titleBarOverlay()` in apps/desktop/src/main/electron/window.ts). The page under them is not always
 * that colour: the Labib theme's cream, a tinted background, the sidebar (which sits under them in Arabic), the side
 * panel or a dialog's dimming. So the window reads the colour it actually paints there (`./watch.ts`) and main puts the
 * buttons on it; this file is the part both sides share, with no DOM and no Electron, so Node tests it.
 */

/** A colour as 0–255 channels and an alpha of 0–1. */
export interface Rgba { r: number; g: number; b: number; a: number }

/** What Electron's `setTitleBarOverlay` takes, always as `#rrggbb` (its parser knows no oklch or color-mix). */
export interface TitleBarColors {
  /** the block behind the buttons */
  color: string;
  /** the buttons' lines */
  symbolColor: string;
}

export type Scheme = 'light' | 'dark';

/** The window's report: its colours and the scheme it painted them in (it can be a step ahead of main's). */
export interface TitleBarReport extends TitleBarColors { dark: boolean }

const HEX = /^#[0-9a-f]{6}$/i;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/**
 * `rgb()`/`rgba()` in the comma or the space syntax, or `#rgb`/`#rrggbb`/`#rrggbbaa`: what getComputedStyle and a canvas
 * give back. Anything else (a keyword, oklch) is null; the window turns those into rgba through a canvas first.
 */
export function parseColor(css: string): Rgba | null {
  const s = css.trim().toLowerCase();
  if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(s);
  if (hex) {
    let h = hex[1]!;
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
  }
  const fn = /^rgba?\(([^)]*)\)$/.exec(s);
  if (!fn) return null;
  const parts = fn[1]!.split(/[\s,/]+/).filter(Boolean);
  if (parts.length !== 3 && parts.length !== 4) return null;
  const channel = (p: string) => (p.endsWith('%') ? (parseFloat(p) / 100) * 255 : parseFloat(p));
  const [r, g, b] = parts.slice(0, 3).map(channel) as [number, number, number];
  const a = parts[3] === undefined ? 1 : parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
  if (![r, g, b, a].every(Number.isFinite)) return null;
  return { r: clamp(r, 0, 255), g: clamp(g, 0, 255), b: clamp(b, 0, 255), a: clamp(a, 0, 1) };
}

/** `top` painted over `bottom` (source-over), as the page composites a see-through fill on what is under it. */
export function over(top: Rgba, bottom: Rgba): Rgba {
  const a = top.a + bottom.a * (1 - top.a);
  if (a === 0) return { r: 0, g: 0, b: 0, a: 0 };
  const mix = (t: number, b: number) => (t * top.a + b * bottom.a * (1 - top.a)) / a;
  return { r: mix(top.r, bottom.r), g: mix(top.g, bottom.g), b: mix(top.b, bottom.b), a };
}

/** The layers from the innermost (the element under the corner) outwards, flattened onto an opaque `base`. */
export function flatten(innermostFirst: readonly Rgba[], base: Rgba): Rgba {
  let c: Rgba = { ...base, a: 1 };
  for (let i = innermostFirst.length - 1; i >= 0; i--) c = over(innermostFirst[i]!, c);
  return c;
}

export function toHex(c: Rgba): string {
  const h = (n: number) => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

/** A report from the window, checked: two `#rrggbb` colours and a scheme, or null (main applies nothing else). */
export function readReport(input: unknown): TitleBarReport | null {
  if (!input || typeof input !== 'object') return null;
  const { color, symbolColor, dark } = input as Record<string, unknown>;
  if (typeof color !== 'string' || typeof symbolColor !== 'string' || typeof dark !== 'boolean') return null;
  if (!HEX.test(color) || !HEX.test(symbolColor)) return null;
  return { color: color.toLowerCase(), symbolColor: symbolColor.toLowerCase(), dark };
}

/**
 * The colours last painted in each scheme. Main's `titleBarOverlay()` reads them, so a new window (at launch, or after
 * a hidden one was let go) and a light/dark switch start on the theme's colour rather than a frame of AppuBot's before
 * the window's own report arrives. Kept in a file beside the window's state (`serialise`/`restore`).
 */
const remembered: Partial<Record<Scheme, TitleBarColors>> = {};

export function rememberTitleBar(scheme: Scheme, colors: TitleBarColors): boolean {
  const was = remembered[scheme];
  if (was && was.color === colors.color && was.symbolColor === colors.symbolColor) return false;
  remembered[scheme] = { color: colors.color, symbolColor: colors.symbolColor };
  return true;
}

export function recallTitleBar(scheme: Scheme): TitleBarColors | undefined {
  const c = remembered[scheme];
  return c ? { ...c } : undefined;
}

export function serialiseTitleBar(): string { return JSON.stringify(remembered); }

/** A saved file's colours, each checked; a broken file restores nothing. */
export function restoreTitleBar(json: string): void {
  let saved: unknown;
  try { saved = JSON.parse(json); } catch { return; }
  if (!saved || typeof saved !== 'object') return;
  for (const scheme of ['light', 'dark'] as const) {
    const c = readReport({ ...(saved as Record<string, object>)[scheme], dark: scheme === 'dark' });
    if (c) remembered[scheme] = { color: c.color, symbolColor: c.symbolColor };
  }
}

/** Tests only: forget both schemes. */
export function forgetTitleBar(): void { delete remembered.light; delete remembered.dark; }

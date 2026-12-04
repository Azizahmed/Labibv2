/**
 * The window's side of the window buttons' colours (see `./colors.ts`): it reads the colour painted under the buttons'
 * corner and the ink, and tells main each time they change. It reads the page rather than a table of themes because
 * the corner is not always the page: in Arabic the sidebar sits under the buttons, the side panel can, a tinted
 * background or the Labib theme changes every tone, and a dialog dims it all. Whatever the CSS paints there is what the
 * buttons sit on, so a new theme or look needs nothing here.
 */
import { flatten, parseColor, toHex, type Rgba, type TitleBarReport } from './colors';

/** How far inside the buttons' block it is read (the block is 64px tall and over 90 wide), clear of an edge's hairline. */
const INSET = 12;

/** The page's strip beside the buttons (navigator.windowControlsOverlay's title bar area): all but the block. */
export interface TitlebarArea { x: number; width: number }

/**
 * Where across the window the block is read: just inside its inner edge, the side that meets the page's strip. The block
 * is on the right, or on the left where the system itself reads right to left (Chromium mirrors it there; the app's
 * Arabic doesn't move it). The inner edge, because in Arabic the block spans the rail and the chats panel's top, and the
 * rail paints the panel's tone under it (rail.css) while the rail's own edge is at the window's.
 */
export function blockX(width: number, area: TitlebarArea | null | undefined): number | null {
  if (area && area.width > 0 && area.width < width) {
    return area.x > 0 ? area.x - INSET : area.x + area.width + INSET;
  }
  return width > INSET ? width - INSET : null;
}

/** What the reading needs from the page, so Node can test it with plain objects. */
export interface CornerPage<E> {
  width: number;
  area?: TitlebarArea | null;
  /** the element painted at a point (document.elementFromPoint) */
  elementAt(x: number, y: number): E | null;
  parentOf(el: E): E | null;
  backgroundOf(el: E): string;
  /** the text ink (`--ab-fg`), as the CSS resolves it */
  ink: string;
  dark: boolean;
  /** any CSS colour as rgba (the window draws it on a canvas); null when it isn't one */
  toRgba(css: string): Rgba | null;
}

/**
 * Where nothing on the page is opaque the window's own background shows: main's `themeBackground()`, AppuBot's page
 * tone (@appubot/theme `light.bg` / `dark.bg`).
 */
const WINDOW_BG: Record<'light' | 'dark', Rgba> = {
  light: { r: 0xfd, g: 0xfd, b: 0xfd, a: 1 },
  dark: { r: 0x12, g: 0x12, b: 0x12, a: 1 },
};

/** The buttons' colours for the page as it is now: the block's composited background, and the ink over it. */
export function cornerColors<E>(page: CornerPage<E>): TitleBarReport | null {
  const x = blockX(page.width, page.area);
  if (x === null) return null;
  const layers: Rgba[] = [];
  for (let el = page.elementAt(x, INSET); el; el = page.parentOf(el)) {
    const c = page.toRgba(page.backgroundOf(el));
    if (!c || c.a === 0) continue;
    layers.push(c);
    if (c.a >= 1) break;
  }
  const bg = flatten(layers, WINDOW_BG[page.dark ? 'dark' : 'light']);
  const ink = page.toRgba(page.ink);
  const symbol = ink && ink.a > 0 ? flatten([ink], bg) : page.dark ? { r: 255, g: 255, b: 255, a: 1 } : { r: 0, g: 0, b: 0, a: 1 };
  return { color: toHex(bg), symbolColor: toHex(symbol), dark: page.dark };
}

/** Any CSS colour as rgba: the forms main can read are parsed, the rest (oklch, color-mix…) drawn on a 1×1 canvas. */
function canvasRgba(): (css: string) => Rgba | null {
  let ctx: CanvasRenderingContext2D | null | undefined;
  const cache = new Map<string, Rgba | null>();
  return (css) => {
    const known = cache.get(css);
    if (known !== undefined || cache.has(css)) return known ?? null;
    let c = parseColor(css);
    if (!c) {
      if (ctx === undefined) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 1;
        ctx = canvas.getContext('2d', { willReadFrequently: true });
      }
      if (ctx) {
        // a value the canvas refuses leaves fillStyle as it was: two different sentinels tell it apart
        ctx.fillStyle = '#000';
        ctx.fillStyle = css;
        const first = String(ctx.fillStyle);
        ctx.fillStyle = '#fff';
        ctx.fillStyle = css;
        if (first === String(ctx.fillStyle)) {
          ctx.clearRect(0, 0, 1, 1);
          ctx.fillRect(0, 0, 1, 1);
          const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
          c = { r: r!, g: g!, b: b!, a: a! / 255 };
        }
      }
    }
    if (cache.size > 200) cache.clear();
    cache.set(css, c);
    return c;
  };
}

/** The page now, read from the document. */
function readPage(toRgba: (css: string) => Rgba | null): TitleBarReport | null {
  const html = document.documentElement;
  const root = getComputedStyle(html);
  const overlay = (navigator as { windowControlsOverlay?: { visible: boolean; getTitlebarAreaRect(): DOMRect } }).windowControlsOverlay;
  return cornerColors<Element>({
    width: window.innerWidth,
    area: overlay?.visible ? overlay.getTitlebarAreaRect() : null,
    elementAt: (x, y) => document.elementFromPoint(x, y),
    parentOf: (el) => el.parentElement,
    backgroundOf: (el) => getComputedStyle(el).backgroundColor,
    ink: root.getPropertyValue('--ab-fg').trim() || root.color,
    dark: html.classList.contains('dark'),
    toRgba,
  });
}

/** How soon after a change the corner is read, and once more after a theme's or a dialog's fade has settled. */
const SOON_MS = 60;
const SETTLED_MS = 400;

/**
 * Reads the corner whenever the page may have changed under it (the theme, the look, the language's side, the side
 * panel, a dialog, a resize) and calls `send` with each new pair of colours. Returns the stop.
 */
export function watchTitleBar(send: (report: TitleBarReport) => void): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => undefined;
  const toRgba = canvasRgba();
  let last = '';
  let soon: ReturnType<typeof setTimeout> | null = null;
  let settled: ReturnType<typeof setTimeout> | null = null;
  const check = () => {
    const r = readPage(toRgba);
    if (!r) return;
    const key = `${r.color}${r.symbolColor}${r.dark}`;
    if (key === last) return;
    last = key;
    send(r);
  };
  const changed = () => {
    if (!soon) soon = setTimeout(() => { soon = null; check(); }, SOON_MS);
    if (settled) clearTimeout(settled);
    settled = setTimeout(() => { settled = null; check(); }, SETTLED_MS);
  };
  // <html> carries the scheme (.dark), the look (data-labib-theme, data-theme), the background and the language's dir;
  // under <body>, what is mounted at the corner (a page, the side panel, a dialog) and its classes
  const watch = new MutationObserver(changed);
  watch.observe(document.documentElement, { attributes: true });
  if (document.body) watch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'data-state'] });
  window.addEventListener('resize', changed);
  // the buttons' block itself can change size (a zoom, the system's scale)
  const overlay = (navigator as { windowControlsOverlay?: EventTarget }).windowControlsOverlay;
  overlay?.addEventListener('geometrychange', changed);
  document.addEventListener('transitionend', changed, true);
  check();
  return () => {
    watch.disconnect();
    window.removeEventListener('resize', changed);
    overlay?.removeEventListener('geometrychange', changed);
    document.removeEventListener('transitionend', changed, true);
    if (soon) clearTimeout(soon);
    if (settled) clearTimeout(settled);
  };
}

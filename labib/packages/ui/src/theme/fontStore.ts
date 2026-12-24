/**
 * Which font family the window draws (Settings › Appearance › Font): Thmanyah Sans by default (`thmanyah`), with
 * Thmanyah Serif, Noto Naskh, IBM Plex and the OS system font selectable beside it. Stored device-locally in
 * localStorage (`labib:font`) and painted as `html[data-labib-font]` so switching is instant, requires no reload,
 * and stays in sync across windows via the `storage` event.
 * The web version has no Thmanyah: a saved Thmanyah choice is drawn in IBM Plex there, and stays saved as it is.
 */
import { useSyncExternalStore } from 'react';
import { DEFAULT_LABIB_FONT, DEFAULT_WEB_LABIB_FONT, LABIB_FONT_IDS, WEB_LABIB_FONT_IDS, isLabibFontId, type LabibFontId } from '@labib/brand';

export const FONT_KEY = 'labib:font';
const URL_SWITCH = 'labib-font';

const WEB = import.meta.env.VITE_APPUBOT_WEB === '1';
/** The fonts this window can draw, in the order they are offered. */
export const FONT_IDS: readonly LabibFontId[] = WEB ? WEB_LABIB_FONT_IDS : LABIB_FONT_IDS;
const DEFAULT_FONT: LabibFontId = WEB ? DEFAULT_WEB_LABIB_FONT : DEFAULT_LABIB_FONT;
const canDraw = (v: unknown): v is LabibFontId => isLabibFontId(v) && FONT_IDS.includes(v);

export interface FontStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** The font to draw: the page's query override, else the saved one, else the default (Thmanyah Sans, or IBM Plex on the web). */
export function readFont(storage: Pick<FontStorage, 'getItem'> | null, search = ''): LabibFontId {
  const asked = new URLSearchParams(search).get(URL_SWITCH);
  if (canDraw(asked)) return asked;
  let saved: string | null = null;
  try { saved = storage?.getItem(FONT_KEY) ?? null; } catch { /* storage unavailable */ }
  return canDraw(saved) ? saved : DEFAULT_FONT;
}

/** Marks the page with its font; `@labib/brand/fonts.css` applies the CSS custom properties. */
export function paintFont(el: { dataset: Record<string, string | undefined> }, id: LabibFontId): void {
  el.dataset.labibFont = id;
}

const storage = (): FontStorage | null => { try { return globalThis.localStorage ?? null; } catch { return null; } };
const search = (): string => (typeof location === 'undefined' ? '' : location.search);
const html = (): HTMLElement | null => (typeof document === 'undefined' ? null : document.documentElement);

let current: LabibFontId = DEFAULT_FONT;
const listeners = new Set<() => void>();
const notify = () => { for (const l of listeners) l(); };

function show(id: LabibFontId): void {
  current = id;
  const el = html();
  if (el) paintFont(el, id);
  notify();
}

let watching = false;
/** Reads the saved font and paints it; keeps this window in step when another window changes it. */
export function applyLabibFont(): LabibFontId {
  show(readFont(storage(), search()));
  if (!watching && typeof window !== 'undefined') {
    watching = true;
    window.addEventListener('storage', (e) => { if (e.key === FONT_KEY) show(readFont(storage(), search())); });
  }
  return current;
}

export const labibFont = {
  get: (): LabibFontId => current,
  /** Switches the font now and remembers it on this device. */
  set(id: LabibFontId): void {
    try { storage()?.setItem(FONT_KEY, id); } catch { /* storage unavailable: this session only */ }
    show(id);
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  },
};

/** The active font family; the component draws again when it changes. */
export function useLabibFont(): LabibFontId {
  return useSyncExternalStore(labibFont.subscribe, labibFont.get, labibFont.get);
}

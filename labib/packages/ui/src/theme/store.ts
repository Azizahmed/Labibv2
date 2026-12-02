/**
 * Which look the window draws (finding #71): the app's own (`default`, as it has always been) or the Labib theme, the
 * owner's brand kit (`@labib/brand` labib-theme.css). It is this device's choice, kept in localStorage like the rest of
 * Settings › Appearance, and set as html[data-labib-theme]: switching is instant, needs no reload, and every window of
 * the app follows (the `storage` event). Light and dark stay the colour scheme's (`.dark`), so both work in each look.
 *
 * `applyLabibTheme()` runs once from the window seam (`@labib/wiring/renderer`) before the first paint, so a window
 * never shows a frame of the other look. `?labib-theme=labib|default` shows one for that page only (the mock preview and
 * screenshots), and saves nothing.
 */
import { useSyncExternalStore } from 'react';
import { DEFAULT_LABIB_THEME, isLabibThemeId, type LabibThemeId } from '@labib/brand';

export const THEME_KEY = 'labib:theme';
const URL_SWITCH = 'labib-theme';

export interface ThemeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** The look to draw: the page's switch, else the saved one, else the default; anything unknown is the default. */
export function readTheme(storage: Pick<ThemeStorage, 'getItem'> | null, search = ''): LabibThemeId {
  const asked = new URLSearchParams(search).get(URL_SWITCH);
  if (isLabibThemeId(asked)) return asked;
  let saved: string | null = null;
  try { saved = storage?.getItem(THEME_KEY) ?? null; } catch { /* storage unavailable */ }
  return isLabibThemeId(saved) ? saved : DEFAULT_LABIB_THEME;
}

/** Marks the page with its look; the CSS does the rest. */
export function paintTheme(el: { dataset: Record<string, string | undefined> }, id: LabibThemeId): void {
  el.dataset.labibTheme = id;
}

const storage = (): ThemeStorage | null => { try { return globalThis.localStorage ?? null; } catch { return null; } };
const search = (): string => (typeof location === 'undefined' ? '' : location.search);
const html = (): HTMLElement | null => (typeof document === 'undefined' ? null : document.documentElement);

let current: LabibThemeId = DEFAULT_LABIB_THEME;
const listeners = new Set<() => void>();
const notify = () => { for (const l of listeners) l(); };

function show(id: LabibThemeId): void {
  current = id;
  const el = html();
  if (el) paintTheme(el, id);
  notify();
}

let watching = false;
/** Reads the saved look and paints it; keeps this window in step when another window changes it. */
export function applyLabibTheme(): LabibThemeId {
  show(readTheme(storage(), search()));
  if (!watching && typeof window !== 'undefined') {
    watching = true;
    window.addEventListener('storage', (e) => { if (e.key === THEME_KEY) show(readTheme(storage(), search())); });
  }
  return current;
}

export const labibTheme = {
  get: (): LabibThemeId => current,
  /** Switches the look now and remembers it on this device. */
  set(id: LabibThemeId): void {
    try { storage()?.setItem(THEME_KEY, id); } catch { /* storage unavailable: this session only */ }
    show(id);
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  },
};

/** The look on screen; the component draws again when it changes. */
export function useLabibTheme(): LabibThemeId {
  return useSyncExternalStore(labibTheme.subscribe, labibTheme.get, labibTheme.get);
}

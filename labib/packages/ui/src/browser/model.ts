/**
 * The Browser tab's rules, apart from React and the DOM: which of the bot's pages the panel shows, when its live page
 * is docked in the panel and when it must be taken out (`web.dock {tabId: null}`), and which `web.dock` call to send
 * so the main process hears only what changed.
 *
 * The live page is a view the main process draws above the window's own HTML, so it covers anything that opens over
 * the panel. It is docked only while nothing can be under it: the panel is on screen with a page area, no dialog or
 * menu overlaps that area, no panel edge is being dragged, and the person hasn't sent the page to its own window.
 */
import type { MethodParams, MethodResult } from '@appubot/protocol';

export type WebTab = MethodResult<'web.tabs'>['tabs'][number];
export type WebSiteGrant = MethodResult<'web.tabs'>['sites'][number];
export type DockBounds = { x: number; y: number; width: number; height: number };
export type DockCall = MethodParams<'web.dock'>;

/**
 * The page the panel shows: the one the person picked while it is still open; otherwise the first the bot is working
 * on (so opening the tab shows what it is doing), otherwise the first.
 */
export function pickTab(tabs: readonly WebTab[], chosen: string | null): string | null {
  if (chosen && tabs.some((t) => t.id === chosen)) return chosen;
  return (tabs.find((t) => t.busy) ?? tabs[0])?.id ?? null;
}

/** What decides whether the live page sits in the panel now. */
export interface DockInputs {
  /** the page on show (`pickTab`) */
  selected: string | null;
  /** pages the person sent to their own window from this panel (they stay there until "Show it here") */
  inWindow: ReadonlySet<string>;
  /** a dialog, a menu or a popover overlaps the page area, or the app's own modal is open */
  covered: boolean;
  /** an edge (the panel's, the sidebar's) is being dragged */
  dragging: boolean;
  /** the page area, in CSS px of the window's page; null while it has no size (not laid out, hidden) */
  bounds: DockBounds | null;
}

/** The page to dock now, or null to take it out of the panel. */
export function dockTarget(i: DockInputs): string | null {
  if (!i.selected || i.covered || i.dragging || !i.bounds) return null;
  if (i.bounds.width < 1 || i.bounds.height < 1) return null;
  if (i.inWindow.has(i.selected)) return null;
  return i.selected;
}

/** The page area's rect as `web.dock` bounds: whole CSS px, never negative (the main process scales them by its zoom). */
export function boundsOf(r: { left: number; top: number; width: number; height: number }): DockBounds | null {
  const x = Math.round(r.left);
  const y = Math.round(r.top);
  const width = Math.round(r.left + r.width) - x;
  const height = Math.round(r.top + r.height) - y;
  if (width < 1 || height < 1) return null;
  return { x: Math.max(0, x), y: Math.max(0, y), width, height };
}

const sameBounds = (a: DockBounds | undefined, b: DockBounds | undefined): boolean =>
  a === b || (!!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height);

/**
 * The `web.dock` call that moves the main process from what it was last told (`last`, null: nothing yet) to `target`
 * at `bounds`, or null when there is nothing to say. Taking a page out is said once; a page already docked hears only
 * new bounds.
 */
export function nextDock(last: DockCall | null, target: string | null, bounds: DockBounds | null, radius: number): DockCall | null {
  if (target === null || !bounds) {
    if (last === null || last.tabId === null) return null;
    return { tabId: null };
  }
  if (last && last.tabId === target && sameBounds(last.bounds, bounds) && last.radius === radius) return null;
  return { tabId: target, bounds, radius };
}

/** What the panel keeps of the person's own choices, beside what the bot's pages are. */
export interface BrowserChoice {
  chosen: string | null;
  inWindow: ReadonlySet<string>;
}

/** After a `web.tabs` reply: forget choices about pages that closed. */
export function prune(c: BrowserChoice, tabs: readonly WebTab[]): BrowserChoice {
  const open = new Set(tabs.map((t) => t.id));
  const chosen = c.chosen && open.has(c.chosen) ? c.chosen : null;
  const inWindow = [...c.inWindow].filter((id) => open.has(id));
  if (chosen === c.chosen && inWindow.length === c.inWindow.size) return c;
  return { chosen, inWindow: new Set(inWindow) };
}

/** "Open in its own window": the page leaves the panel and stays out of it. */
export const sendToWindow = (c: BrowserChoice, tabId: string): BrowserChoice =>
  ({ chosen: tabId, inWindow: new Set([...c.inWindow, tabId]) });

/** "Show it here": the page comes back into the panel. */
export function bringBack(c: BrowserChoice, tabId: string): BrowserChoice {
  const inWindow = new Set(c.inWindow);
  inWindow.delete(tabId);
  return { chosen: tabId, inWindow };
}

/** A site as a person reads it: its host, without the scheme or a leading `www.` (`https://www.example.com` → `example.com`). */
export function siteLabel(siteOrUrl: string): string {
  try {
    const host = new URL(siteOrUrl).host;
    return host.replace(/^www\./, '') || siteOrUrl;
  } catch {
    return siteOrUrl;
  }
}

/** An address as a person reads it: its Arabic (or any) letters shown, not percent-encoded, as a browser's own bar does. */
export function displayUrl(url: string): string {
  try {
    return decodeURI(url);
  } catch {
    return url;
  }
}

/** A page's name for its tab: its title, else its site, else its address. */
export const tabLabel = (t: Pick<WebTab, 'title' | 'url'>): string => t.title.trim() || siteLabel(t.url) || t.url;

/** The selectors of what opens over the window: the app's dialogs, menus and popovers, and Radix's floating parts. */
export const OVERLAY_SELECTOR = '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[data-radix-popper-content-wrapper]';

/** Whether two rects overlap (an overlay over the page area). */
export const overlaps = (a: DockBounds, b: { left: number; top: number; right: number; bottom: number }): boolean =>
  b.right > a.x && b.left < a.x + a.width && b.bottom > a.y && b.top < a.y + a.height;

/**
 * Main BrowserWindow: hidden-inset title bar on macOS, the system's window buttons over the page elsewhere (Window
 * Controls Overlay), hide-on-close (menu bar / tray app), dev/prod renderer URL.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BrowserWindow, app, nativeTheme, screen, shell, type TitleBarOverlayOptions } from 'electron';
import type { Settings } from '@appubot/protocol';
import { dark, light, paletteOf } from '@appubot/theme';
// LABIB: the window buttons on the colour the window paints under them (the theme's, Arabic's sidebar)
import { recallTitleBar } from '@labib/ui/titleBarColors';
import { MIN_WINDOW_SIZE, openingBounds, parseWindowState, type WindowState } from './windowBounds';

let win: BrowserWindow | null = null;
let quitting = false;

// LABIB: less Chromium memory (renderer and GPU) while resting
/** How long a hidden main window stays warm in RAM before its renderer is destroyed and recreated on next show. */
export const HIDE_SUSPEND_MS = 2 * 60_000;

let suspendTimer: ReturnType<typeof setTimeout> | null = null;
let canSuspendCheck: (() => boolean) | null = null;
let beforeSuspendHook: ((w: BrowserWindow) => void) | null = null;
const windowCreatedListeners = new Set<(w: BrowserWindow) => void>();

function cancelSuspend(): void {
  if (suspendTimer) clearTimeout(suspendTimer);
  suspendTimer = null;
}

function armSuspend(w: BrowserWindow): void {
  cancelSuspend();
  if (isHeadless() || isQuitting() || w.isDestroyed()) return;
  suspendTimer = setTimeout(() => {
    suspendTimer = null;
    if (win !== w || w.isDestroyed() || w.isVisible() || isHeadless() || isQuitting()) return;
    if (w.webContents.isCurrentlyAudible?.()) {
      armSuspend(w);
      return;
    }
    if (canSuspendCheck) {
      let allowed = false;
      try { allowed = canSuspendCheck(); } catch { allowed = false; }
      if (!allowed) {
        armSuspend(w);
        return;
      }
    }
    if (shownOnce.has(w)) saveWindowState(w);
    beforeSuspendHook?.(w);
    if (win !== w || w.isDestroyed() || w.isVisible() || isHeadless() || isQuitting()) return;
    w.destroy();
  }, HIDE_SUSPEND_MS);
  suspendTimer.unref?.();
}

/** Gate on destroying a hidden window (e.g. active voice/dictation or open quit prompt): false defers and retries. */
export function onCanSuspend(fn: (() => boolean) | null): void { canSuspendCheck = fn; }
/** Runs right before a hidden window is destroyed to release its renderer process. */
export function onBeforeSuspend(fn: ((w: BrowserWindow) => void) | null): void { beforeSuspendHook = fn; }
/** Runs on every created main window (immediately if one already exists, and on each recreation after suspend). */
export function onWindowCreated(fn: (w: BrowserWindow) => void): () => void {
  windowCreatedListeners.add(fn);
  const existing = mainWindow();
  if (existing) fn(existing);
  return () => { windowCreatedListeners.delete(fn); };
}

/** Permanent: only once a quit is confirmed (or the system is logging out); until then close just hides. */
// LABIB: less Chromium memory (renderer and GPU) while resting
export function markQuitting(): void { quitting = true; cancelSuspend(); }
/** An update's install that didn't quit AppuBot after all (appUpdater.ts): closing the window hides it again, quitting asks. */
export function unmarkQuitting(): void {
  quitting = false;
  const w = mainWindow();
  if (w && !w.isVisible() && !isHeadless()) armSuspend(w);
}
export function isQuitting(): boolean { return quitting; }
/** Dev harness (APPUBOT_DEV_CAPTURE): the window stays invisible and click-through. */
export const isHeadless = (): boolean => !app.isPackaged && !!process.env.APPUBOT_DEV_CAPTURE;
export function mainWindow(): BrowserWindow | null { return win && !win.isDestroyed() ? win : null; }
/** what wants to hear of each main window as it is made (electron/windowGlass.ts: its focus and full screen) */
const windowWatchers = new Set<(w: BrowserWindow) => void>();
export function onMainWindow(fn: (w: BrowserWindow) => void): void { windowWatchers.add(fn); }
/** LABIB: this computer's settings (`followSettings`), so a window opens on its theme's page colour, not the default's */
let settings: (() => Settings) | null = null;
/** LABIB: light, dark or the system's as saved, before the first window is made: a dark system flashed dark under a light app. */
export function followSettings(get: () => Settings): void {
  settings = get;
  nativeTheme.themeSource = get().theme;
}
export const themeBackground = (): string => {
  const p = paletteOf(settings?.().palette, settings?.().customThemes);
  return (nativeTheme.shouldUseDarkColors ? p.dark : p.light).page;
};
/**
 * The window's top strip (the sidebar's and the chat header's, px at 100%): Windows' and Linux's window buttons are
 * centred in it (macOS's traffic lights sit higher, in the corner). 64,
 * so the chat header's 40px capsule keeps 12px above it, as much as it keeps from the window's sides (at 56 it sat
 * 8px under the top edge). The renderer's strips are `h-16`: change them together.
 */
const TOP_STRIP = 64;
/**
 * The system's minimize / maximize / close over the page's top-right corner, as tall as the chat header, on the
 * header's own colour. LABIB: no Labib window asks for them any more (the renderer draws its own, @labib/ui
 * windowButtons, at the end side, and keeps that corner clear with --wco-end); kept for ipc.ts's colour sync.
 */
export const titleBarOverlay = (): TitleBarOverlayOptions => {
  const d = nativeTheme.shouldUseDarkColors;
  // LABIB: the colours the window last reported for this scheme (@labib/wiring/main `syncTitleBar`), so a new window
  // and a light/dark switch start on them rather than on AppuBot's palette until the window's next report
  return { color: d ? dark.bg : light.surface, symbolColor: d ? dark.fg : light.fg, ...recallTitleBar(d ? 'dark' : 'light'), height: TOP_STRIP };
};
/** The app icon as a file (Linux windows and the Windows/Linux tray draw it; macOS uses the bundle's). */
export const appIconPath = (): string =>
  app.isPackaged ? join(process.resourcesPath, 'icon.png') : join(app.getAppPath(), 'resources', 'icon.png');
/**
 * The owner token (`keepOutOfBrowser`): no link with it on goes to the system browser (its history, sync and extensions
 * would keep it), whichever window or call asks. `browserMayOpen` is every external opener's check.
 */
let ownerSecret: string | null = null;
export function keepOutOfBrowser(secret: string): void { ownerSecret = secret; }
export function browserMayOpen(url: string): boolean {
  return !ownerSecret || !url.includes(ownerSecret);
}

/** Closing the window only hides it: the first time on Windows and Linux, a notification says AppuBot is still there. */
let onHidden: (() => void) | null = null;
export function onFirstHide(fn: () => void): void { onHidden = fn; }

/**
 * The window's size: Chromium's own 100%. Actual Size (⌘0) comes back here (menu.ts); ⌘+/⌘− step from it. Until
 * 2026-11-17 it opened one ⌘+ step up (level 0.5, ~110%), and Chromium keeps a zoom per origin across launches, so a
 * window still on that old default is put back to 100% once (`settleZoom`); a zoom the person picks afterwards stays.
 */
export const DEFAULT_ZOOM_LEVEL = 0;
const OLD_DEFAULT_ZOOM_LEVEL = 0.5;
export function resetZoom(): void { mainWindow()?.webContents.setZoomLevel(DEFAULT_ZOOM_LEVEL); }

/** Once per install (a marker beside Chromium's own saved zoom): the old default, which nobody picked, becomes 100%. */
function settleZoom(w: BrowserWindow): void {
  const marker = join(app.getPath('userData'), 'zoom-100');
  if (existsSync(marker)) return;
  if (Math.abs(w.webContents.getZoomLevel() - OLD_DEFAULT_ZOOM_LEVEL) < 0.01) w.webContents.setZoomLevel(DEFAULT_ZOOM_LEVEL);
  try { writeFileSync(marker, ''); } catch { /* looked at again at the next launch */ }
}

/**
 * Where the window was left (its own bounds and whether it was maximized), kept beside Chromium's own state. It opens
 * there again; the first time at a fixed size in the middle of the screen in use, never filling it (windowBounds.ts).
 * The dev harness's invisible windows keep nothing.
 */
const windowStateFile = (): string => join(app.getPath('userData'), 'window-state.json');
function readWindowState(): WindowState | null {
  try { return parseWindowState(JSON.parse(readFileSync(windowStateFile(), 'utf8'))); } catch { return null; }
}
let saveTimer: ReturnType<typeof setTimeout> | null = null;
function saveWindowState(w: BrowserWindow): void {
  // LABIB: less Chromium memory (renderer and GPU) while resting
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  if (isHeadless() || w.isDestroyed() || w.isMinimized() || w.isFullScreen()) return;
  try { writeFileSync(windowStateFile(), JSON.stringify({ bounds: w.getNormalBounds(), maximized: w.isMaximized() })); } catch { /* kept at the next change */ }
}
function saveWindowStateSoon(w: BrowserWindow): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { saveTimer = null; saveWindowState(w); }, 400);
}
/** a window left maximized is maximized again the first time it shows */
let startMaximized = false;

export function createMainWindow(opts: { hidden?: boolean } = {}): BrowserWindow {
  const existing = mainWindow();
  if (existing) return existing;
  const here = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const opening = openingBounds(readWindowState(), screen.getAllDisplays().map((d) => d.workArea), here);
  startMaximized = opening.maximized;
  // LABIB: less Chromium memory (renderer and GPU) while resting
  const w = new BrowserWindow({
    ...opening.bounds,
    minWidth: MIN_WINDOW_SIZE.width,
    minHeight: MIN_WINDOW_SIZE.height,
    show: false,
    title: 'Labib',
    ...(process.platform === 'darwin'
      ? {
        titleBarStyle: 'hiddenInset' as const,
        // tight in the window's corner, where the reference keeps them (16pt in, 15pt down to the close button's edge): above
        // the middle of the sidebar's search and + circles, and centred in the computer viewer's 44px full size row
        trafficLightPosition: { x: 16, y: 15 },
        // macOS glass: the system's sidebar material behind the page, which shows it round its frame while its
        // translucent sidebar is on (index.css, tokens.css), with Liquid Glass over it on macOS 26 (windowGlass.ts)
        vibrancy: 'sidebar' as const, visualEffectState: 'followWindow' as const, backgroundColor: '#00000000',
      }
      : {
        // LABIB: no system buttons (titleBarOverlay): Chromium puts those on the right whatever the language, and in
        // Arabic they belong on the left. The window draws its own at the top strip's inline end (@labib/ui
        // windowButtons, mounted in App.tsx), which follow the language at once.
        titleBarStyle: 'hidden' as const,
        autoHideMenuBar: true,
        backgroundColor: themeBackground(),
        ...(process.platform === 'linux' ? { icon: appIconPath() } : {}),
        // LABIB: a development run on Windows (electron.exe) wears Labib's .ico; the installed Labib.exe carries it already
        ...(process.platform === 'win32' && !app.isPackaged ? { icon: join(app.getAppPath(), 'resources', 'icon.ico') } : {}),
      }),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });
  // LABIB: less Chromium memory (renderer and GPU) while resting
  win = w;
  for (const fn of windowWatchers) fn(w);
  // Dev harness (APPUBOT_DEV_CAPTURE): keep test instances invisible and click-through so nobody types into them
  // by mistake; capturePage still renders the page.
  const headless = isHeadless();
  // LABIB: less Chromium memory (renderer and GPU) while resting
  w.once('ready-to-show', () => {
    if (win !== w || w.isDestroyed()) return;
    if (headless) { w.setOpacity(0); w.setIgnoreMouseEvents(true); w.showInactive(); }
    else if (!opts.hidden && !shownOnce.has(w)) { shownOnce.add(w); if (startMaximized) w.maximize(); w.show(); }
  });
  for (const change of ['resize', 'move', 'maximize', 'unmaximize'] as const) {
    // LABIB: less Chromium memory (renderer and GPU) while resting
    w.on(change as 'resize', () => { if (win === w && shownOnce.has(w)) saveWindowStateSoon(w); });
  }
  w.on('hide', () => { if (win === w) armSuspend(w); });
  w.on('show', () => { if (win === w) cancelSuspend(); });
  w.on('close', (e) => {
    if (win === w && shownOnce.has(w)) saveWindowState(w);
    if (quitting) return;
    e.preventDefault();
    // LABIB: less Chromium memory (renderer and GPU) while resting
    w.hide();
    if (process.platform !== 'darwin' && onHidden) { const fn = onHidden; onHidden = null; fn(); }
  });
  // LABIB: less Chromium memory (renderer and GPU) while resting
  w.on('closed', () => {
    if (win === w) {
      cancelSuspend();
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
      win = null;
    }
  });
  // Chromium keeps a zoom across launches (per origin): one left on the old ~110% default goes to 100%, once
  // LABIB: less Chromium memory (renderer and GPU) while resting
  w.webContents.once('did-finish-load', () => { if (win === w && !w.isDestroyed()) settleZoom(w); });
  // external links open in the browser, never in-app
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:|^mailto:/.test(url) && browserMayOpen(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  // LABIB: less Chromium memory (renderer and GPU) while resting
  w.webContents.on('will-navigate', (e, url) => {
    if (url !== w.webContents.getURL()) {
      e.preventDefault();
      if (/^https?:/.test(url) && browserMayOpen(url)) void shell.openExternal(url);
    }
  });
  // LABIB: less Chromium memory (renderer and GPU) while resting
  for (const fn of windowCreatedListeners) fn(w);
  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl) void w.loadURL(devUrl);
  else void w.loadFile(join(__dirname, '../renderer/index.html'));
  if (opts.hidden && !headless) armSuspend(w);
  return w;
}

const shownOnce = new WeakSet<BrowserWindow>();

export function showMainWindow(): BrowserWindow {
  const w = createMainWindow();
  if (isHeadless()) return w;
  // LABIB: less Chromium memory (renderer and GPU) while resting
  cancelSuspend();
  if (w.isMinimized()) w.restore();
  // a window started hidden (at login) that was left maximized is maximized the first time it shows, like one opened by hand
  if (!w.isVisible() && !shownOnce.has(w) && startMaximized) w.maximize();
  shownOnce.add(w);
  w.show();
  // in front of whatever app the user (or a bot) was in: a window's own focus() doesn't activate the app on macOS
  if (process.platform === 'darwin') app.focus({ steal: true });
  w.focus();
  return w;
}

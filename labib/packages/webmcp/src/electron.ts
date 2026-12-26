/**
 * The browser tabs of WebMCP, in Electron's main process (the desktop app; `@labib/wiring/main` makes it). Pages open
 * silently in the background in Labib's own browser session (`persist:labib-web`: what the user signs in to there stays
 * signed in, apart from the app's own session and from their usual browser), so agent web research never pops up
 * windows on the user's screen or taskbar.
 *
 * A tab's page is a `WebContentsView`. It lives in a hidden window of its own (a `BaseWindow` with `show: false` and
 * `skipTaskbar: true`, muted and with popups/downloads suppressed while hidden), or the Browser tab of a bot's panel
 * lays it over the main window (`dock`): the same view moves from one window to the other, so the page stays alive and
 * is never loaded again. One page is docked at a time; taken out of the panel it stays alive in its hidden window, and
 * `nav(…, 'window')` shows it in its own window only when the user explicitly asks.
 *
 * A page runs with contextIsolation and the sandbox on, no Node, the Blink feature `WebMCP` on (Chromium's own
 * `document.modelContext`), and a preload (./page.ts) that gives the page the explainer's `navigator.modelContext` and
 * reports its tools on the page's own IPC channels. Only http(s) pages load; other schemes are refused. The site asks
 * for no device (camera, microphone, location, notifications…) a bot could use: those are refused too.
 *
 * The page tools read and act on a page from an isolated world of its main frame (`executeJavaScriptInIsolatedWorld`,
 * ./outline.ts), which the page's scripts can't reach. A click is a real mouse event at the element's centre and typing
 * is `insertText`, both through `sendInputEvent`/`insertText` on the page's own webContents, docked or not (./act.ts).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { BaseWindow, WebContentsView, app, session, type BrowserWindow, type Session, type WebContents } from 'electron';
import type { CallOutcome, TabInfo, WebBounds, WebBrowser } from './host';
import { siteOf } from './permissions';
import { redactUrl } from './redact';
import { runAction, type PageDriver } from './act';
import { PAGE_TOOLS_WORLD, pageToolsCode, type PageOp, type PageRead } from './outline';
import { CALL_CHANNEL, CHANNEL, INTERACT_CHANNEL, preloadSource } from './page';
import { readTools, type PageTool } from './registry';
import { needsYouTitle, windowTitle, type WebLang } from './strings';

export const WEB_PARTITION = 'persist:labib-web';
/** how long a call may run before it is given up (the user's part does not count: `USER_MS`) */
export const CALL_MS = 2 * 60_000;
/** how long a call waits once the page asked for the user */
export const USER_MS = 10 * 60_000;
/** after the page loads, how long to wait for WebMCP tools when the page registers some */
const SETTLE_MS = 800;
/** …and how long to wait when a page has registered no tools yet (most normal sites offer none) */
const EMPTY_TOOLS_WAIT_MS = 350;
/** …and how long the tools list must stay the same to be taken as done */
const QUIET_MS = 200;
/** the most one page-tools step may take in the page */
const PAGE_STEP_MS = 10_000;
/** how long an action waits for the load it set off */
const LOAD_MS = 10_000;
/** the most `web_open` waits for a page's load to end before the page is read as it is */
const OPEN_MS = 10_000;
/** once DOMContentLoaded (`dom-ready`) fires, how much longer to wait for slow ads/subresources before proceeding */
const DOM_GRACE_MS = 800;
/** the permissions a page may have without asking the user (none of them reaches a device or the user's data) */
const ALLOWED_PERMISSIONS = new Set(['clipboard-sanitized-write', 'fullscreen', 'pointerLock']);
/** viewport size for background tabs (used whenever an unshown window has no content size yet) */
const DEFAULT_WIDTH = 1180;
const DEFAULT_HEIGHT = 840;

export interface ElectronBrowserOptions {
  /** Labib's data folder: the preload is written to `<dataDir>/webmcp/preload.js` */
  dataDir: string;
  lang: () => WebLang;
  log?: (level: 'info' | 'warn', msg: string) => void;
  partition?: string;
  /** the app's main window, where the Browser tab lays a page (`dock`); absent or null: pages stay in their own windows */
  mainWindow?: () => BrowserWindow | null | Promise<BrowserWindow | null>;
  /** Labib is quitting: a page's window closes without asking its page (holding it back would stop the quit) */
  isQuitting?: () => boolean;
}

interface Pending {
  resolve: (o: CallOutcome) => void;
  timer: ReturnType<typeof setTimeout>;
  waited: boolean;
}

interface Tab {
  id: string;
  /** its own small window, hidden while the page is docked in the main window */
  own: BaseWindow;
  /** the page: in `own`, or over the main window while docked */
  view: WebContentsView;
  wc: WebContents;
  /** the page or its window is gone */
  closed: boolean;
  label?: string;
  tools: PageTool[];
  native: boolean;
  /** preload reported ready on the current document */
  ready: boolean;
  /** bumped on every report, so `open` knows the list moved */
  reports: number;
  lastReport: number;
  pending: Map<string, Pending>;
  /** tools of the page waiting for the user now */
  waitingForUser: number;
  /** what the site answered for the page's document, once known */
  status?: number;
  /** bumped when the page starts going to another document (the page tools wait for it to load) */
  navs: number;
}

const isWeb = (url: string): boolean => siteOf(url) !== undefined;

export function createElectronBrowser(o: ElectronBrowserOptions): WebBrowser {
  const tabs = new Map<string, Tab>();
  let next = 1;
  let preloadPath: string | undefined;
  let ses: Session | undefined;
  const log = o.log ?? (() => undefined);
  /** the page laid over the main window now, and that window */
  let docked: { tab: Tab; host: BrowserWindow } | null = null;
  const listeners: ((tabId: string) => void)[] = [];
  const notify = (t: Tab) => { for (const fn of listeners) fn(t.id); };

  const preload = (): string => {
    if (preloadPath) return preloadPath;
    const dir = join(o.dataDir, 'webmcp');
    mkdirSync(dir, { recursive: true });
    const file = join(dir, 'preload.js');
    // written on every start: it is this version's
    writeFileSync(file, preloadSource());
    return (preloadPath = file);
  };

  const theSession = (): Session => {
    if (ses) return ses;
    ses = session.fromPartition(o.partition ?? WEB_PARTITION);
    ses.setPermissionRequestHandler((_wc, permission, done) => done(ALLOWED_PERMISSIONS.has(permission)));
    ses.setPermissionCheckHandler((_wc, permission) => ALLOWED_PERMISSIONS.has(permission));
    // a background research page must never pop up a native Save As dialog
    ses.on('will-download', (_e, item, wc) => {
      const t = [...tabs.values()].find((x) => x.wc === wc);
      if (t && !isShown(t)) item.cancel();
    });
    return ses;
  };

  /** whether the user is actively viewing the page (docked in the Browser tab, or shown in its own window) */
  const isShown = (t: Tab): boolean => !t.closed && (docked?.tab === t || (!t.own.isDestroyed() && t.own.isVisible()));
  /** mute hidden background tabs so autoplaying media/ads never leak audio while an agent researches */
  const syncAudio = (t: Tab) => {
    if (!t.closed && !t.wc.isDestroyed()) t.wc.setAudioMuted(!isShown(t));
  };
  const showOwn = (t: Tab) => {
    if (t.own.isDestroyed()) return;
    t.own.setSkipTaskbar(false);
    if (t.own.isMinimized()) t.own.restore();
    t.own.show();
    t.own.focus();
    syncAudio(t);
  };

  const titleOf = (t: Tab): string => {
    const base = windowTitle(o.lang(), t.wc.isDestroyed() ? '' : t.wc.getTitle(), t.label);
    return t.waitingForUser > 0 ? needsYouTitle(o.lang(), base) : base;
  };
  const retitle = (t: Tab) => { if (!t.own.isDestroyed()) t.own.setTitle(titleOf(t)); };
  /** the window the page is in now: the main window while docked, else its own */
  const frameOf = (t: Tab): BaseWindow => (docked?.tab === t && !docked.host.isDestroyed() ? docked.host : t.own);
  const unflash = (t: Tab) => {
    for (const w of [t.own, docked?.tab === t ? docked.host : null]) if (w && !w.isDestroyed()) w.flashFrame(false);
  };
  /** the page fills its own window (unless it is docked), keeping a full viewport even before the window is ever shown */
  const fit = (t: Tab) => {
    if (t.own.isDestroyed() || docked?.tab === t) return;
    const [w = 0, h = 0] = t.own.getContentSize();
    t.view.setBounds({ x: 0, y: 0, width: w > 0 ? w : DEFAULT_WIDTH, height: h > 0 ? h : DEFAULT_HEIGHT });
  };

  const finishAll = (t: Tab, outcome: (waited: boolean) => CallOutcome) => {
    for (const [id, p] of t.pending) {
      clearTimeout(p.timer);
      t.pending.delete(id);
      p.resolve(outcome(p.waited));
    }
  };

  const webPreferences = () => ({
    session: theSession(),
    preload: preload(),
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    nodeIntegrationInSubFrames: false,
    webviewTag: false,
    // Chromium's own WebMCP (document.modelContext): off by default in Electron 44
    enableBlinkFeatures: 'WebMCP',
    spellcheck: true,
    // a page out of sight (its window hidden while the panel shows another) still answers the bot's calls at once
    backgroundThrottling: false,
  });

  /** a page may only go to http(s) addresses; popups are suppressed while the tab runs hidden in the background */
  const guard = (wc: WebContents, canPopup: () => boolean) => {
    wc.on('will-navigate', (e) => { if (!isWeb(e.url)) e.preventDefault(); });
    wc.on('will-redirect', (e) => { if (!isWeb(e.url)) e.preventDefault(); });
    wc.setWindowOpenHandler(({ url }) => {
      if (!isWeb(url) || !canPopup()) return { action: 'deny' };
      // a sign-in popup needs its opener: it opens as a window of the same session and rules, not as a tab of the bot's
      return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: webPreferences() } };
    });
    wc.on('did-create-window', (child) => guard(child.webContents, canPopup));
  };

  /** the page leaves the panel: back into its own window, hidden unless `show` */
  function undock(show: boolean): void {
    const d = docked;
    if (!d) return;
    docked = null;
    d.host.removeListener('closed', hostClosed);
    const hadFocus = !d.tab.wc.isDestroyed() && d.tab.wc.isFocused();
    if (!d.host.isDestroyed()) {
      try { d.host.contentView.removeChildView(d.tab.view); } catch { /* the window is going */ }
      if (hadFocus) d.host.webContents.focus();
    }
    if (d.tab.closed || d.tab.own.isDestroyed()) return;
    d.tab.view.setBorderRadius(0);
    d.tab.own.contentView.addChildView(d.tab.view);
    fit(d.tab);
    if (show) showOwn(d.tab);
    else syncAudio(d.tab);
    notify(d.tab);
  }
  /** the main window went (closed, or let go while hidden): its page goes back to its own hidden window */
  const hostClosed = () => undock(false);

  /** the tab is gone (its page closed, or its window): every part of it goes, and its running calls end */
  function finish(t: Tab): void {
    if (t.closed) return;
    t.closed = true;
    if (docked?.tab === t) {
      const host = docked.host;
      docked = null;
      host.removeListener('closed', hostClosed);
      if (!host.isDestroyed()) try { host.contentView.removeChildView(t.view); } catch { /* the window is going */ }
    }
    tabs.delete(t.id);
    finishAll(t, (waited) => ({ ok: false, text: 'The window was closed (by the user, or the bot) before the tool answered.', waitedForUser: waited }));
    if (!t.own.isDestroyed()) t.own.destroy();
    if (!t.wc.isDestroyed()) t.wc.close();
    notify(t);
  }

  function newTab(label: string | undefined): Tab {
    const own = new BaseWindow({ width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT, show: false, skipTaskbar: true, autoHideMenuBar: true, title: windowTitle(o.lang(), '', label) });
    const view = new WebContentsView({ webPreferences: webPreferences() });
    const wc = view.webContents;
    const t: Tab = { id: String(next++), own, view, wc, closed: false, ...(label ? { label } : {}), tools: [], native: false, ready: false, reports: 0, lastReport: 0, pending: new Map(), waitingForUser: 0, navs: 0 };
    wc.setAudioMuted(true);
    own.contentView.addChildView(view);
    fit(t);
    own.on('resize', () => fit(t));
    own.on('show', () => syncAudio(t));
    own.on('hide', () => syncAudio(t));
    guard(wc, () => isShown(t));
    wc.on('page-title-updated', (e) => { e.preventDefault(); retitle(t); notify(t); });
    // the Browser tab's address bar: what loads, where it is, whether it can go back
    wc.on('did-start-loading', () => notify(t));
    wc.on('did-stop-loading', () => notify(t));
    // what the site answered for the page's document (a 403 is a refusal, not a page to read)
    wc.on('did-navigate', (_e, _url, code) => { t.status = typeof code === 'number' && code > 0 ? code : undefined; notify(t); });
    wc.on('did-navigate-in-page', () => notify(t));
    wc.on('did-start-navigation', (e) => {
      if (!e.isMainFrame || e.isSameDocument) return;
      t.navs += 1;
      t.tools = [];
      t.ready = false;
      t.reports += 1;
      t.lastReport = Date.now();
      if (t.waitingForUser) {
        t.waitingForUser = 0;
        unflash(t);
      }
      // a call that is still running ends with the page it ran on (a form a tool sent): it answers once the next page
      // has loaded and offered its tools
      if (!t.pending.size) return;
      const waiting = [...t.pending.values()];
      t.pending.clear();
      for (const p of waiting) clearTimeout(p.timer);
      const since = t.reports;
      let fired = false;
      const answer = async () => {
        if (fired) return;
        fired = true;
        clearTimeout(fallback);
        await settle(t, since);
        const url = wc.isDestroyed() ? e.url : wc.getURL() || e.url;
        for (const p of waiting) p.resolve({ ok: true, text: '', navigatedTo: url, waitedForUser: p.waited });
      };
      const fallback = setTimeout(() => void answer(), 15_000);
      wc.once('did-stop-loading', () => void answer());
      wc.once('destroyed', () => void answer());
    });
    // the page's own channel: only its main frame's messages count
    wc.ipc.on(CHANNEL, (e, kind: unknown, ...rest: unknown[]) => {
      if (e.senderFrame !== wc.mainFrame) return;
      if (kind === 'tools') {
        t.tools = readTools(rest[0]);
        t.reports += 1;
        t.lastReport = Date.now();
        notify(t);
      } else if (kind === 'ready') {
        t.ready = true;
        t.native = rest[0] === 'native';
      } else if (kind === 'done') {
        const p = t.pending.get(String(rest[0]));
        if (!p) return;
        clearTimeout(p.timer);
        t.pending.delete(String(rest[0]));
        p.resolve({ ok: rest[1] === true, text: typeof rest[2] === 'string' ? rest[2] : '', waitedForUser: p.waited });
      } else if (kind === 'interactDone') {
        t.waitingForUser = Math.max(0, t.waitingForUser - 1);
        if (!t.waitingForUser) unflash(t);
        retitle(t);
      } else if (kind === 'error') {
        log('warn', `webmcp: the page script of tab ${t.id} did not start: ${String(rest[0])}`);
      }
    });
    // requestUserInteraction: the window the page is in comes forward (the main window while the panel shows it) and
    // the running calls wait for the user
    wc.ipc.handle(INTERACT_CHANNEL, (e) => {
      if (e.senderFrame !== wc.mainFrame) return false;
      t.waitingForUser += 1;
      for (const p of t.pending.values()) {
        p.waited = true;
        clearTimeout(p.timer);
        p.timer = setTimeout(() => timeOut(t, p), USER_MS);
      }
      const win = frameOf(t);
      if (!win.isDestroyed()) {
        if (win === t.own) win.setSkipTaskbar(false);
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
        if (process.platform === 'darwin') app.focus({ steal: true });
        win.flashFrame(true);
        syncAudio(t);
      }
      retitle(t);
      return true;
    });
    // the user closes the page's window: the page may keep it (beforeunload), as a browser's tab may; Labib quitting
    // closes it outright (a window that holds back its close would stop the quit)
    own.on('close', (e) => {
      if (t.closed || wc.isDestroyed() || o.isQuitting?.()) return;
      e.preventDefault();
      wc.close({ waitForBeforeUnload: true });
    });
    own.on('closed', () => finish(t));
    wc.once('destroyed', () => finish(t));
    tabs.set(t.id, t);
    notify(t);
    return t;
  }

  const timeOut = (t: Tab, p: Pending) => {
    for (const [id, q] of t.pending) {
      if (q !== p) continue;
      t.pending.delete(id);
      p.resolve({ ok: false, text: p.waited ? 'The user did not finish on the page in time.' : 'The page\'s tool did not answer in time.', waitedForUser: p.waited });
    }
  };

  const info = (t: Tab): TabInfo => ({
    id: t.id, url: t.wc.getURL(), title: t.wc.getTitle(), tools: t.tools, native: t.native,
    loading: t.wc.isLoading(), canBack: t.wc.navigationHistory.canGoBack(), canForward: t.wc.navigationHistory.canGoForward(),
    docked: docked?.tab === t,
    ...(t.status !== undefined ? { status: t.status } : {}),
  });

  /** after a load: wait briefly for WebMCP tools without stalling normal pages that offer none */
  const settle = async (t: Tab, since: number) => {
    const t0 = Date.now();
    while (Date.now() - t0 < SETTLE_MS && !t.closed) {
      if (t.reports > since && Date.now() - t.lastReport >= QUIET_MS && t.tools.length) return;
      if (!t.tools.length && Date.now() - t0 >= (t.ready ? QUIET_MS : EMPTY_TOOLS_WAIT_MS)) return;
      await new Promise((r) => setTimeout(r, 50));
    }
  };

  /** the panel's page area, CSS px of the main window's page, in the window's points: times its zoom (as the window lays any view over its page) */
  const place = (t: Tab, host: BrowserWindow, bounds: WebBounds | undefined, radius: number | undefined) => {
    const z = host.webContents.getZoomFactor();
    if (bounds) {
      t.view.setBounds({ x: Math.round(bounds.x * z), y: Math.round(bounds.y * z), width: Math.max(1, Math.round(bounds.width * z)), height: Math.max(1, Math.round(bounds.height * z)) });
    }
    if (radius !== undefined) t.view.setBorderRadius(Math.round(Math.max(0, radius) * z));
  };

  /** one step of the page tools in the page's isolated world (the page's own scripts can't reach it) */
  const inPage = async (t: Tab, op: PageOp): Promise<unknown> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        t.wc.executeJavaScriptInIsolatedWorld(PAGE_TOOLS_WORLD, [{ code: pageToolsCode(op) }]),
        new Promise((_r, reject) => { timer = setTimeout(() => reject(new Error('The page did not answer in time (it may be busy or loading).')), PAGE_STEP_MS); }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  /** the page tools' real input, on the page's own webContents (docked in the panel or in its own window) */
  const driver = (t: Tab): PageDriver => {
    const navsBefore = t.navs;
    const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    const gone = () => t.closed || t.wc.isDestroyed();
    return {
      run: (op) => (gone() ? Promise.resolve(null) : inPage(t, op)),
      async click(x, y) {
        if (gone()) return;
        // CSS px of the page, in the view's points: times the page's zoom
        const z = t.wc.getZoomFactor();
        const p = { x: Math.round(x * z), y: Math.round(y * z) };
        t.wc.sendInputEvent({ type: 'mouseMove', ...p });
        t.wc.sendInputEvent({ type: 'mouseDown', ...p, button: 'left', clickCount: 1 });
        t.wc.sendInputEvent({ type: 'mouseUp', ...p, button: 'left', clickCount: 1 });
      },
      async insertText(text) { if (!gone()) await t.wc.insertText(text); },
      async key(key) {
        if (gone()) return;
        const keyCode = key === 'Enter' ? 'Return' : 'Backspace';
        t.wc.sendInputEvent({ type: 'keyDown', keyCode });
        if (key === 'Enter') t.wc.sendInputEvent({ type: 'char', keyCode: '\r' });
        t.wc.sendInputEvent({ type: 'keyUp', keyCode });
      },
      pause: sleep,
      async settle() {
        await sleep(150);
        if (gone() || (t.navs === navsBefore && !t.wc.isLoading())) return;
        // the action set off a load: wait for it to finish, a while at most
        await new Promise<void>((r) => {
          const done = () => { clearTimeout(timer); r(); };
          const timer = setTimeout(done, LOAD_MS);
          if (!t.wc.isLoading()) { done(); return; }
          t.wc.once('did-stop-loading', done);
          t.wc.once('destroyed', done);
        });
        await sleep(250);
      },
    };
  };

  const live = (tabId: string): Tab | undefined => {
    const t = tabs.get(tabId);
    return t && !t.closed && !t.wc.isDestroyed() ? t : undefined;
  };

  async function close(tabId: string): Promise<boolean> {
    const t = live(tabId);
    if (!t) return true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const closed = new Promise<void>((resolve) => {
      const done = () => { clearTimeout(timer); resolve(); };
      timer = setTimeout(done, 300);
      t.wc.once('destroyed', done);
    });
    t.wc.close({ waitForBeforeUnload: true });
    if (!t.closed) await closed;
    else clearTimeout(timer);
    return t.closed;
  }

  return {
    async open(url, { tabId, label }) {
      if (!isWeb(url)) throw new Error('Only http and https pages open here.');
      const existing = tabId ? live(tabId) : undefined;
      if (tabId && !existing) throw new Error(`Tab ${tabId} is closed.`);
      const t = existing ?? newTab(label);
      const since = t.reports;
      t.status = undefined;
      try {
        // a page whose last request never ends (an advert, a stream) would hold the agent for ever: once dom-ready
        // fires, allow a short grace for subresources/hydration, and cap the entire load at OPEN_MS
        const load = t.wc.loadURL(url);
        load.catch(() => undefined);
        let maxTimer: ReturnType<typeof setTimeout> | undefined;
        let domTimer: ReturnType<typeof setTimeout> | undefined;
        let onDomReady: (() => void) | undefined;
        await Promise.race([
          load,
          new Promise<void>((r) => {
            maxTimer = setTimeout(r, OPEN_MS);
            onDomReady = () => { domTimer = setTimeout(r, DOM_GRACE_MS); };
            t.wc.once('dom-ready', onDomReady);
          }),
        ]).finally(() => {
          clearTimeout(maxTimer);
          clearTimeout(domTimer);
          if (onDomReady && !t.wc.isDestroyed()) t.wc.removeListener('dom-ready', onDomReady);
        });
      } catch (e) {
        // a redirect or a page that moves on by itself aborts the first load: what loaded in the end counts
        const msg = e instanceof Error ? e.message : String(e);
        if (!/ERR_ABORTED/.test(msg)) {
          if (!existing && !t.closed && !t.wc.getURL()) finish(t);
          throw new Error(`The page did not load: ${msg.replace(/\s*\(-?\d+\)\s*loading.*$/, '')}`);
        }
      }
      if (t.closed) throw new Error('The window was closed while the page loaded.');
      await settle(t, since);
      retitle(t);
      return info(t);
    },

    info(tabId) {
      const t = live(tabId);
      return t ? info(t) : undefined;
    },

    call(tabId, tool, input, { site }) {
      const t = live(tabId);
      if (!t) return Promise.reject(new Error(`Tab ${tabId} is closed.`));
      const now = siteOf(t.wc.getURL());
      if (now !== site) return Promise.reject(new Error(`The page moved to another site (${now ?? redactUrl(t.wc.getURL())}) before the tool ran, so nothing ran. Look at it with web_tools.`));
      const id = randomUUID();
      return new Promise<CallOutcome>((resolve) => {
        const p: Pending = { resolve, waited: false, timer: setTimeout(() => timeOut(t, p), CALL_MS) };
        t.pending.set(id, p);
        t.wc.send(CALL_CHANNEL, id, tool, JSON.stringify(input));
      });
    },

    close,

    async dock(tabId, at = {}) {
      if (tabId === null) { undock(false); return true; }
      if (!live(tabId)) return false;
      const host = (await o.mainWindow?.()) ?? null;
      const t = live(tabId);
      // closed while we asked, or no main window to lay it over (none yet, or it went): the page stays where it is
      if (!t) return false;
      if (!host || host.isDestroyed()) return true;
      if (docked && (docked.tab !== t || docked.host !== host)) undock(false);
      if (!docked) {
        // the same view moves: out of its own window (hidden now), over the main window's page; nothing loads again
        if (!t.own.isDestroyed()) {
          t.own.contentView.removeChildView(t.view);
          if (t.own.isVisible()) t.own.hide();
          t.own.setSkipTaskbar(true);
        }
        host.contentView.addChildView(t.view);
        host.on('closed', hostClosed);
        docked = { tab: t, host };
        place(t, host, at.bounds, at.radius ?? 0);
        syncAudio(t);
        notify(t);
      } else {
        place(t, host, at.bounds, at.radius);
      }
      return true;
    },

    async nav(tabId, action) {
      const t = live(tabId);
      if (!t) return false;
      const h = t.wc.navigationHistory;
      switch (action) {
        case 'back': if (h.canGoBack()) h.goBack(); break;
        case 'forward': if (h.canGoForward()) h.goForward(); break;
        case 'reload': t.wc.reload(); break;
        case 'stop': t.wc.stop(); break;
        case 'window':
          if (docked?.tab === t) undock(true);
          else showOwn(t);
          break;
        case 'close': await close(tabId); break;
      }
      return true;
    },

    async read(tabId, o2) {
      const t = live(tabId);
      if (!t) throw new Error(`Tab ${tabId} is closed.`);
      const r = await inPage(t, { op: 'read', maxChars: o2.maxChars, maxItems: o2.maxItems }) as PageRead | null;
      if (!r || typeof r !== 'object' || !Array.isArray(r.items)) throw new Error('The page could not be read (it may still be loading). Try again in a moment.');
      return r;
    },

    async act(tabId, action, { site }) {
      const t = live(tabId);
      if (!t) throw new Error(`Tab ${tabId} is closed.`);
      const now = siteOf(t.wc.getURL());
      if (now !== site) throw new Error(`The page moved to another site (${now ?? redactUrl(t.wc.getURL())}), so nothing happened. Read it again with web_read.`);
      return runAction(driver(t), action);
    },

    onChange(fn) { listeners.push(fn); },
  };
}

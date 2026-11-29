/**
 * The browser windows of WebMCP, in Electron's main process (the desktop app; `@labib/wiring/main` makes it). Each tab
 * is a window the user sees and may use or close, in Labib's own browser session (`persist:labib-web`: what the user
 * signs in to there stays signed in, apart from the app's own session and from their usual browser).
 *
 * A window's page runs with contextIsolation and the sandbox on, no Node, the Blink feature `WebMCP` on (Chromium's
 * own `document.modelContext`), and a preload (./page.ts) that gives the page the explainer's `navigator.modelContext`
 * and reports its tools on the window's own IPC channels. Only http(s) pages load; other schemes are refused. The site
 * asks for no device (camera, microphone, location, notifications…) a bot could use: those are refused too.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { BrowserWindow, app, session, type Session, type WebContents } from 'electron';
import type { CallOutcome, TabInfo, WebBrowser } from './host';
import { siteOf } from './permissions';
import { CALL_CHANNEL, CHANNEL, INTERACT_CHANNEL, preloadSource } from './page';
import { readTools, type PageTool } from './registry';
import { needsYouTitle, windowTitle, type WebLang } from './strings';

export const WEB_PARTITION = 'persist:labib-web';
/** how long a call may run before it is given up (the user's part does not count: `USER_MS`) */
export const CALL_MS = 2 * 60_000;
/** how long a call waits once the page asked for the user */
export const USER_MS = 10 * 60_000;
/** after the page loads, how long to wait for its tools (it may register them after its scripts ran) */
const SETTLE_MS = 2500;
/** …and how long the list must stay the same to be taken as done */
const QUIET_MS = 400;
/** the permissions a page may have without asking the user (none of them reaches a device or the user's data) */
const ALLOWED_PERMISSIONS = new Set(['clipboard-sanitized-write', 'fullscreen', 'pointerLock']);

export interface ElectronBrowserOptions {
  /** Labib's data folder: the preload is written to `<dataDir>/webmcp/preload.js` */
  dataDir: string;
  lang: () => WebLang;
  log?: (level: 'info' | 'warn', msg: string) => void;
  partition?: string;
}

interface Pending {
  resolve: (o: CallOutcome) => void;
  timer: ReturnType<typeof setTimeout>;
  waited: boolean;
}

interface Tab {
  id: string;
  win: BrowserWindow;
  label?: string;
  tools: PageTool[];
  native: boolean;
  /** bumped on every report, so `open` knows the list moved */
  reports: number;
  lastReport: number;
  pending: Map<string, Pending>;
  /** tools of the page waiting for the user now */
  waitingForUser: number;
}

const isWeb = (url: string): boolean => siteOf(url) !== undefined;

export function createElectronBrowser(o: ElectronBrowserOptions): WebBrowser {
  const tabs = new Map<string, Tab>();
  let next = 1;
  let preloadPath: string | undefined;
  let ses: Session | undefined;
  const log = o.log ?? (() => undefined);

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
    return ses;
  };

  const titleOf = (t: Tab): string => {
    const base = windowTitle(o.lang(), t.win.webContents.getTitle(), t.label);
    return t.waitingForUser > 0 ? needsYouTitle(o.lang(), base) : base;
  };
  const retitle = (t: Tab) => { if (!t.win.isDestroyed()) t.win.setTitle(titleOf(t)); };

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
  });

  /** a page may only go to http(s) addresses, in this window or a new one of the same session */
  const guard = (wc: WebContents) => {
    wc.on('will-navigate', (e) => { if (!isWeb(e.url)) e.preventDefault(); });
    wc.on('will-redirect', (e) => { if (!isWeb(e.url)) e.preventDefault(); });
    wc.setWindowOpenHandler(({ url }) => {
      if (!isWeb(url)) return { action: 'deny' };
      // a sign-in popup needs its opener: it opens as a window of the same session and rules, not as a tab of the bot's
      return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: webPreferences() } };
    });
    wc.on('did-create-window', (child) => guard(child.webContents));
  };

  function newTab(label: string | undefined): Tab {
    const win = new BrowserWindow({ width: 1180, height: 840, show: false, autoHideMenuBar: true, title: windowTitle(o.lang(), '', label), webPreferences: webPreferences() });
    const t: Tab = { id: String(next++), win, ...(label ? { label } : {}), tools: [], native: false, reports: 0, lastReport: 0, pending: new Map(), waitingForUser: 0 };
    const wc = win.webContents;
    guard(wc);
    wc.on('page-title-updated', (e) => { e.preventDefault(); retitle(t); });
    wc.on('did-start-navigation', (e) => {
      if (!e.isMainFrame || e.isSameDocument) return;
      t.tools = [];
      t.reports += 1;
      t.lastReport = Date.now();
      if (t.waitingForUser) {
        t.waitingForUser = 0;
        if (!win.isDestroyed()) win.flashFrame(false);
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
        const url = win.isDestroyed() ? e.url : wc.getURL() || e.url;
        for (const p of waiting) p.resolve({ ok: true, text: '', navigatedTo: url, waitedForUser: p.waited });
      };
      const fallback = setTimeout(() => void answer(), 15_000);
      wc.once('did-stop-loading', () => void answer());
      win.once('closed', () => void answer());
    });
    // the page's own channel: only its main frame's messages count
    wc.ipc.on(CHANNEL, (e, kind: unknown, ...rest: unknown[]) => {
      if (e.senderFrame !== wc.mainFrame) return;
      if (kind === 'tools') {
        t.tools = readTools(rest[0]);
        t.reports += 1;
        t.lastReport = Date.now();
      } else if (kind === 'ready') {
        t.native = rest[0] === 'native';
      } else if (kind === 'done') {
        const p = t.pending.get(String(rest[0]));
        if (!p) return;
        clearTimeout(p.timer);
        t.pending.delete(String(rest[0]));
        p.resolve({ ok: rest[1] === true, text: typeof rest[2] === 'string' ? rest[2] : '', waitedForUser: p.waited });
      } else if (kind === 'interactDone') {
        t.waitingForUser = Math.max(0, t.waitingForUser - 1);
        if (!t.waitingForUser && !win.isDestroyed()) win.flashFrame(false);
        retitle(t);
      } else if (kind === 'error') {
        log('warn', `webmcp: the page script of tab ${t.id} did not start: ${String(rest[0])}`);
      }
    });
    // requestUserInteraction: the window comes forward and the running calls wait for the user
    wc.ipc.handle(INTERACT_CHANNEL, (e) => {
      if (e.senderFrame !== wc.mainFrame) return false;
      t.waitingForUser += 1;
      for (const p of t.pending.values()) {
        p.waited = true;
        clearTimeout(p.timer);
        p.timer = setTimeout(() => timeOut(t, p), USER_MS);
      }
      if (!win.isDestroyed()) {
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
        if (process.platform === 'darwin') app.focus({ steal: true });
        win.flashFrame(true);
      }
      retitle(t);
      return true;
    });
    win.on('closed', () => {
      tabs.delete(t.id);
      finishAll(t, (waited) => ({ ok: false, text: 'The window was closed (by the user, or the bot) before the tool answered.', waitedForUser: waited }));
    });
    tabs.set(t.id, t);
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
    id: t.id, url: t.win.webContents.getURL(), title: t.win.webContents.getTitle(), tools: t.tools, native: t.native,
  });

  /** after a load: until the tools' list has been quiet a moment, at most SETTLE_MS */
  const settle = async (t: Tab, since: number) => {
    const t0 = Date.now();
    while (Date.now() - t0 < SETTLE_MS && !t.win.isDestroyed()) {
      if (t.reports > since && Date.now() - t.lastReport >= QUIET_MS && t.tools.length) return;
      await new Promise((r) => setTimeout(r, 100));
    }
  };

  return {
    async open(url, { tabId, label }) {
      if (!isWeb(url)) throw new Error('Only http and https pages open here.');
      const existing = tabId ? tabs.get(tabId) : undefined;
      if (tabId && !existing) throw new Error(`Tab ${tabId} is closed.`);
      const t = existing ?? newTab(label);
      if (!existing) t.win.showInactive();
      const since = t.reports;
      try {
        await t.win.loadURL(url);
      } catch (e) {
        // a redirect or a page that moves on by itself aborts the first load: what loaded in the end counts
        const msg = e instanceof Error ? e.message : String(e);
        if (!/ERR_ABORTED/.test(msg)) {
          if (!existing && !t.win.isDestroyed() && !t.win.webContents.getURL()) t.win.destroy();
          throw new Error(`The page did not load: ${msg.replace(/\s*\(-?\d+\)\s*loading.*$/, '')}`);
        }
      }
      if (t.win.isDestroyed()) throw new Error('The window was closed while the page loaded.');
      await settle(t, since);
      retitle(t);
      return info(t);
    },

    info(tabId) {
      const t = tabs.get(tabId);
      return t && !t.win.isDestroyed() ? info(t) : undefined;
    },

    call(tabId, tool, input, { site }) {
      const t = tabs.get(tabId);
      if (!t || t.win.isDestroyed()) return Promise.reject(new Error(`Tab ${tabId} is closed.`));
      const now = siteOf(t.win.webContents.getURL());
      if (now !== site) return Promise.reject(new Error(`The page moved to another site (${now ?? t.win.webContents.getURL()}) before the tool ran, so nothing ran. Look at it with web_tools.`));
      const id = randomUUID();
      return new Promise<CallOutcome>((resolve) => {
        const p: Pending = { resolve, waited: false, timer: setTimeout(() => timeOut(t, p), CALL_MS) };
        t.pending.set(id, p);
        t.win.webContents.send(CALL_CHANNEL, id, tool, JSON.stringify(input));
      });
    },

    async close(tabId) {
      const t = tabs.get(tabId);
      if (!t || t.win.isDestroyed()) return true;
      t.win.close();
      // a page with unsaved changes may keep its window (beforeunload)
      await new Promise((r) => setTimeout(r, 300));
      return t.win.isDestroyed();
    },
  };
}

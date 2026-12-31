/**
 * An app an agent made, open inside Labib's own window (the owner, 2026-12-31): its page in Jadawel, in a view laid over
 * the page area of the window, as the Browser tab lays one (@labib/webmcp/electron). The window draws everything around
 * it (its name, the way back, what to say while it loads or when it can't); the page itself leaves out Jadawel's bar when
 * it is Labib's view that asks (`LabibApp/` in its user agent, docs/LABIB_ACCOUNT.md in Jadawel).
 *
 * The person is signed in to Jadawel by itself: Labib's server gives a one-time pass for the account signed in here, asked
 * for by this process alone, so neither the window nor an agent ever holds one. That sign-in lives in a session of its own
 * that is never written to disk, apart from the agents' browser, and goes with the account.
 *
 * Only pages of apps (and the sign-in on the way to one) open in the view; any other address goes to the person's browser.
 */
import { WebContentsView, ipcMain, session, type BrowserWindow, type Session, type WebContents } from 'electron';

export const APP_VIEW_CHANNEL = 'labib:appView';

export interface AppViewBounds { x: number; y: number; width: number; height: number }
/** what the window asks for: `open` shows an app there (again: only moves it), `warm` readies one out of sight, `hide` takes it away */
export type AppViewCall =
  | { op: 'open'; url: string; bounds: AppViewBounds; radius?: number }
  | { op: 'warm'; url: string }
  | { op: 'reload'; url: string; bounds: AppViewBounds; radius?: number }
  | { op: 'hide' };
/** `missing`: no such app for this account; `signedOut`: nobody is signed in to Labib here */
export type AppViewState = 'loading' | 'ready' | 'missing' | 'failed' | 'signedOut';

export interface AppViewOptions {
  /** where Jadawel is (its origin) */
  origin: string;
  version: string;
  /** the window's language: the app opens in it */
  language(): 'ar' | 'en';
  mainWindow(): BrowserWindow | null;
  /** the Labib account signed in on this computer */
  account(): string | undefined;
  /** Jadawel's page that signs that account in and goes on to `path` */
  signIn(path: string): Promise<string>;
  openExternal(url: string): Promise<void>;
  log?(message: string): void;
}

const PAGE = /^\/page\/\d{1,12}\/?$/;
/** nothing is shown until the app is there: this long at most */
const OPEN_MS = 30_000;
const LOOK_MS = 120;
/** the page draws itself in its own frame a moment after the frame is there */
const DRAWN_MS = 250;
/** an app put away is kept this long, so going back to it is instant */
const KEEP_MS = 10 * 60_000;
const WORLD = 1207;
const DRAWN = `!!document.querySelector('.html-page-view__frame, .html-page-view__state [role=alert], .html-page-view__empty-title')`;

export function createAppView(o: AppViewOptions): { call(c: AppViewCall): void; close(): void } {
  let view: WebContentsView | null = null;
  let host: BrowserWindow | null = null;
  let ses: Session | null = null;
  let who = '';
  /** the path of the app in the view, how it is, and whether the window wants it seen */
  let path = '', state: AppViewState = 'loading', wanted = false;
  /** a pass was used for the app being opened: a second one would change nothing */
  let tried = false;
  /** the language the app in the view was opened in */
  let drawn = '';
  /** this session has been in Jadawel: an app opens without a pass */
  let known = false;
  /** bumped by whatever makes earlier waiting pointless */
  let run = 0;
  let sessions = 0;
  let keep: ReturnType<typeof setTimeout> | undefined;
  let slow: ReturnType<typeof setTimeout> | undefined;

  const say = (next: AppViewState): void => {
    clearTimeout(slow);
    state = next;
    if (next === 'loading') { slow = setTimeout(() => say('failed'), OPEN_MS); slow.unref?.(); }
    view?.setVisible(wanted && next === 'ready');
    const w = o.mainWindow();
    if (path && w && !w.webContents.isDestroyed()) w.webContents.send(APP_VIEW_CHANNEL, { url: o.origin + path, state: next });
  };

  const drop = (): void => {
    run++;
    clearTimeout(keep);
    clearTimeout(slow);
    const v = view, h = host;
    view = null; host = null; path = ''; wanted = false;
    h?.removeListener('closed', drop);
    if (h && !h.isDestroyed()) h.webContents.removeListener('did-start-navigation', reloaded);
    if (v) {
      if (h && !h.isDestroyed()) try { h.contentView.removeChildView(v); } catch { /* the window is going */ }
      if (!v.webContents.isDestroyed()) v.webContents.close();
    }
  };

  /** the window drew itself anew: whatever it had open is not on its screen any more */
  const reloaded = (e: { isMainFrame: boolean; isSameDocument: boolean }): void => {
    if (e.isMainFrame && !e.isSameDocument) call({ op: 'hide' });
  };

  const outside = (url: string): void => { if (/^https?:\/\//i.test(url)) void o.openExternal(url).catch(() => undefined); };
  const pathOf = (url: string): string | null => {
    try { const u = new URL(url); return u.origin === o.origin ? u.pathname : null; } catch { return null; }
  };

  const theSession = (): Session => {
    if (ses) return ses;
    ses = session.fromPartition(`labib-app-${++sessions}`); // no `persist:`: in memory only
    ses.setUserAgent(`${ses.getUserAgent()} LabibApp/${o.version}`);
    const may = (permission: string) => permission === 'clipboard-sanitized-write';
    ses.setPermissionRequestHandler((_wc, permission, done) => done(may(permission)));
    ses.setPermissionCheckHandler((_wc, permission) => may(permission));
    return ses;
  };

  async function signIn(): Promise<void> {
    const mine = run, to = path;
    tried = true;
    try {
      const at = await o.signIn(to);
      if (mine !== run) return;
      if (pathOf(at) !== '/labib') throw new Error('not a sign-in page');
      load(at);
    } catch (e) {
      if (mine !== run) return;
      o.log?.(`apps: could not sign in to open an app: ${e instanceof Error ? e.message : 'failed'}`);
      say('failed');
    }
  }

  const load = (url: string): void => {
    const mine = run, value = o.language();
    // the language Jadawel's pages are drawn in (its `i18n-language` cookie)
    void theSession().cookies.set({ url: o.origin, name: 'i18n-language', value, path: '/', secure: o.origin.startsWith('https:'), sameSite: 'lax', expirationDate: Date.now() / 1000 + 86_400 * 30 })
      .catch(() => undefined)
      .then(() => { if (mine === run) { drawn = value; return view?.webContents.loadURL(url); } })
      .catch(() => undefined); // 'did-fail-load' says it
  };

  /** the page is at the app's own address: seen once it has drawn */
  async function whenDrawn(wc: WebContents): Promise<void> {
    const mine = run;
    for (;;) {
      if (mine !== run || wc.isDestroyed() || state !== 'loading') return;
      const there = await wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code: DRAWN }]).catch(() => false) as boolean;
      if (there) break;
      await new Promise((r) => setTimeout(r, LOOK_MS));
    }
    await new Promise((r) => setTimeout(r, DRAWN_MS));
    if (mine !== run || state !== 'loading') return;
    known = true;
    tried = false;
    say('ready');
  }

  function arrived(wc: WebContents, url: string, status: number): void {
    const at = pathOf(url);
    if (at?.replace(/\/$/, '') === path) {
      if (status >= 400) return say(status === 404 || status === 403 ? 'missing' : 'failed');
      if (state !== 'loading') say('loading');
      void whenDrawn(wc);
    } else if (at?.startsWith('/login')) {
      // signed out there (or not signed in yet): with a pass, once
      if (tried) return say('failed');
      if (state !== 'loading') say('loading');
      void signIn();
    } else if (at !== '/labib') say('failed');
  }

  function make(w: BrowserWindow): WebContentsView {
    const v = new WebContentsView({ webPreferences: { session: theSession(), contextIsolation: true, sandbox: true, nodeIntegration: false, nodeIntegrationInSubFrames: false, webviewTag: false, spellcheck: true, backgroundThrottling: false } });
    const wc = v.webContents;
    v.setVisible(false);
    v.setBounds({ x: 0, y: 0, width: 1000, height: 700 });
    const guard = (e: { url: string; preventDefault(): void }) => {
      const at = pathOf(e.url);
      if (at && (PAGE.test(at) || at === '/labib' || at.startsWith('/login'))) return;
      e.preventDefault();
      outside(e.url);
    };
    wc.on('will-navigate', guard);
    wc.setWindowOpenHandler(({ url }) => { outside(url); return { action: 'deny' }; });
    wc.on('did-navigate', (_e, url, status) => { if (view === v) arrived(wc, url, status); });
    wc.on('did-navigate-in-page', (_e, url, main) => {
      // the app's own screens are `?screen=` of the same page: only leaving it counts
      if (view === v && main && pathOf(url)?.startsWith('/login')) arrived(wc, url, 200);
    });
    wc.on('did-fail-load', (_e, code, _what, _url, main) => { if (view === v && main && code !== -3 /* it went on to another */) say('failed'); });
    wc.on('render-process-gone', () => { if (view === v) { say('failed'); drop(); } });
    w.contentView.addChildView(v);
    w.once('closed', drop);
    w.webContents.on('did-start-navigation', reloaded);
    host = w;
    return v;
  }

  function open(next: string): void {
    const w = o.mainWindow();
    if (!w) return;
    if (host && host !== w) drop();
    run++;
    path = next;
    tried = false;
    view ??= make(w);
    say('loading');
    if (known) load(o.origin + next); else void signIn();
  }

  /** the account the view is for; another one starts with nothing of the last */
  function sameAccount(): boolean {
    const now = o.account() ?? '';
    if (now !== who) {
      drop();
      void ses?.clearStorageData().catch(() => undefined);
      ses = null; known = false; who = now;
    }
    return !!now;
  }

  /** out of sight: gone after a while */
  function later(): void {
    clearTimeout(keep);
    if (view) { keep = setTimeout(drop, KEEP_MS); keep.unref?.(); }
  }

  function call(c: AppViewCall): void {
    if (c.op === 'hide') {
      wanted = false;
      view?.setVisible(false);
      const w = o.mainWindow();
      if (view?.webContents.isFocused()) w?.webContents.focus();
      later();
      return;
    }
    const at = pathOf(c.url);
    if (!at || !PAGE.test(at)) {
      if (c.op !== 'warm') o.mainWindow()?.webContents.send(APP_VIEW_CHANNEL, { url: c.url, state: 'failed' });
      return;
    }
    const next = at.replace(/\/$/, '');
    if (!sameAccount()) {
      if (c.op !== 'warm') { path = next; say('signedOut'); path = ''; }
      return;
    }
    clearTimeout(keep);
    if (c.op === 'warm') { if (!view) open(next); if (!wanted) later(); return; }
    wanted = true;
    if (c.op === 'reload' || !view || path !== next || host !== o.mainWindow() || (drawn && drawn !== o.language())) open(next);
    if (!view || !host) return;
    // the page area is in CSS px of the window's page: times its zoom, which the app follows
    const z = host.webContents.getZoomFactor();
    const px = (n: number) => Math.round(n * z);
    view.setBounds({ x: px(c.bounds.x), y: px(c.bounds.y), width: Math.max(1, px(c.bounds.width)), height: Math.max(1, px(c.bounds.height)) });
    view.setBorderRadius(px(Math.max(0, c.radius ?? 0)));
    if (view.webContents.getZoomFactor() !== z) view.webContents.setZoomFactor(z);
    say(state);
  }

  return { call, close: drop };
}

const isBounds = (b: unknown): b is AppViewBounds => !!b && typeof b === 'object' && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite((b as Record<string, unknown>)[k]));

/** The window's way to it: only its own page is heard. */
export function registerAppView(o: AppViewOptions): void {
  const it = createAppView(o);
  ipcMain.on(APP_VIEW_CHANNEL, (e, c: AppViewCall) => {
    const w = o.mainWindow();
    if (!w || e.sender !== w.webContents || e.senderFrame !== w.webContents.mainFrame || !c || typeof c !== 'object') return;
    if (c.op !== 'hide' && typeof c.url !== 'string') return;
    if ((c.op === 'open' || c.op === 'reload') && !isBounds(c.bounds)) return;
    it.call(c);
  });
}

/**
 * The browser of the page tools where there is no Labib window to open a page in: a cloud computer (item 75). The same
 * `WebBrowser` the desktop gives (./electron.ts), here a Chromium without a window that the core starts on the first
 * `web_open` and drives over the DevTools protocol, so an agent there reads the pages themselves (`web_read`), with the
 * page's scripts run, instead of taking facts from a search's summary.
 *
 * - **A pipe, not a port.** Chromium is started with `--remote-debugging-pipe`: the protocol runs over two pipes only
 *   the core holds. A debugging port on 127.0.0.1 would let any program on the computer, an agent's included, drive
 *   this browser past the host's rules (the site's Allow, the refusal of password fields, the countdown before Send).
 * - **Nothing kept.** Its profile is emptied at every start: no sign-in, cookie or history outlives the browser, and
 *   nobody signs in to it (nobody sees it). It downloads nothing and answers a page's dialogs with "no".
 * - **Small.** At most `maxTabs` pages at once; a page nobody used for `idleMs` is closed, and with the last one the
 *   browser exits, so it costs memory only while an agent reads.
 * - **It says what it is.** The user agent stays Chromium's own for a browser without a window; a site that turns
 *   such browsers away answers with its refusal, which the agent reads and reports.
 *
 * The page tools themselves are the desktop's: ./outline.ts runs in an isolated world of the page
 * (`Page.createIsolatedWorld`), and a click or typing is real input (`Input.*`), through the same steps (./act.ts).
 * Pages' own WebMCP tools (`web_tools`, `web_call`) are not offered here: those act for a person signed in to the site.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import type { Readable, Writable } from 'node:stream';
import type { CallOutcome, TabInfo, WebBrowser } from './host';
import { siteOf } from './permissions';
import { redactUrl } from './redact';
import { runAction, type PageDriver } from './act';
import { pageToolsCode, type PageOp, type PageRead } from './outline';

/** the DevTools pipe of a started browser: whole JSON messages each way */
export interface CdpPipe {
  send(message: string): void;
  onMessage(fn: (message: string) => void): void;
  /** the browser went away (it exited, or its pipe closed) */
  onClose(fn: () => void): void;
  /** ends the browser */
  close(): void;
}

export interface CdpBrowserOptions {
  /** starts the browser (`launchChromium` on a cloud computer; a fake in the tests) */
  launch: () => Promise<CdpPipe>;
  log?: (level: 'info' | 'warn', msg: string) => void;
  /** the most pages open at once, over all chats (default 6) */
  maxTabs?: number;
  /** a page nobody used for this long is closed (default ten minutes) */
  idleMs?: number;
  /** how long a page may take to load before it is read as it is (default 20 s) */
  loadMs?: number;
  /** after the load, how long to wait for the page's own requests to quieten (default 3 s) */
  quietMs?: number;
  /** then, how long to wait for the page's text to stop growing (default 2.5 s; 0: not at all) */
  textMs?: number;
  /** the wait before a load that failed in the network is tried once more (default 0.7 s) */
  retryMs?: number;
}

export const CDP_MAX_TABS = 6;
export const CDP_IDLE_MS = 10 * 60_000;
const LOAD_MS = 10_000;
/** once DOMContentLoaded fires, wait at most this long for full `load` so slow ads/trackers don't stall reading */
const DOM_GRACE_MS = 1200;
const QUIET_MS = 800;
/** after that, how long a page's scripts may go on writing its text before it is read as it is (default 1 s), looked at every `TEXT_STEP_MS` */
const TEXT_MS = 1000;
const TEXT_STEP_MS = 150;
/** before the one more try a load gets when the network failed under it */
const RETRY_MS = 700;
/** the most one protocol call may take */
const CALL_MS = 30_000;
/** the most one page-tools step may take in the page */
const PAGE_STEP_MS = 10_000;
const WORLD = 'labib-page-tools';
const VIEW = { width: 1280, height: 900 };

interface Tab {
  id: string;
  targetId: string;
  sessionId: string;
  frameId: string;
  url: string;
  title: string;
  loading: boolean;
  closed: boolean;
  /** the isolated world of the page's document now; gone with the document */
  world?: number;
  /** bumped when the main frame goes to another document */
  navs: number;
  /** the document now in the page has finished DOM parse, finished loading, and its own requests have quietened */
  domFired: boolean;
  loadFired: boolean;
  quietFired: boolean;
  /** what the site answered for the document now in the page (200, 403, 404…), once known */
  status?: number;
  /** the request of the navigation under way, whose answer is the document's */
  navRequest?: string;
  lastUsed: number;
  /** told when the main frame's DOM or load ends, or the page's requests quieten */
  waiters: Set<(what: 'dom' | 'load' | 'quiet' | 'gone') => void>;
}

type Params = Record<string, unknown>;
interface Reply { id?: number; result?: Params; error?: { message?: string }; method?: string; params?: Params; sessionId?: string }

const sleep = (ms: number) => new Promise<void>((r) => { (setTimeout(r, ms) as { unref?: () => void }).unref?.(); });

/** a load's error as a person would say it (`net::ERR_NAME_NOT_RESOLVED` → the site's name was not found) */
/**
 * A load that failed under the network and not at the site's word (a connection cut, the browser's certificate checker
 * swapped at its start, a slow answer): tried once more before the agent is told the page would not open.
 */
export const passingLoadError = (text: string): boolean => /CERT_|SSL_|CONNECTION_|NETWORK_CHANGED|EMPTY_RESPONSE|TIMED_OUT|ADDRESS_UNREACHABLE/.test(text);

function loadError(text: string): string {
  if (/NAME_NOT_RESOLVED/.test(text)) return 'no site has that name';
  if (/CONNECTION_REFUSED|CONNECTION_RESET|CONNECTION_CLOSED|ADDRESS_UNREACHABLE/.test(text)) return 'the site did not answer';
  if (/TIMED_OUT/.test(text)) return 'the site took too long to answer';
  // the browser's own checker changed under the request (it does at a start): nothing about the site
  if (/CERT_VERIFIER_CHANGED/.test(text)) return 'the connection was interrupted';
  if (/CERT_|SSL_/.test(text)) return 'the site\'s certificate is not valid';
  if (/INTERNET_DISCONNECTED|NETWORK_CHANGED/.test(text)) return 'this computer is not connected to the internet';
  return text.replace(/^net::/, '');
}

export function createCdpBrowser(o: CdpBrowserOptions): WebBrowser & { /** ends the browser, if one runs */ stop(): void } {
  const log = o.log ?? (() => undefined);
  const maxTabs = o.maxTabs ?? CDP_MAX_TABS;
  const idleMs = o.idleMs ?? CDP_IDLE_MS;
  const tabs = new Map<string, Tab>();
  const bySession = new Map<string, Tab>();
  const listeners: ((tabId: string) => void)[] = [];
  let next = 1;
  let pipe: CdpPipe | undefined;
  let starting: Promise<CdpPipe> | undefined;
  let callId = 0;
  const pending = new Map<number, { resolve: (r: Params) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  let reaper: ReturnType<typeof setInterval> | undefined;

  const notify = (t: Tab) => { for (const fn of listeners) { try { fn(t.id); } catch { /* a listener's own trouble */ } } };
  const wake = (t: Tab, what: 'dom' | 'load' | 'quiet' | 'gone') => { for (const w of [...t.waiters]) w(what); };

  const finish = (t: Tab) => {
    if (t.closed) return;
    t.closed = true;
    tabs.delete(t.id);
    bySession.delete(t.sessionId);
    wake(t, 'gone');
    notify(t);
  };

  /** the browser went away: every page with it, and every call still waiting */
  const gone = (from: CdpPipe) => {
    if (pipe !== from) return;
    pipe = undefined;
    starting = undefined;
    if (reaper) { clearInterval(reaper); reaper = undefined; }
    for (const [id, p] of pending) { clearTimeout(p.timer); pending.delete(id); p.reject(new Error('The browser closed.')); }
    for (const t of [...tabs.values()]) finish(t);
  };

  function call(method: string, params: Params = {}, sessionId?: string): Promise<Params> {
    const p = pipe;
    if (!p) return Promise.reject(new Error('The browser is not running.'));
    const id = ++callId;
    return new Promise<Params>((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error('The browser did not answer in time.')); }, CALL_MS);
      (timer as { unref?: () => void }).unref?.();
      pending.set(id, { resolve, reject, timer });
      try { p.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); } catch (e) { clearTimeout(timer); pending.delete(id); reject(e instanceof Error ? e : new Error(String(e))); }
    });
  }

  function onEvent(m: Reply): void {
    const p = m.params ?? {};
    if (m.method === 'Target.targetInfoChanged' || m.method === 'Target.targetCreated') {
      const info = (p.targetInfo ?? {}) as { targetId?: string; type?: string; title?: string; url?: string; openerId?: string };
      const t = [...tabs.values()].find((x) => x.targetId === info.targetId);
      if (t) {
        if (typeof info.title === 'string' && info.title !== t.title) { t.title = info.title; notify(t); }
        return;
      }
      // a page a page of ours opened (a link with target=_blank, window.open): it would stay open unseen, so it is
      // closed, and its opener goes to its address instead
      if (m.method === 'Target.targetCreated' && info.type === 'page' && info.openerId) {
        const opener = [...tabs.values()].find((x) => x.targetId === info.openerId);
        if (opener) {
          void call('Target.closeTarget', { targetId: info.targetId }).catch(() => undefined);
          if (info.url && siteOf(info.url)) void call('Page.navigate', { url: info.url }, opener.sessionId).catch(() => undefined);
        }
      }
      return;
    }
    if (m.method === 'Target.targetDestroyed' || m.method === 'Target.targetCrashed') {
      const t = [...tabs.values()].find((x) => x.targetId === p.targetId);
      if (t) finish(t);
      return;
    }
    if (m.method === 'Target.detachedFromTarget') {
      const t = bySession.get(String(p.sessionId));
      if (t) finish(t);
      return;
    }
    const t = m.sessionId ? bySession.get(m.sessionId) : undefined;
    if (!t) return;
    switch (m.method) {
      case 'Page.frameNavigated': {
        const f = (p.frame ?? {}) as { id?: string; parentId?: string; url?: string };
        if (f.parentId || f.id !== t.frameId) return;
        // another document: its isolated world is new, so the refs of a read before are refused (./outline.ts)
        t.url = String(f.url ?? t.url);
        t.world = undefined;
        t.navs++;
        t.domFired = false;
        t.loadFired = false;
        t.quietFired = false;
        notify(t);
        return;
      }
      case 'Network.requestWillBeSent':
        // the page's own document (a redirect keeps the request's id, and the last answer is the document's)
        if (p.type === 'Document' && p.frameId === t.frameId && typeof p.requestId === 'string') { t.navRequest = p.requestId; t.status = undefined; }
        return;
      case 'Network.responseReceived': {
        const status = (p.response as { status?: unknown } | undefined)?.status;
        if (p.requestId === t.navRequest && typeof status === 'number') t.status = status;
        return;
      }
      case 'Page.navigatedWithinDocument':
        if (p.frameId === t.frameId && typeof p.url === 'string') { t.url = p.url; notify(t); }
        return;
      case 'Page.frameStartedLoading':
        if (p.frameId === t.frameId) { t.loading = true; notify(t); }
        return;
      case 'Page.frameStoppedLoading':
        // also the end of a load that never became a document (a download turned down, an empty answer)
        if (p.frameId === t.frameId) { t.loading = false; t.loadFired = true; wake(t, 'load'); notify(t); }
        return;
      case 'Page.domContentEventFired':
        t.domFired = true;
        wake(t, 'dom');
        return;
      case 'Page.loadEventFired':
        t.loading = false;
        t.domFired = true;
        t.loadFired = true;
        wake(t, 'load');
        return;
      case 'Page.lifecycleEvent':
        if (p.frameId === t.frameId && (p.name === 'networkAlmostIdle' || p.name === 'networkIdle')) { t.quietFired = true; wake(t, 'quiet'); }
        return;
      case 'Page.javascriptDialogOpening':
        // an alert, a confirm or a "leave this page?" would hold the page for ever: answered with "no"
        void call('Page.handleJavaScriptDialog', { accept: p.type === 'beforeunload' }, t.sessionId).catch(() => undefined);
        return;
      case 'Inspector.targetCrashed':
        finish(t);
        return;
    }
  }

  function onMessage(raw: string): void {
    let m: Reply;
    try { m = JSON.parse(raw) as Reply; } catch { return; }
    if (typeof m.id === 'number') {
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      clearTimeout(p.timer);
      if (m.error) p.reject(new Error(m.error.message ?? 'The browser refused the call.'));
      else p.resolve(m.result ?? {});
      return;
    }
    if (m.method) onEvent(m);
  }

  /** closes the pages nobody used for a while, and the browser with the last one */
  const reap = () => {
    const now = Date.now();
    for (const t of [...tabs.values()]) if (now - t.lastUsed > idleMs) void closeTab(t);
    if (!tabs.size && pipe) { log('info', 'webmcp: the browser closes (no page open)'); stop(); }
  };

  function start(): Promise<CdpPipe> {
    if (pipe) return Promise.resolve(pipe);
    starting ??= (async () => {
      const p = await o.launch();
      pipe = p;
      p.onMessage(onMessage);
      p.onClose(() => gone(p));
      try {
        await call('Target.setDiscoverTargets', { discover: true });
        // nothing lands on the computer's disk from a page
        await call('Browser.setDownloadBehavior', { behavior: 'deny' }).catch(() => undefined);
      } catch (e) {
        p.close();
        gone(p);
        throw e;
      }
      reaper = setInterval(reap, Math.min(60_000, Math.max(1000, Math.floor(idleMs / 4))));
      (reaper as { unref?: () => void }).unref?.();
      log('info', 'webmcp: the browser started');
      return p;
    })().catch((e) => {
      starting = undefined;
      // gone before its first answer (a computer that gives Chromium's sandbox no namespaces, for one: the log has its last words)
      if (e instanceof Error && e.message === 'The browser closed.') throw new Error('The browser could not start on this computer, so pages can\'t be opened here right now. Trying again won\'t help: tell the user.');
      throw e;
    });
    return starting;
  }

  function stop(): void {
    const p = pipe;
    if (!p) return;
    try { p.close(); } catch { /* already gone */ }
    gone(p);
  }

  async function newTab(): Promise<Tab> {
    if (tabs.size >= maxTabs) throw new Error(`${maxTabs} pages are already open on this computer, which is the most at once. Close one you are done with (web_close), or open the page in a tab you have (tab_id).`);
    await start();
    const { targetId } = await call('Target.createTarget', { url: 'about:blank' }) as { targetId: string };
    const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true }) as { sessionId: string };
    const t: Tab = { id: String(next++), targetId, sessionId, frameId: '', url: 'about:blank', title: '', loading: false, closed: false, navs: 0, domFired: true, loadFired: true, quietFired: true, lastUsed: Date.now(), waiters: new Set() };
    tabs.set(t.id, t);
    bySession.set(sessionId, t);
    try {
      await call('Page.enable', {}, sessionId);
      await call('Page.setLifecycleEventsEnabled', { enabled: true }, sessionId);
      // what the site answers for the page's document (a 403 is a refusal, not a page to read)
      await call('Network.enable', {}, sessionId).catch(() => undefined);
      const tree = await call('Page.getFrameTree', {}, sessionId) as { frameTree?: { frame?: { id?: string } } };
      t.frameId = String(tree.frameTree?.frame?.id ?? '');
      // CSS px of the page are the input's points; a page without a window still takes focus and typing
      await call('Emulation.setDeviceMetricsOverride', { ...VIEW, deviceScaleFactor: 1, mobile: false }, sessionId);
      await call('Emulation.setFocusEmulationEnabled', { enabled: true }, sessionId).catch(() => undefined);
    } catch (e) {
      void call('Target.closeTarget', { targetId }).catch(() => undefined);
      finish(t);
      throw e;
    }
    notify(t);
    return t;
  }

  async function closeTab(t: Tab): Promise<boolean> {
    if (t.closed) return true;
    await call('Target.closeTarget', { targetId: t.targetId }).catch(() => undefined);
    finish(t);
    return true;
  }

  /** until the page's document has loaded (with a short cap after DOMContentLoaded), then until requests quieten */
  async function loaded(t: Tab): Promise<void> {
    const wait = (want: 'load' | 'quiet', ms: number) => new Promise<void>((resolve) => {
      let domTimer: ReturnType<typeof setTimeout> | undefined;
      const done = () => { clearTimeout(timer); clearTimeout(domTimer); t.waiters.delete(on); resolve(); };
      const on = (what: 'dom' | 'load' | 'quiet' | 'gone') => {
        if (what === want || what === 'gone') done();
        else if (want === 'load' && what === 'dom' && !domTimer) {
          domTimer = setTimeout(done, Math.min(DOM_GRACE_MS, ms));
          (domTimer as { unref?: () => void }).unref?.();
        }
      };
      const timer = setTimeout(done, ms);
      (timer as { unref?: () => void }).unref?.();
      t.waiters.add(on);
      if (want === 'load' && t.domFired) on('dom');
    });
    if (!t.closed && !t.loadFired) await wait('load', o.loadMs ?? LOAD_MS);
    if (!t.closed && !t.quietFired) await wait('quiet', o.quietMs ?? QUIET_MS);
    await textSettled(t);
  }

  /**
   * Until the page's scripts have stopped writing its text: many pages (a club's site, a league's table) fill in after
   * their requests went quiet, and one read a moment too early has the menu and none of the news. Two looks the same,
   * or `textMs` at most.
   */
  async function textSettled(t: Tab): Promise<void> {
    const ms = o.textMs ?? TEXT_MS;
    const size = async (): Promise<number | undefined> => {
      const r = await call('Runtime.evaluate', { expression: 'document.body ? document.body.innerText.length : 0', returnByValue: true }, t.sessionId).catch(() => undefined) as { result?: { value?: unknown } } | undefined;
      return typeof r?.result?.value === 'number' ? r.result.value : undefined;
    };
    const t0 = Date.now();
    let before = ms > 0 && !t.closed ? await size() : undefined;
    while (before !== undefined && !t.closed && Date.now() - t0 < ms) {
      await new Promise((r) => setTimeout(r, Math.min(TEXT_STEP_MS, ms)));
      const now = await size();
      if (now === undefined || (now === before && now > 0)) return;
      before = now;
    }
  }

  /** the page's title as it is now (the browser's own report of it can come a moment later) */
  async function refresh(t: Tab): Promise<void> {
    if (t.closed) return;
    const r = await call('Runtime.evaluate', { expression: 'document.title', returnByValue: true }, t.sessionId).catch(() => undefined) as { result?: { value?: unknown } } | undefined;
    if (typeof r?.result?.value === 'string') t.title = r.result.value;
  }

  /** one step of the page tools in the page's isolated world (the page's own scripts can't reach it) */
  async function inPage(t: Tab, op: PageOp): Promise<unknown> {
    const run = async (): Promise<unknown> => {
      if (t.world === undefined) {
        const w = await call('Page.createIsolatedWorld', { frameId: t.frameId, worldName: WORLD }, t.sessionId) as { executionContextId?: number };
        if (typeof w.executionContextId !== 'number') throw new Error('The page could not be read (it may still be loading). Try again in a moment.');
        t.world = w.executionContextId;
      }
      const r = await call('Runtime.evaluate', { expression: pageToolsCode(op), contextId: t.world, returnByValue: true, awaitPromise: true }, t.sessionId) as { result?: { value?: unknown }; exceptionDetails?: { text?: string; exception?: { description?: string } } };
      if (r.exceptionDetails) {
        // why, for the computer's log only: it is the reader's own failure, nothing an agent can act on
        log('warn', `webmcp: the reader failed in the page: ${(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text ?? '').slice(0, 300)}`);
        throw new Error('The page could not be read (its document refused the reader).');
      }
      return r.result?.value ?? null;
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const once = () => Promise.race([
      run(),
      new Promise((_r, reject) => { timer = setTimeout(() => reject(new Error('The page did not answer in time (it may be busy or loading).')), PAGE_STEP_MS); }),
    ]).finally(() => { if (timer) clearTimeout(timer); });
    try {
      return await once();
    } catch (e) {
      // the document changed under the step: its world is gone. Once more, in the new document's world, where a ref
      // of the old one is refused as stale.
      if (t.closed || !/context|world/i.test(e instanceof Error ? e.message : '')) throw e;
      t.world = undefined;
      return once();
    }
  }

  const driver = (t: Tab): PageDriver => {
    const navsBefore = t.navs;
    const loadingBefore = t.loading;
    const send = (method: string, params: Params) => (t.closed ? Promise.resolve() : call(method, params, t.sessionId).then(() => undefined, () => undefined));
    return {
      run: (op) => (t.closed ? Promise.resolve(null) : inPage(t, op)),
      async click(x, y) {
        const at = { x: Math.round(x), y: Math.round(y) };
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at });
        await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...at, button: 'left', clickCount: 1 });
        await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at, button: 'left', clickCount: 1 });
      },
      insertText: (text) => send('Input.insertText', { text }),
      async key(key) {
        const k = key === 'Enter' ? { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 } : { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8 };
        await send('Input.dispatchKeyEvent', { type: 'keyDown', ...k, ...(key === 'Enter' ? { text: '\r' } : {}) });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', ...k });
      },
      pause: sleep,
      async settle() {
        await sleep(150);
        if (t.closed || (t.navs === navsBefore && !t.loading)) return;
        // the action set off a load that has not reached its document yet: the end to wait for is that one's
        if (t.navs === navsBefore && !loadingBefore) { t.domFired = false; t.loadFired = false; t.quietFired = false; }
        await loaded(t);
        await refresh(t);
      },
    };
  };

  const live = (tabId: string): Tab | undefined => {
    const t = tabs.get(tabId);
    if (t && !t.closed) { t.lastUsed = Date.now(); return t; }
    return undefined;
  };
  const info = (t: Tab): TabInfo => ({ id: t.id, url: t.url, title: t.title, tools: [], loading: t.loading, canBack: false, canForward: false, docked: false, ...(t.status !== undefined ? { status: t.status } : {}) });

  return {
    async open(url, { tabId }) {
      if (!siteOf(url)) throw new Error('Only http and https pages open here.');
      const existing = tabId ? live(tabId) : undefined;
      if (tabId && !existing) throw new Error(`Tab ${tabId} is closed.`);
      const t = existing ?? await newTab();
      let r: { errorText?: string; loaderId?: string };
      for (let attempt = 0; ; attempt++) {
        t.domFired = false;
        t.loadFired = false;
        t.quietFired = false;
        t.status = undefined;
        try {
          r = await call('Page.navigate', { url }, t.sessionId) as { errorText?: string; loaderId?: string };
        } catch (e) {
          if (!existing) await closeTab(t);
          throw new Error(`The page did not load: ${e instanceof Error ? e.message : String(e)}`);
        }
        if (attempt > 0 || !r.errorText || !passingLoadError(r.errorText) || t.closed) break;
        // the browser's own word for it stays in the computer's log; the agent gets it in plain words if the second try fails too
        log('warn', `webmcp: a page did not load (${r.errorText}), trying once more`);
        await new Promise((res) => setTimeout(res, o.retryMs ?? RETRY_MS));
      }
      // a redirect or a page that moves on by itself aborts the first load: what loaded in the end counts
      if (r.errorText && !/ERR_ABORTED/.test(r.errorText)) {
        if (!existing) await closeTab(t); else { t.loadFired = true; t.quietFired = true; }
        throw new Error(`The page did not load: ${loadError(r.errorText)}.`);
      }
      // the same document at another place in it (#part): nothing loads
      if (!r.loaderId) { t.loadFired = true; t.quietFired = true; }
      await loaded(t);
      if (t.closed) throw new Error('The page closed while it loaded.');
      t.loadFired = true;
      t.quietFired = true;
      await refresh(t);
      notify(t);
      return info(t);
    },

    info(tabId) {
      const t = tabs.get(tabId);
      return t && !t.closed ? info(t) : undefined;
    },

    call(): Promise<CallOutcome> {
      return Promise.reject(new Error('Pages\' own tools are not offered on this computer. Read the page with web_read and work on it with web_click and web_type.'));
    },

    async close(tabId) {
      const t = live(tabId);
      return t ? closeTab(t) : true;
    },

    // no window here to lay a page over
    dock: () => false,

    async nav(tabId, action) {
      const t = live(tabId);
      if (!t) return false;
      if (action === 'close') { await closeTab(t); return true; }
      if (action === 'reload') await call('Page.reload', {}, t.sessionId).catch(() => undefined);
      if (action === 'stop') await call('Page.stopLoading', {}, t.sessionId).catch(() => undefined);
      if (action === 'back' || action === 'forward') {
        const h = await call('Page.getNavigationHistory', {}, t.sessionId).catch(() => undefined) as { currentIndex?: number; entries?: { id: number }[] } | undefined;
        const to = h?.entries?.[(h.currentIndex ?? 0) + (action === 'back' ? -1 : 1)];
        if (to) await call('Page.navigateToHistoryEntry', { entryId: to.id }, t.sessionId).catch(() => undefined);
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
      const now = siteOf(t.url);
      if (now !== site) throw new Error(`The page moved to another site (${now ?? redactUrl(t.url)}), so nothing happened. Read it again with web_read.`);
      const done = await runAction(driver(t), action);
      // a page may rename itself on an action without going anywhere; the host says whether the title changed
      await refresh(t);
      return done;
    },

    onChange(fn) { listeners.push(fn); },

    stop,
  };
}

/* ------------------------------------------------------------------------------------------------------------------
 * Chromium on the computer
 * ---------------------------------------------------------------------------------------------------------------- */

/** where Chromium is on a Labib computer (its image installs Debian's), then the usual names elsewhere */
export const CHROMIUM_PATHS = ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'];

export interface LaunchOptions {
  /** the browser's program; left out, the first of `CHROMIUM_PATHS` that is there */
  bin?: string;
  /** its profile folder, emptied at every start */
  userDataDir: string;
  /** after the profile folder is made, before the browser starts (a cloud computer hands it to the agents' user, which the browser runs as) */
  prepare?: (dir: string) => void;
  /** Chromium's own sandbox can't start (a container that refuses its namespaces): the image's start script says so */
  noSandbox?: boolean;
  log?: (level: 'info' | 'warn', msg: string) => void;
}

/** the flags of a browser nobody sees: no window, the protocol on pipes 3 and 4, nothing in the background */
export function chromiumArgs(o: { userDataDir: string; noSandbox?: boolean }): string[] {
  return [
    '--headless=new', '--remote-debugging-pipe', `--user-data-dir=${o.userDataDir}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--disable-dev-shm-usage', '--disable-background-networking', '--disable-sync',
    '--disable-extensions', '--disable-component-extensions-with-background-pages', '--password-store=basic', '--mute-audio', '--hide-scrollbars',
    '--blink-settings=imagesEnabled=false',
    `--window-size=${VIEW.width},${VIEW.height}`, '--renderer-process-limit=2',
    ...(o.noSandbox ? ['--no-sandbox'] : []),
    'about:blank',
  ];
}

/** DevTools messages on a pipe end with a zero byte each */
export function pipeOf(child: Pick<ChildProcess, 'kill' | 'once' | 'exitCode'>, toBrowser: Writable, fromBrowser: Readable): CdpPipe {
  const onMsg: ((m: string) => void)[] = [];
  const onEnd: (() => void)[] = [];
  let buf: Buffer = Buffer.alloc(0);
  let ended = false;
  const end = () => { if (ended) return; ended = true; for (const fn of onEnd) fn(); };
  fromBrowser.on('data', (chunk: Buffer) => {
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    let at: number;
    while ((at = buf.indexOf(0)) !== -1) {
      const msg = buf.subarray(0, at).toString('utf8');
      buf = buf.subarray(at + 1);
      for (const fn of onMsg) fn(msg);
    }
  });
  fromBrowser.on('close', end);
  fromBrowser.on('error', end);
  toBrowser.on('error', end);
  child.once('exit', end);
  return {
    send: (m) => { if (!ended) toBrowser.write(`${m}\0`); },
    onMessage: (fn) => { onMsg.push(fn); },
    onClose: (fn) => { if (ended) fn(); else onEnd.push(fn); },
    close: () => { try { toBrowser.end(); } catch { /* closed */ } if (child.exitCode === null) child.kill('SIGTERM'); },
  };
}

/** Starts Chromium without a window and gives its DevTools pipe; throws in words an agent can pass on. */
export async function launchChromium(o: LaunchOptions): Promise<CdpPipe> {
  const bin = o.bin ?? CHROMIUM_PATHS.find((p) => existsSync(p));
  if (!bin) throw new Error('This computer has no browser to read pages with (Chromium is not installed).');
  rmSync(o.userDataDir, { recursive: true, force: true });
  mkdirSync(o.userDataDir, { recursive: true, mode: 0o700 });
  o.prepare?.(o.userDataDir);
  const child = spawn(bin, chromiumArgs(o), { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'], detached: false });
  const tail: string[] = [];
  child.stderr?.on('data', (d: Buffer) => { tail.push(d.toString('utf8')); if (tail.length > 20) tail.shift(); });
  const pipe = pipeOf(child, child.stdio[3] as Writable, child.stdio[4] as Readable);
  // the core going away takes its browser with it
  const bye = () => { if (child.exitCode === null) child.kill('SIGKILL'); };
  process.once('exit', bye);
  child.once('exit', (code) => { process.removeListener('exit', bye); o.log?.(code ? 'warn' : 'info', `webmcp: the browser exited (${code ?? 'signal'})${code ? `: ${tail.join('').trim().split('\n').slice(-3).join(' | ').slice(0, 400)}` : ''}`); });
  await new Promise<void>((resolve, reject) => {
    child.once('spawn', resolve);
    child.once('error', (e) => reject(new Error(`The browser did not start: ${e.message}`)));
  });
  return pipe;
}

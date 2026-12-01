/**
 * A fake page and a fake browser for the tests: a window-like object with a document, a navigator and timers, on which
 * the real page script (`installWebMcp`) runs, and a `WebBrowser` that opens such pages, as the Electron one does
 * (the page's tools come through `PageApi.tools`, calls go through `PageApi.listen`). The script runs from its own
 * text (`new Function`), as Electron runs it in the main world, so a reference outside it would fail here too.
 */
import { installWebMcp, type PageApi } from '../src/page';
import { readTools, type PageTool } from '../src/registry';
import type { CallOutcome, TabInfo, WebBounds, WebBrowser, WebNavAction } from '../src/host';
import { siteOf } from '../src/permissions';
import { pageTools, type PageOp, type PageRead } from '../src/outline';
import { runAction, type ActOutcome, type PageAction, type PageDriver } from '../src/act';
import { parseHtml, type MWindow } from './miniDom';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type FakeWindow = any;

/** Chromium 152's document.modelContext as probed in Electron 44: schemas and inputs as JSON text, no input check */
export function nativeModelContext(): any {
  const tools = new Map<string, any>();
  const target = new EventTarget();
  return {
    calls: [] as unknown[],
    async registerTool(tool: any, o: any = {}) {
      if (tools.has(tool.name)) throw new DOMException('dup', 'InvalidStateError');
      tools.set(tool.name, tool);
      o.signal?.addEventListener('abort', () => { tools.delete(tool.name); target.dispatchEvent(new Event('toolchange')); });
      target.dispatchEvent(new Event('toolchange'));
    },
    async getTools() {
      return [...tools.values()].map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema ? JSON.stringify(t.inputSchema) : null, annotations: t.annotations ?? null }));
    },
    async executeTool(t: any, input: unknown) {
      this.calls.push(input);
      if (typeof input !== 'string') throw new DOMException('Failed to parse input arguments', 'UnknownError');
      const tool = tools.get(t.name);
      return JSON.stringify(await tool.execute(JSON.parse(input), { signal: new AbortController().signal }));
    },
    addEventListener: (type: string, fn: any) => target.addEventListener(type, fn),
    removeEventListener: (type: string, fn: any) => target.removeEventListener(type, fn),
  };
}

export function fakeWindow(o: { native?: boolean; origin?: string } = {}): FakeWindow {
  const win: any = new EventTarget();
  const document: any = new EventTarget();
  if (o.native) document.modelContext = nativeModelContext();
  Object.assign(win, {
    document, navigator: {}, EventTarget, Event, AbortController, DOMException, console,
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    location: { origin: o.origin ?? 'https://shop.example' },
  });
  win.window = win;
  return win;
}

/** the page script as Electron runs it: from its text, in the page's world */
export function runPageScript(api: PageApi, win: FakeWindow): string {
  const fn = new Function(`return (${installWebMcp.toString()})`)() as typeof installWebMcp;
  return fn(api, win);
}

export const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

/** the page tools' script as Electron runs it: from its text, in the page's (isolated) world */
export const pageToolsFromText = new Function(`return (${pageTools.toString()})`)() as typeof pageTools;

/** the real input of a browser, on a mini DOM page; `reaches: false` is input that never arrives (a stuck page) */
export function domDriver(dom: MWindow, o: { reaches?: boolean } = {}): PageDriver {
  const reaches = o.reaches ?? true;
  return {
    run: async (op: PageOp) => pageToolsFromText(op, dom),
    click: async (x, y) => { if (reaches) dom.clickAt(x, y); },
    insertText: async (text) => { if (reaches) dom.insertText(text); },
    key: async (key) => { if (reaches) dom.key(key); },
    pause: async () => { await tick(0); },
    settle: async () => { await tick(0); },
  };
}

interface FakeTab { id: string; url: string; title: string; win: FakeWindow; dom: MWindow; tools: PageTool[]; listener?: (id: string, name: string, input: string) => void; pending: Map<string, (o: CallOutcome) => void>; waited: boolean; closed: boolean }

/** `pages[url]` builds the page: its title, and what its own scripts do (register tools) on the window */
export type FakeSite = (win: FakeWindow) => { title: string };

export class FakeBrowser implements WebBrowser {
  tabs = new Map<string, FakeTab>();
  interactions = 0;
  /** the Browser tab: the page laid over the main window, where, and what the address bar's buttons did */
  docked: string | null = null;
  place: { bounds?: WebBounds; radius?: number } = {};
  navs: [string, WebNavAction][] = [];
  /** a tab's page is loading (the test sets it) */
  loading = new Set<string>();
  /** the page tools: each address's HTML (else an empty page), whether real input reaches the page, and what ran */
  html: Record<string, string> = {};
  inputReaches = true;
  acts: PageAction[] = [];
  /** runs before each action (a test makes one hang or throw) */
  beforeAct?: () => Promise<void> | void;
  private listeners: ((tabId: string) => void)[] = [];
  private next = 1;
  private told(id: string) { for (const fn of this.listeners) fn(id); }
  constructor(public pages: Record<string, FakeSite>, private o: { native?: boolean } = {}) {}

  async open(url: string, { tabId }: { tabId?: string; label?: string }): Promise<TabInfo> {
    const site = this.pages[url];
    if (!site) throw new Error('The page did not load: ERR_NAME_NOT_RESOLVED');
    const old = tabId ? this.tabs.get(tabId) : undefined;
    if (tabId && !old) throw new Error(`Tab ${tabId} is closed.`);
    const win = fakeWindow({ native: this.o.native, origin: siteOf(url) });
    const dom = parseHtml(this.html[url] ?? '<body></body>', url);
    const tab: FakeTab = old ?? { id: String(this.next++), url, title: '', win, dom, tools: [], pending: new Map(), waited: false, closed: false };
    Object.assign(tab, { url, win, dom, tools: [], waited: false });
    this.tabs.set(tab.id, tab);
    const api: PageApi = {
      tools: (json) => { tab.tools = readTools(json); },
      listen: (fn) => { tab.listener = fn; },
      done: (id, ok, text) => { const r = tab.pending.get(id); tab.pending.delete(id); r?.({ ok, text, waitedForUser: tab.waited }); },
      interact: async () => { this.interactions += 1; tab.waited = true; },
      interactDone: () => undefined,
    };
    runPageScript(api, win);
    tab.title = site(win).title;
    win.document.dispatchEvent(new Event('DOMContentLoaded'));
    await tick(5);
    this.told(tab.id);
    return this.info(tab.id)!;
  }

  info(tabId: string): TabInfo | undefined {
    const t = this.tabs.get(tabId);
    return t && !t.closed ? { id: t.id, url: t.url, title: t.title, tools: t.tools, native: !!this.o.native, loading: this.loading.has(t.id), canBack: false, canForward: false, docked: this.docked === t.id } : undefined;
  }

  call(tabId: string, tool: string, input: Record<string, unknown>, o: { site: string }): Promise<CallOutcome> {
    const t = this.tabs.get(tabId);
    if (!t || t.closed) return Promise.reject(new Error(`Tab ${tabId} is closed.`));
    if (siteOf(t.url) !== o.site) return Promise.reject(new Error('The page moved to another site before the tool ran, so nothing ran.'));
    const id = String(Math.random());
    t.waited = false;
    return new Promise((resolve) => { t.pending.set(id, resolve); t.listener!(id, tool, JSON.stringify(input)); });
  }

  /** the user closes the window */
  userCloses(tabId: string): void {
    const t = this.tabs.get(tabId);
    if (t) t.closed = true;
    if (this.docked === tabId) this.docked = null;
    this.told(tabId);
  }

  /** the page's title changes by itself */
  retitle(tabId: string, title: string): void {
    this.tabs.get(tabId)!.title = title;
    this.told(tabId);
  }

  /** the page goes elsewhere by itself (a link the user clicked) */
  moveTo(tabId: string, url: string): void {
    const t = this.tabs.get(tabId)!;
    t.url = url;
    this.told(tabId);
  }

  close(tabId: string): boolean {
    const t = this.tabs.get(tabId);
    if (t) t.closed = true;
    if (this.docked === tabId) this.docked = null;
    this.told(tabId);
    return true;
  }

  dock(tabId: string | null, place: { bounds?: WebBounds; radius?: number } = {}): boolean {
    if (tabId !== null && !this.info(tabId)) return false;
    const was = this.docked;
    this.docked = tabId;
    this.place = place;
    if (was && was !== tabId) this.told(was);
    if (tabId && was !== tabId) this.told(tabId);
    return true;
  }

  nav(tabId: string, action: WebNavAction): boolean {
    if (!this.info(tabId)) return false;
    this.navs.push([tabId, action]);
    if (action === 'window' && this.docked === tabId) { this.docked = null; this.told(tabId); }
    if (action === 'close') this.close(tabId);
    return true;
  }

  onChange(fn: (tabId: string) => void): void { this.listeners.push(fn); }

  /** the page's DOM (the page tools' side of it) */
  dom(tabId: string): MWindow { return this.tabs.get(tabId)!.dom; }

  /** the page loads again: a new document, so the refs of the last read are stale */
  reload(tabId: string): void {
    const t = this.tabs.get(tabId)!;
    t.dom = parseHtml(this.html[t.url] ?? '<body></body>', t.url);
    this.told(tabId);
  }

  async read(tabId: string, o: { maxChars: number; maxItems: number }): Promise<PageRead> {
    const t = this.tabs.get(tabId);
    if (!t || t.closed) throw new Error(`Tab ${tabId} is closed.`);
    return pageToolsFromText({ op: 'read', ...o }, t.dom);
  }

  async act(tabId: string, action: PageAction, o: { site: string }): Promise<ActOutcome> {
    const t = this.tabs.get(tabId);
    if (!t || t.closed) throw new Error(`Tab ${tabId} is closed.`);
    if (siteOf(t.url) !== o.site) throw new Error('The page moved to another site, so nothing happened.');
    this.acts.push(action);
    await this.beforeAct?.();
    return runAction(domDriver(t.dom, { reaches: this.inputReaches }), action);
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */

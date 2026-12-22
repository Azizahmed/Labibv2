/**
 * Chrome's own side for the tests: tabs with pages (the mini DOM of @labib/webmcp), groups, permissions, storage,
 * alarms and downloads. It refuses what Chrome refuses: a script in a site the extension has no access to, or in a
 * document that is gone, throws here too, so a test that passes never leaned on access nobody gave.
 */
import { pageTools } from '@labib/webmcp/page-tools';
import { pageToolsFromText } from '../../packages/webmcp/test/fakePage';
import { parseHtml, type MWindow } from '../../packages/webmcp/test/miniDom';
import { clickAt, insertText, pressEnter } from '../src/background/driver';

export interface FakeTab { id: number; url: string; title: string; status: 'complete' | 'loading'; pinned: boolean; active: boolean; windowId: number; groupId: number; documentId: string; dom: MWindow; messages: any[]; files: string[] }
export const matches = (pattern: string, url: string): boolean => { const all = pattern.includes('//*/'); const u = new URL(url), p = new URL(pattern.replace('//*/', '//any/').replace('/*', '/')); return u.protocol === p.protocol && (all || p.hostname === u.hostname); };
class Event1 { fns = new Set<(...a: any[]) => void>(); addListener = (f: any) => { this.fns.add(f); }; removeListener = (f: any) => { this.fns.delete(f); }; hasListener = () => this.fns.size > 0; fire(...a: any[]) { for (const f of [...this.fns]) f(...a); } }
const area = () => {
  const all: Record<string, any> = {};
  return {
    all,
    async get(k?: string | string[]) { const keys = k === undefined || k === null ? Object.keys(all) : [k].flat(); return Object.fromEntries(keys.filter((x) => x in all).map((x) => [x, structuredClone(all[x])])); },
    async set(v: Record<string, unknown>) { Object.assign(all, structuredClone(v)); },
    async remove(k: string | string[]) { for (const x of [k].flat()) delete all[x]; },
    async setAccessLevel() { /* kept to the extension's pages */ },
  };
};

export const ID = 'dbcjadlfcllgnbbjmegglnbajehilpkf';
export class FakeChrome {
  tabsById = new Map<number, FakeTab>();
  granted = new Set<string>();
  groups = new Map<number, { title: string; color?: string }>();
  registered: { id: string; matches: string[] }[] = [];
  opened: string[] = [];
  /** what a page opened by an agent holds, by its address */
  pages: Record<string, string> = {};
  held = new Set<number>();
  input: [string, any][] = [];
  noDebugger = false;
  downloadLog: string[] = [];
  badge = '';
  /** plays the hosted sign-in page: the address the window ends on */
  webAuth: (url: string) => Promise<string> = async () => { throw new Error('The user did not approve access.'); };
  alarmsSet = new Map<string, any>();
  private n = 100;
  private docs = 0;
  private onUpdated = new Event1();
  /** what the background hears of a tab, as index.ts passes it on */
  heard: { updated?: (id: number, change: any, tab: any) => void; removed?: (id: number) => void } = {};

  open(url: string, html: string, o: Partial<FakeTab> = {}): FakeTab {
    const id = ++this.n;
    const tab: FakeTab = { id, url, title: o.title ?? 'A page', status: 'complete', pinned: false, active: true, windowId: 1, groupId: -1, documentId: `doc${++this.docs}`, dom: parseHtml(html, url), messages: [], files: [], ...o };
    this.tabsById.set(id, tab);
    return tab;
  }
  /** the tab goes to another page: another document, whatever its address */
  navigate(tab: FakeTab, url: string, html: string, title = 'Next page'): void {
    Object.assign(tab, { url, title, documentId: `doc${++this.docs}`, dom: parseHtml(html, url), files: [] });
    this.heard.updated?.(tab.id, { status: 'loading', url }, this.view(tab));
    this.heard.updated?.(tab.id, { status: 'complete' }, this.view(tab));
  }
  close(tab: FakeTab): void { this.tabsById.delete(tab.id); this.heard.removed?.(tab.id); }
  view(t: FakeTab): any { const { dom: _d, messages: _m, files: _f, documentId: _i, ...v } = t; return { ...v }; }
  may(url: string): boolean { return [...this.granted].some((p) => matches(p, url)); }
  overlay(t: FakeTab): any { return t.messages.filter((m) => m.labib === 'overlay').at(-1)?.state; }

  private tab(id: number): FakeTab { const t = this.tabsById.get(id); if (!t) throw new Error(`No tab with id: ${id}.`); return t; }

  api(): any {
    const self = this;
    const local = area(), session = area();
    return {
      storage: { local, session },
      runtime: {
        id: ID, getURL: (p: string) => `chrome-extension://${ID}/${p}`, getManifest: () => ({ version: '0.1.0' }), getPlatformInfo: async () => ({ os: 'win' }), lastError: undefined,
      },
      i18n: { getUILanguage: () => 'en-US' },
      identity: { getRedirectURL: (p = '') => `https://${ID}.chromiumapp.org/${p}`, launchWebAuthFlow: ({ url }: { url: string }) => self.webAuth(url) },
      action: { setBadgeText: async ({ text }: { text: string }) => { self.badge = text; }, setBadgeBackgroundColor: async () => undefined },
      alarms: { create: async (n: string, o: any) => { self.alarmsSet.set(n, o); }, clear: async (n: string) => self.alarmsSet.delete(n) },
      windows: { update: async () => undefined },
      permissions: {
        contains: async ({ origins }: { origins: string[] }) => origins.every((o) => self.granted.has(o) || (!o.includes('//*/') && self.may(o.replace('/*', '/')))),
        remove: async ({ origins }: { origins: string[] }) => { for (const o of origins) self.granted.delete(o); return true; },
      },
      tabs: {
        get: async (id: number) => self.view(self.tab(id)),
        query: async (q: { active?: boolean; windowId?: number } = {}) => [...self.tabsById.values()].filter((t) => (q.active === undefined || t.active === q.active) && (q.windowId === undefined || t.windowId === q.windowId)).map((t) => self.view(t)),
        create: async ({ url, active }: { url: string; active?: boolean }) => { self.opened.push(url); return self.view(self.open(url, self.pages[url] ?? '<h1>Opened</h1>', { active: active !== false })); },
        remove: async (id: number) => { self.close(self.tab(id)); },
        goBack: async (id: number) => { self.tab(id); throw new Error('Cannot find a next page in history.'); },
        reload: async (id: number) => { const t = self.tab(id); self.navigate(t, t.url, '<h1>Again</h1>'); },
        update: async (id: number, o: { url?: string; active?: boolean }) => { const t = self.tab(id); if (o.url) self.navigate(t, o.url, '<h1>Opened</h1>'); if (o.active) t.active = true; return self.view(t); },
        group: async ({ tabIds, groupId }: { tabIds: number | number[]; groupId?: number }) => { const g = groupId ?? ++self.n; if (!self.groups.has(g)) self.groups.set(g, { title: '' }); for (const id of [tabIds].flat()) self.tab(id).groupId = g; return g; },
        ungroup: async (ids: number | number[]) => { for (const id of [ids].flat()) self.tab(id).groupId = -1; for (const g of [...self.groups.keys()]) if (![...self.tabsById.values()].some((t) => t.groupId === g)) self.groups.delete(g); },
        sendMessage: async (id: number, m: any, o: { documentId?: string } = {}) => { const t = self.tab(id); if (!t.files.includes('content/tab.js') || (o.documentId && o.documentId !== t.documentId)) throw new Error('Could not establish connection. Receiving end does not exist.'); t.messages.push(m); },
        onUpdated: self.onUpdated, onRemoved: new Event1(),
      },
      // Chrome's own mouse and keyboard; `noDebugger`: it refuses, as it does when another tool holds the tab
      debugger: {
        attach: async ({ tabId }: { tabId: number }) => { if (self.noDebugger) throw new Error('Cannot attach to this target.'); self.held.add(tabId); },
        detach: async ({ tabId }: { tabId: number }) => { self.held.delete(tabId); },
        sendCommand: async ({ tabId }: { tabId: number }, method: string, p: any = {}) => {
          if (!self.held.has(tabId)) throw new Error('Debugger is not attached to the tab.');
          const t = self.tab(tabId);
          self.input.push([method, p]);
          if (method === 'Input.dispatchMouseEvent' && p.type === 'mouseReleased') t.dom.clickAt(p.x, p.y);
          if (method === 'Input.insertText') t.dom.insertText(p.text);
          if (method === 'Input.dispatchKeyEvent' && p.type !== 'keyUp') t.dom.key(p.key);
          return {};
        },
      },
      tabGroups: {
        TAB_GROUP_ID_NONE: -1,
        get: async (g: number) => { const x = self.groups.get(g); if (!x) throw new Error('No group'); return { id: g, windowId: 1, ...x }; },
        query: async (q: { title?: string }) => [...self.groups].filter(([, g]) => q.title === undefined || g.title === q.title).map(([id, g]) => ({ id, windowId: 1, ...g })),
        update: async (g: number, o: any) => { Object.assign(self.groups.get(g)!, o); },
      },
      scripting: {
        getRegisteredContentScripts: async ({ ids }: { ids: string[] }) => self.registered.filter((r) => ids.includes(r.id)),
        registerContentScripts: async (r: any[]) => { self.registered.push(...r); },
        unregisterContentScripts: async ({ ids }: { ids: string[] }) => { self.registered = self.registered.filter((r) => !ids.includes(r.id)); },
        executeScript: async ({ target, func, args = [], files }: any) => {
          const t = self.tab(target.tabId);
          if (!self.may(t.url)) throw new Error('Cannot access contents of the page. Extension manifest must request permission to access the respective host.');
          if (target.documentIds && !target.documentIds.includes(t.documentId)) throw new Error(`No document with id ${target.documentIds[0]} in tab with id ${t.id}`);
          if (files) { t.files.push(...files); return [{ documentId: t.documentId, frameId: 0, result: null }]; }
          const documentId = t.documentId;
          const result = func === pageTools ? await pageToolsFromText(args[0], t.dom) : func === clickAt ? (t.dom.clickAt(args[0], args[1]), true) : func === insertText ? (t.dom.insertText(args[0]), true) : func === pressEnter ? (t.dom.key('Enter'), true) : String(func).replace(/\s/g, '') === '()=>true' ? true : t.url;
          // the script's own page went away under it: Chrome answers with nothing
          if (t.documentId !== documentId) throw new Error('Frame was removed.');
          return [{ documentId, frameId: 0, result }];
        },
      },
      downloads: Object.fromEntries(['pause', 'resume', 'cancel', 'removeFile'].map((k) => [k, async (id: number) => { self.downloadLog.push(`${k} ${id}`); }]).concat([['erase', async ({ id }: any) => { self.downloadLog.push(`erase ${id}`); }]])),
    };
  }
}
export function useChrome(): FakeChrome { const c = new FakeChrome(); (globalThis as any).chrome = c.api(); return c; }

/** the side panel's end of the port, for an app under test */
export function openPanel(app: { onConnect(p: any): void }, sender: any = { id: ID, url: `chrome-extension://${ID}/panel.html` }) {
  const onMessage = new Event1(), onDisconnect = new Event1();
  const seen: any[] = [];
  const waiting = new Map<number, (m: any) => void>();
  let n = 0, closed = false;
  const watchers = new Set<() => void>();
  const port = { name: 'labib-panel', sender, onMessage, onDisconnect, disconnect: () => { closed = true; }, postMessage: (m: any) => { const x = structuredClone(m); seen.push(x); if (x.t === 'reply') { waiting.get(x.id)?.(x); waiting.delete(x.id); } for (const w of [...watchers]) w(); } };
  app.onConnect(port);
  const ask = (m: any) => new Promise<any>((resolve, reject) => { const id = ++n; waiting.set(id, (r) => (r.ok ? resolve(r.value) : reject(Object.assign(new Error(r.error.message ?? r.error.code), r.error)))); onMessage.fire({ ...m, id }); });
  const panel = {
    seen, get closed() { return closed; },
    get state() { return seen.filter((m) => m.t === 'state').at(-1)?.state; },
    call: (name: string, args?: unknown) => ask({ t: 'call', name, args }),
    rpc: (method: string, params?: unknown) => ask({ t: 'rpc', method, params }),
    /** waits for the panel's state to say so */
    until: <T>(f: (s: any) => T, ms = 15_000): Promise<NonNullable<T>> => new Promise((resolve, reject) => {
      const timer = setTimeout(() => { watchers.delete(look); reject(new Error(`still waiting: ${f.toString()}\n${JSON.stringify({ ...panel.state, cloud: undefined }, null, 1)}`)); }, ms);
      const look = () => { const v = panel.state && f(panel.state); if (v) { clearTimeout(timer); watchers.delete(look); resolve(v as NonNullable<T>); } };
      watchers.add(look); look();
    }),
    close: () => onDisconnect.fire(port),
  };
  return panel;
}
export const tick = (ms = 0) => new Promise<void>((r) => { setTimeout(r, ms); });

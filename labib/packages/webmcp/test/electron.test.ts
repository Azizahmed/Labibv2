/* eslint-disable @typescript-eslint/no-explicit-any */
import { mkdtempSync, rmSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  windows: [] as any[],
  views: [] as any[],
  session: null as any,
  contentSize: [0, 0] as [number, number],
}));

vi.mock('electron', async () => {
  const { EventEmitter: EE } = await import('node:events');
  class FakeWebContents extends EE {
    mainFrame = { id: 1 };
    url = '';
    title = '';
    loading = false;
    destroyed = false;
    muted = false;
    windowOpenHandler: ((details: { url: string }) => any) | null = null;
    ipc = {
      listeners: new Map<string, (...a: any[]) => void>(),
      handlers: new Map<string, (...a: any[]) => any>(),
      on: (ch: string, fn: (...a: any[]) => void) => { this.ipc.listeners.set(ch, fn); },
      handle: (ch: string, fn: (...a: any[]) => any) => { this.ipc.handlers.set(ch, fn); },
    };
    navigationHistory = {
      canGoBack: () => false,
      canGoForward: () => false,
      goBack: vi.fn(),
      goForward: vi.fn(),
    };
    setAudioMuted = vi.fn((m: boolean) => { this.muted = m; });
    setWindowOpenHandler = vi.fn((fn: (details: { url: string }) => any) => { this.windowOpenHandler = fn; });
    loadURL = vi.fn(async (url: string) => {
      this.url = url;
      this.title = 'Research Page';
      this.emit('did-navigate', {}, url, 200);
      // emit a tool report so settle() finishes in QUIET_MS instead of SETTLE_MS
      const fn = this.ipc.listeners.get('labib:webmcp');
      if (url.includes('plain-news')) {
        fn?.({ senderFrame: this.mainFrame }, 'ready', 'polyfill');
      } else {
        fn?.({ senderFrame: this.mainFrame }, 'tools', [{ name: 'ping', description: 'Ping' }]);
      }
    });
    getURL = () => this.url;
    getTitle = () => this.title;
    isLoading = () => this.loading;
    isDestroyed = () => this.destroyed;
    isFocused = () => false;
    getZoomFactor = () => 1;
    close = vi.fn(() => {
      if (this.destroyed) return;
      this.destroyed = true;
      this.emit('destroyed');
    });
    send = vi.fn();
    reload = vi.fn();
    stop = vi.fn();
    executeJavaScriptInIsolatedWorld = vi.fn();
    sendInputEvent = vi.fn();
    insertText = vi.fn();
  }

  class FakeWebContentsView {
    webContents = new FakeWebContents();
    bounds: any = null;
    radius = 0;
    setBounds = vi.fn((b: any) => { this.bounds = b; });
    setBorderRadius = vi.fn((r: number) => { this.radius = r; });
    constructor(public options: any) { state.views.push(this); }
  }

  class FakeBaseWindow extends EE {
    visible = false;
    minimized = false;
    destroyed = false;
    skipTaskbar: boolean;
    title: string;
    children: any[] = [];
    contentView = {
      addChildView: vi.fn((v: any) => { this.children.push(v); }),
      removeChildView: vi.fn((v: any) => { this.children = this.children.filter((x) => x !== v); }),
    };
    constructor(public options: any) {
      super();
      this.visible = !!options?.show;
      this.skipTaskbar = !!options?.skipTaskbar;
      this.title = options?.title ?? '';
      state.windows.push(this);
    }
    getContentSize = () => state.contentSize;
    setTitle = vi.fn((t: string) => { this.title = t; });
    isDestroyed = () => this.destroyed;
    isVisible = () => !this.destroyed && this.visible;
    isMinimized = () => this.minimized;
    restore = vi.fn(() => { this.minimized = false; });
    show = vi.fn(() => { this.visible = true; this.emit('show'); });
    showInactive = vi.fn(() => { this.visible = true; this.emit('show'); });
    hide = vi.fn(() => { this.visible = false; this.emit('hide'); });
    focus = vi.fn();
    setSkipTaskbar = vi.fn((v: boolean) => { this.skipTaskbar = v; });
    flashFrame = vi.fn();
    destroy = vi.fn(() => {
      if (this.destroyed) return;
      this.destroyed = true;
      this.visible = false;
      this.emit('closed');
    });
  }

  class FakeSession extends EE {
    setPermissionRequestHandler = vi.fn();
    setPermissionCheckHandler = vi.fn();
  }

  return {
    BaseWindow: FakeBaseWindow,
    WebContentsView: FakeWebContentsView,
    session: {
      fromPartition: vi.fn(() => {
        if (!state.session) state.session = new FakeSession();
        return state.session;
      }),
    },
    app: { focus: vi.fn() },
  };
});

import { createElectronBrowser } from '../src/electron';

describe('createElectronBrowser (background research tabs)', () => {
  let dataDir: string;

  beforeEach(() => {
    state.windows = [];
    state.views = [];
    state.session = null;
    state.contentSize = [0, 0];
    dataDir = mkdtempSync(join(tmpdir(), 'labib-webmcp-electron-'));
  });

  afterEach(() => {
    rmSync(dataDir, { recursive: true, force: true });
  });

  it('opens pages silently in the background without showing windows, taskbar entries, audio, popups, or downloads', async () => {
    const browser = createElectronBrowser({ dataDir, lang: () => 'en' });
    const tab = await browser.open('https://example.com/search', { label: 'Researcher' });

    expect(tab.id).toBe('1');
    expect(state.windows).toHaveLength(1);
    const own = state.windows[0]!;
    const view = state.views[0]!;
    const wc = view.webContents;

    // window stays hidden and off the taskbar
    expect(own.options.show).toBe(false);
    expect(own.options.skipTaskbar).toBe(true);
    expect(own.show).not.toHaveBeenCalled();
    expect(own.showInactive).not.toHaveBeenCalled();
    expect(own.isVisible()).toBe(false);

    // viewport falls back to full desktop dimensions even when unshown getContentSize() is [0, 0]
    expect(view.bounds).toEqual({ x: 0, y: 0, width: 1180, height: 840 });

    // audio is muted while hidden
    expect(wc.muted).toBe(true);

    // popups are suppressed while hidden
    expect(wc.windowOpenHandler?.({ url: 'https://popup.example/' })).toEqual({ action: 'deny' });

    // automatic downloads are cancelled while hidden so no Save As dialog pops up
    const item = { cancel: vi.fn() };
    state.session.emit('will-download', {}, item, wc);
    expect(item.cancel).toHaveBeenCalledTimes(1);

    await browser.close(tab.id);
  });

  it('unmutes and allows popups/downloads when explicitly docked or popped out into a window, then re-hides on undock', async () => {
    const host: any = new EventEmitter();
    host.isDestroyed = () => false;
    host.contentView = { addChildView: vi.fn(), removeChildView: vi.fn() };
    host.webContents = { getZoomFactor: () => 1, focus: vi.fn() };
    host.flashFrame = vi.fn();

    const browser = createElectronBrowser({ dataDir, lang: () => 'en', mainWindow: () => host });
    const tab = await browser.open('https://example.com/', { label: 'Researcher' });
    const own = state.windows[0]!;
    const wc = state.views[0]!.webContents;

    // docking into the Browser tab keeps own hidden, unmutes audio, and permits popups/downloads
    expect(await browser.dock(tab.id, { bounds: { x: 10, y: 20, width: 500, height: 600 }, radius: 10 })).toBe(true);
    expect(own.isVisible()).toBe(false);
    expect(wc.muted).toBe(false);
    expect(wc.windowOpenHandler?.({ url: 'https://accounts.example/login' })).toMatchObject({ action: 'allow' });
    const dockedDownload = { cancel: vi.fn() };
    state.session.emit('will-download', {}, dockedDownload, wc);
    expect(dockedDownload.cancel).not.toHaveBeenCalled();

    // undocking returns the tab to the silent background
    expect(await browser.dock(null)).toBe(true);
    expect(own.isVisible()).toBe(false);
    expect(wc.muted).toBe(true);
    expect(wc.windowOpenHandler?.({ url: 'https://popup.example/' })).toEqual({ action: 'deny' });

    // explicit "Open in its own window" restores taskbar presence, shows the window, and unmutes
    expect(await browser.nav(tab.id, 'window')).toBe(true);
    expect(own.setSkipTaskbar).toHaveBeenCalledWith(false);
    expect(own.show).toHaveBeenCalledTimes(1);
    expect(own.isVisible()).toBe(true);
    expect(wc.muted).toBe(false);

    await browser.close(tab.id);
  });

  it('does not stall for 2.5s on normal pages that offer zero WebMCP tools, and closes promptly on destroyed', async () => {
    const browser = createElectronBrowser({ dataDir, lang: () => 'en' });
    const t0 = Date.now();
    const tab = await browser.open('https://plain-news.example/', { label: 'Researcher' });
    // Override loadURL behavior for a second tab that emits no tools (only preload ready)
    const openMs = Date.now() - t0;
    expect(openMs).toBeLessThan(1200);

    const closeStart = Date.now();
    await browser.close(tab.id);
    expect(Date.now() - closeStart).toBeLessThan(200);
  });
});

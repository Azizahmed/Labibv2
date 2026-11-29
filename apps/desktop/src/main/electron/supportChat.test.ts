import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface MockView {
  visible: boolean;
  bounds: unknown;
  radius: number;
  closed: boolean;
  loadedUrls: string[];
  execCalls: string[];
  focused: boolean;
  setBackgroundColor: () => void;
  setVisible: (v: boolean) => void;
  getVisible: () => boolean;
  setBounds: (b: unknown) => void;
  setBorderRadius: (r: number) => void;
  webContents: {
    setWindowOpenHandler: () => void;
    on: (ev: string, fn: (...args: unknown[]) => void) => void;
    loadURL: (url: string) => Promise<void>;
    executeJavaScript: (js: string) => Promise<unknown>;
    isDestroyed: () => boolean;
    close: () => void;
    isFocused: () => boolean;
    focus: () => void;
  };
}

const h = vi.hoisted(() => {
  const listeners = new Map<string, (e: { sender: unknown }, payload: unknown) => void>();
  const views: MockView[] = [];
  const removedViews: MockView[] = [];
  const sent: { channel: string; payload: unknown }[] = [];
  let unreadValue = 0;

  const win = {
    isDestroyed: () => false,
    once: () => undefined,
    contentView: {
      addChildView: () => undefined,
      removeChildView: (v: MockView) => { removedViews.push(v); },
    },
    webContents: {
      getZoomFactor: () => 1,
      isLoading: () => false,
      focus: () => undefined,
      send: (channel: string, payload: unknown) => { sent.push({ channel, payload }); },
    },
  };

  return { listeners, views, removedViews, sent, win, getUnread: () => unreadValue, setUnread: (n: number) => { unreadValue = n; } };
});

vi.mock('electron', () => {
  class FakeWebContentsView {
    visible = false;
    bounds: unknown = null;
    radius = 0;
    closed = false;
    loadedUrls: string[] = [];
    execCalls: string[] = [];
    focused = false;
    webContents = {
      setWindowOpenHandler: () => undefined,
      on: () => undefined,
      loadURL: (url: string) => { this.loadedUrls.push(url); return Promise.resolve(); },
      executeJavaScript: (js: string) => { this.execCalls.push(js); return Promise.resolve(h.getUnread()); },
      isDestroyed: () => this.closed,
      close: () => { this.closed = true; },
      isFocused: () => this.focused,
      focus: () => { this.focused = true; },
    };
    constructor() { h.views.push(this); }
    setBackgroundColor() { /* noop */ }
    setVisible(v: boolean) { this.visible = v; if (!v) this.focused = false; }
    getVisible() { return this.visible; }
    setBounds(b: unknown) { this.bounds = b; }
    setBorderRadius(r: number) { this.radius = r; }
  }
  return {
    BrowserWindow: { fromWebContents: (sender: unknown) => (sender === h.win.webContents ? h.win : null) },
    WebContentsView: FakeWebContentsView,
    app: { getVersion: () => '1.0.0-test' },
    ipcMain: { on: (channel: string, fn: (e: { sender: unknown }, payload: unknown) => void) => { h.listeners.set(channel, fn); } },
    nativeTheme: { shouldUseDarkColors: false },
    session: {
      fromPartition: () => ({
        setPermissionRequestHandler: () => undefined,
        setPermissionCheckHandler: () => undefined,
      }),
    },
    shell: { openExternal: () => Promise.resolve() },
  };
});

vi.mock('./window', () => ({
  browserMayOpen: () => true,
  mainWindow: () => h.win,
  showMainWindow: () => h.win,
}));

describe('supportChat idle view cleanup', async () => {
  const { registerSupportChatIpc, SUPPORT_IDLE_MS } = await import('./supportChat');
  registerSupportChatIpc();
  const sendPanel = (payload: Record<string, unknown>) => h.listeners.get('appubot:supportPanel')?.({ sender: h.win.webContents }, payload);

  beforeEach(() => {
    vi.useFakeTimers();
    h.views.length = 0;
    h.removedViews.length = 0;
    h.sent.length = 0;
    h.setUnread(0);
  });

  afterEach(() => {
    // Ensure any lingering view is collapsed and destroyed between tests
    sendPanel({ open: false });
    vi.advanceTimersByTime(SUPPORT_IDLE_MS + 1000);
    vi.useRealTimers();
  });

  it('keeps the view alive briefly while collapsed, cancels destroy on re-open, and destroys after SUPPORT_IDLE_MS', async () => {
    sendPanel({ open: true, bounds: { x: 10, y: 20, width: 380, height: 600 }, radius: 15, user: { email: 'a@b.com', name: 'Ada' } });
    expect(h.views).toHaveLength(1);
    const first = h.views[0]!;
    expect(first.visible).toBe(true);
    expect(first.closed).toBe(false);
    expect(first.loadedUrls[0]).toContain('a%40b.com');

    // Collapse: hidden, unread poll runs, not destroyed yet
    sendPanel({ open: false });
    expect(first.visible).toBe(false);
    expect(first.closed).toBe(false);
    await vi.advanceTimersByTimeAsync(SUPPORT_IDLE_MS - 10_000);
    expect(first.closed).toBe(false);
    expect(first.execCalls.length).toBeGreaterThan(0);

    // Re-open before idle timeout: cancels destroy timer and reuses the same view
    sendPanel({ open: true, bounds: { x: 10, y: 20, width: 380, height: 600 }, radius: 15 });
    expect(h.views).toHaveLength(1);
    expect(first.visible).toBe(true);
    await vi.advanceTimersByTimeAsync(SUPPORT_IDLE_MS + 60_000);
    expect(first.closed).toBe(false);

    // Collapse again and wait the full idle timeout: view is destroyed and polling stops
    sendPanel({ open: false });
    const execBeforeDestroy = first.execCalls.length;
    await vi.advanceTimersByTimeAsync(SUPPORT_IDLE_MS);
    expect(first.closed).toBe(true);
    expect(h.removedViews).toContain(first);
    const execAtDestroy = first.execCalls.length;
    expect(execAtDestroy).toBeGreaterThan(execBeforeDestroy);

    // No further polling after destroy
    await vi.advanceTimersByTimeAsync(30_000);
    expect(first.execCalls.length).toBe(execAtDestroy);

    // Re-open after destroy: transparently creates a new view and preserves last user info
    sendPanel({ open: true, bounds: { x: 10, y: 20, width: 380, height: 600 }, radius: 15 });
    expect(h.views).toHaveLength(2);
    const second = h.views[1]!;
    expect(second.visible).toBe(true);
    expect(second.closed).toBe(false);
    expect(second.loadedUrls[0]).toContain('a%40b.com');
  });
});

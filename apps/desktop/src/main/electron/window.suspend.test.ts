import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  type Listener = (...args: unknown[]) => void;
  class MiniEmitter {
    private listeners = new Map<string, Set<Listener>>();
    on(event: string, fn: Listener): this {
      let set = this.listeners.get(event);
      if (!set) { set = new Set(); this.listeners.set(event, set); }
      set.add(fn);
      return this;
    }
    once(event: string, fn: Listener): this {
      const wrap: Listener = (...args) => { this.off(event, wrap); fn(...args); };
      return this.on(event, wrap);
    }
    off(event: string, fn: Listener): this {
      this.listeners.get(event)?.delete(fn);
      return this;
    }
    emit(event: string, ...args: unknown[]): boolean {
      const set = this.listeners.get(event);
      if (!set || !set.size) return false;
      for (const fn of [...set]) fn(...args);
      return true;
    }
  }

  class FakeWebContents extends MiniEmitter {
    audible = false;
    zoom = 0;
    url = 'file:///renderer/index.html';
    setWindowOpenHandler = vi.fn();
    getURL = () => this.url;
    getZoomLevel = () => this.zoom;
    setZoomLevel = vi.fn((z: number) => { this.zoom = z; });
    isCurrentlyAudible = () => this.audible;
  }

  class FakeBrowserWindow extends MiniEmitter {
    opts: Record<string, unknown>;
    visible = false;
    destroyed = false;
    minimized = false;
    maximized = false;
    fullScreen = false;
    bounds = { x: 100, y: 120, width: 1040, height: 760 };
    webContents = new FakeWebContents();
    showCount = 0;
    focusCount = 0;
    destroyCount = 0;
    maximizeCount = 0;

    constructor(opts: Record<string, unknown>) {
      super();
      this.opts = opts;
      if (typeof opts.x === 'number' && typeof opts.y === 'number' && typeof opts.width === 'number' && typeof opts.height === 'number') {
        this.bounds = { x: opts.x, y: opts.y, width: opts.width, height: opts.height };
      }
      state.instances.push(this);
    }

    isDestroyed = () => this.destroyed;
    isVisible = () => !this.destroyed && this.visible;
    isMinimized = () => this.minimized;
    isMaximized = () => this.maximized;
    isFullScreen = () => this.fullScreen;
    getNormalBounds = () => ({ ...this.bounds });
    setOpacity = vi.fn();
    setIgnoreMouseEvents = vi.fn();
    loadURL = vi.fn(async () => undefined);
    loadFile = vi.fn(async () => undefined);

    show = vi.fn(() => {
      if (this.destroyed) return;
      this.visible = true;
      this.showCount++;
      this.emit('show');
    });

    showInactive = vi.fn(() => {
      if (this.destroyed) return;
      this.visible = true;
    });

    hide = vi.fn(() => {
      if (this.destroyed) return;
      this.visible = false;
      this.emit('hide');
    });

    maximize = vi.fn(() => {
      if (this.destroyed) return;
      this.maximized = true;
      this.maximizeCount++;
    });

    restore = vi.fn(() => {
      this.minimized = false;
    });

    focus = vi.fn(() => {
      this.focusCount++;
    });

    close = vi.fn(() => {
      if (this.destroyed) return;
      let prevented = false;
      this.emit('close', { preventDefault: () => { prevented = true; } });
      if (!prevented) this.destroy();
    });

    destroy = vi.fn(() => {
      if (this.destroyed) return;
      this.destroyed = true;
      this.visible = false;
      this.destroyCount++;
      this.emit('closed');
    });
  }

  const state = {
    userData: '',
    isPackaged: true,
    instances: [] as FakeBrowserWindow[],
    appFocus: vi.fn(),
  };

  return { FakeBrowserWindow, state };
});

vi.mock('electron', () => ({
  BrowserWindow: h.FakeBrowserWindow,
  app: {
    get isPackaged() { return h.state.isPackaged; },
    getPath: () => h.state.userData,
    getAppPath: () => h.state.userData,
    focus: h.state.appFocus,
  },
  nativeTheme: { shouldUseDarkColors: false },
  screen: {
    getCursorScreenPoint: () => ({ x: 500, y: 500 }),
    getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }),
    getAllDisplays: () => [{ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }],
  },
  shell: { openExternal: vi.fn() },
}));

const winMod = await import('./window');

describe('main window hidden suspension', () => {
  let prevCapture: string | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    prevCapture = process.env.APPUBOT_DEV_CAPTURE;
    delete process.env.APPUBOT_DEV_CAPTURE;
    h.state.userData = mkdtempSync(join(tmpdir(), 'labib-win-suspend-'));
    h.state.isPackaged = false;
    h.state.instances.length = 0;
    h.state.appFocus.mockClear();
    winMod.unmarkQuitting();
    winMod.onCanSuspend(null);
    winMod.onBeforeSuspend(null);
  });

  afterEach(() => {
    const existing = winMod.mainWindow();
    if (existing) existing.destroy();
    winMod.unmarkQuitting();
    winMod.onCanSuspend(null);
    winMod.onBeforeSuspend(null);
    if (prevCapture === undefined) delete process.env.APPUBOT_DEV_CAPTURE;
    else process.env.APPUBOT_DEV_CAPTURE = prevCapture;
    vi.useRealTimers();
    rmSync(h.state.userData, { recursive: true, force: true });
  });

  it('destroys a hidden window after HIDE_SUSPEND_MS and clears mainWindow()', () => {
    const beforeSuspend = vi.fn();
    winMod.onBeforeSuspend(beforeSuspend);

    const w = winMod.showMainWindow() as unknown as InstanceType<typeof h.FakeBrowserWindow>;
    expect(w.isVisible()).toBe(true);

    // closing hides the window instead of quitting
    w.close();
    expect(w.isVisible()).toBe(false);
    expect(w.isDestroyed()).toBe(false);

    vi.advanceTimersByTime(winMod.HIDE_SUSPEND_MS - 1);
    expect(w.isDestroyed()).toBe(false);
    expect(winMod.mainWindow()).toBe(w);

    vi.advanceTimersByTime(1);
    expect(beforeSuspend).toHaveBeenCalledTimes(1);
    expect(beforeSuspend).toHaveBeenCalledWith(w);
    expect(w.isDestroyed()).toBe(true);
    expect(winMod.mainWindow()).toBeNull();
  });

  it('cancels the suspend timer when shown before HIDE_SUSPEND_MS', () => {
    const w = winMod.showMainWindow() as unknown as InstanceType<typeof h.FakeBrowserWindow>;
    w.close();
    expect(w.isVisible()).toBe(false);

    vi.advanceTimersByTime(winMod.HIDE_SUSPEND_MS / 2);
    expect(w.isDestroyed()).toBe(false);

    winMod.showMainWindow();
    expect(w.isVisible()).toBe(true);

    vi.advanceTimersByTime(winMod.HIDE_SUSPEND_MS * 3);
    expect(w.isDestroyed()).toBe(false);
    expect(winMod.mainWindow()).toBe(w);

    // hiding again starts a fresh countdown
    w.hide();
    vi.advanceTimersByTime(winMod.HIDE_SUSPEND_MS - 1);
    expect(w.isDestroyed()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(w.isDestroyed()).toBe(true);
    expect(winMod.mainWindow()).toBeNull();
  });

  it('defers suspension and retries when canSuspend() returns false (or throws)', () => {
    let allowed = false;
    const checks = vi.fn(() => allowed);
    winMod.onCanSuspend(checks);

    const w = winMod.showMainWindow() as unknown as InstanceType<typeof h.FakeBrowserWindow>;
    w.close();

    vi.advanceTimersByTime(winMod.HIDE_SUSPEND_MS);
    expect(checks).toHaveBeenCalledTimes(1);
    expect(w.isDestroyed()).toBe(false);

    // still blocked on second tick
    vi.advanceTimersByTime(winMod.HIDE_SUSPEND_MS);
    expect(checks).toHaveBeenCalledTimes(2);
    expect(w.isDestroyed()).toBe(false);

    // throwing is treated as not allowed
    winMod.onCanSuspend(() => { throw new Error('boom'); });
    vi.advanceTimersByTime(winMod.HIDE_SUSPEND_MS);
    expect(w.isDestroyed()).toBe(false);

    // once allowed, next retry suspends cleanly
    allowed = true;
    winMod.onCanSuspend(checks);
    vi.advanceTimersByTime(winMod.HIDE_SUSPEND_MS);
    expect(w.isDestroyed()).toBe(true);
    expect(winMod.mainWindow()).toBeNull();
  });

  it('defers suspension while audio is playing in the hidden window', () => {
    const w = winMod.showMainWindow() as unknown as InstanceType<typeof h.FakeBrowserWindow>;
    w.webContents.audible = true;
    w.close();

    vi.advanceTimersByTime(winMod.HIDE_SUSPEND_MS);
    expect(w.isDestroyed()).toBe(false);

    w.webContents.audible = false;
    vi.advanceTimersByTime(winMod.HIDE_SUSPEND_MS);
    expect(w.isDestroyed()).toBe(true);
    expect(winMod.mainWindow()).toBeNull();
  });

  it('never destroys via suspend when headless (APPUBOT_DEV_CAPTURE)', () => {
    h.state.isPackaged = false;
    process.env.APPUBOT_DEV_CAPTURE = '/tmp/capture.png';
    expect(winMod.isHeadless()).toBe(true);

    const w = winMod.createMainWindow({ hidden: true }) as unknown as InstanceType<typeof h.FakeBrowserWindow>;
    w.hide();

    vi.advanceTimersByTime(winMod.HIDE_SUSPEND_MS * 5);
    expect(w.isDestroyed()).toBe(false);
    expect(winMod.mainWindow()).toBe(w);
  });

  it('never destroys via suspend when quitting, and re-arms if quitting is unmarked while hidden', () => {
    const w = winMod.showMainWindow() as unknown as InstanceType<typeof h.FakeBrowserWindow>;
    w.close();

    winMod.markQuitting();
    vi.advanceTimersByTime(winMod.HIDE_SUSPEND_MS * 5);
    expect(w.isDestroyed()).toBe(false);
    expect(winMod.mainWindow()).toBe(w);

    // update install failed to quit -> unmarkQuitting re-arms suspend for the hidden window
    winMod.unmarkQuitting();
    vi.advanceTimersByTime(winMod.HIDE_SUSPEND_MS - 1);
    expect(w.isDestroyed()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(w.isDestroyed()).toBe(true);
    expect(winMod.mainWindow()).toBeNull();
  });

  it('arms the suspend timer when started with { hidden: true } without overwriting saved window state', () => {
    const stateFile = join(h.state.userData, 'window-state.json');
    const saved = { bounds: { x: 220, y: 140, width: 1200, height: 800 }, maximized: true };
    writeFileSync(stateFile, JSON.stringify(saved));

    const w = winMod.createMainWindow({ hidden: true }) as unknown as InstanceType<typeof h.FakeBrowserWindow>;
    expect(w.isVisible()).toBe(false);

    vi.advanceTimersByTime(winMod.HIDE_SUSPEND_MS - 1);
    expect(w.isDestroyed()).toBe(false);

    vi.advanceTimersByTime(1);
    expect(w.isDestroyed()).toBe(true);
    expect(winMod.mainWindow()).toBeNull();
    expect(JSON.parse(readFileSync(stateFile, 'utf8'))).toEqual(saved);
  });

  it('cancels the { hidden: true } suspend timer if shown before timeout', () => {
    const w = winMod.createMainWindow({ hidden: true }) as unknown as InstanceType<typeof h.FakeBrowserWindow>;
    vi.advanceTimersByTime(winMod.HIDE_SUSPEND_MS / 2);

    winMod.showMainWindow();
    expect(w.isVisible()).toBe(true);

    vi.advanceTimersByTime(winMod.HIDE_SUSPEND_MS * 3);
    expect(w.isDestroyed()).toBe(false);
  });

  it('recreates the window cleanly on showMainWindow() with saved bounds, maximized state, and onWindowCreated hooks', () => {
    const created: unknown[] = [];
    const unsubscribe = winMod.onWindowCreated((win) => created.push(win));

    const w1 = winMod.showMainWindow() as unknown as InstanceType<typeof h.FakeBrowserWindow>;
    expect(created).toEqual([w1]);

    // simulate user moving/resizing and maximizing before closing
    w1.bounds = { x: 300, y: 150, width: 1280, height: 820 };
    w1.maximized = true;
    w1.close();

    // suspend fires and tears down w1
    vi.advanceTimersByTime(winMod.HIDE_SUSPEND_MS);
    expect(w1.isDestroyed()).toBe(true);
    expect(winMod.mainWindow()).toBeNull();

    const stateFile = join(h.state.userData, 'window-state.json');
    expect(existsSync(stateFile)).toBe(true);
    expect(JSON.parse(readFileSync(stateFile, 'utf8'))).toEqual({
      bounds: { x: 300, y: 150, width: 1280, height: 820 },
      maximized: true,
    });

    // reopening creates a brand new BrowserWindow with restored bounds & maximized state
    const w2 = winMod.showMainWindow() as unknown as InstanceType<typeof h.FakeBrowserWindow>;
    expect(w2).not.toBe(w1);
    expect(h.state.instances).toHaveLength(2);
    expect(winMod.mainWindow()).toBe(w2);
    expect(w2.bounds).toEqual({ x: 300, y: 150, width: 1280, height: 820 });
    expect(w2.maximizeCount).toBe(1);
    expect(w2.showCount).toBe(1);
    expect(w2.focusCount).toBe(1);
    expect(w2.isVisible()).toBe(true);
    expect(created).toEqual([w1, w2]);

    // ready-to-show after showMainWindow() must not redundantly re-maximize/re-show
    w2.emit('ready-to-show');
    expect(w2.maximizeCount).toBe(1);
    expect(w2.showCount).toBe(1);

    // unsubscribe stops future notifications
    unsubscribe();
    w2.close();
    vi.advanceTimersByTime(winMod.HIDE_SUSPEND_MS);
    const w3 = winMod.showMainWindow();
    expect(created).toEqual([w1, w2]);
    expect(w3).not.toBe(w2);
  });
});

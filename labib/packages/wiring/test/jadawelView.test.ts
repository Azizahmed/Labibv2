/* eslint-disable @typescript-eslint/no-explicit-any */
/** An app inside Labib's window (jadawelView.ts), over a pretend Electron: who is signed in, what may open, what is seen. */
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const made = vi.hoisted(() => ({ views: [] as any[], sessions: [] as any[] }));
vi.mock('electron', async () => {
  const { EventEmitter: Events } = await import('node:events');
  class Contents extends Events {
    loaded: string[] = [];
    gone = false;
    zoom = 1;
    opens: any;
    loadURL = vi.fn(async (url: string) => { this.loaded.push(url); });
    executeJavaScriptInIsolatedWorld = vi.fn(async () => true);
    setWindowOpenHandler = (fn: any) => { this.opens = fn; };
    isDestroyed = () => this.gone;
    isFocused = () => false;
    getZoomFactor = () => this.zoom;
    setZoomFactor = (z: number) => { this.zoom = z; };
    close = () => { this.gone = true; };
  }
  return {
    ipcMain: { on: vi.fn() },
    session: { fromPartition: (name: string) => {
      const s = { name, cookies: { set: vi.fn(async () => undefined) }, getUserAgent: () => 'Chrome/1', setUserAgent: vi.fn(), setPermissionRequestHandler: vi.fn(), setPermissionCheckHandler: vi.fn(), clearStorageData: vi.fn(async () => undefined) };
      made.sessions.push(s);
      return s;
    } },
    WebContentsView: class { webContents = new Contents(); seen = false; bounds: any; setVisible = (v: boolean) => { this.seen = v; }; setBounds = (b: any) => { this.bounds = b; }; setBorderRadius = vi.fn(); constructor(public options: any) { made.views.push(this); } },
  };
});
const { createAppView } = await import('../src/jadawelView');

const AT = 'https://app.jadawl.site', APP = `${AT}/page/7`, OTHER = `${AT}/page/8`;
const bounds = { x: 10, y: 20, width: 800, height: 600 };
let who: string | undefined, language: 'ar' | 'en', states: string[], window: any, signIn: any, outside: string[], it_: ReturnType<typeof createAppView>;
const view = () => made.views.at(-1);
const wc = () => view().webContents;
const settle = () => vi.advanceTimersByTimeAsync(1000);
/** the browser follows the pass to the app */
const lands = async (path = '/page/7', status = 200) => { wc().emit('did-navigate', {}, AT + path, status); await settle(); };

beforeEach(() => {
  vi.useFakeTimers();
  made.views.length = made.sessions.length = 0;
  who = 'a@example.com'; language = 'ar'; states = []; outside = [];
  window = Object.assign(new EventEmitter(), { webContents: Object.assign(new EventEmitter(), { isDestroyed: () => false, getZoomFactor: () => 1.25, focus: vi.fn(), send: (_c: string, m: { state: string }) => { if (states.at(-1) !== m.state) states.push(m.state); } }), isDestroyed: () => false, contentView: { addChildView: vi.fn(), removeChildView: vi.fn() } });
  signIn = vi.fn(async (next: string) => `${AT}/labib#pass=p&next=${next}`);
  it_ = createAppView({ origin: AT, version: '1.2.3', language: () => language, mainWindow: () => window, account: () => who, signIn, openExternal: async (u) => { outside.push(u); } });
});
afterEach(() => { it_.close(); vi.useRealTimers(); });

describe('an app inside the window', () => {
  it('signs the person in once, and is seen only when it has drawn', async () => {
    it_.call({ op: 'open', url: APP, bounds, radius: 12 });
    await settle();
    expect(signIn).toHaveBeenCalledWith('/page/7');
    expect(wc().loaded).toEqual([`${AT}/labib#pass=p&next=/page/7`]);
    expect(view().seen).toBe(false);
    wc().emit('did-navigate', {}, `${AT}/labib`, 200);
    await lands();
    expect(states).toEqual(['loading', 'ready']);
    expect(view().seen).toBe(true);
    expect(view().bounds).toEqual({ x: 13, y: 25, width: 1000, height: 750 }); // the window's zoom
    it_.call({ op: 'open', url: OTHER, bounds });
    await lands('/page/8');
    expect(signIn).toHaveBeenCalledTimes(1);
    expect(wc().loaded.at(-1)).toBe(OTHER);
  });

  it('keeps its sign-in in memory only, under Labib’s name', async () => {
    it_.call({ op: 'open', url: APP, bounds });
    await settle();
    expect(made.sessions[0].name).not.toMatch(/^persist:/);
    expect(made.sessions[0].setUserAgent).toHaveBeenCalledWith('Chrome/1 LabibApp/1.2.3');
    expect(view().options.webPreferences).toMatchObject({ sandbox: true, contextIsolation: true, nodeIntegration: false });
  });

  it('opens in the window’s language, and again when that changes', async () => {
    it_.call({ op: 'open', url: APP, bounds });
    await lands();
    expect(made.sessions[0].cookies.set).toHaveBeenLastCalledWith(expect.objectContaining({ url: AT, name: 'i18n-language', value: 'ar', secure: true }));
    const before = wc().loaded.length;
    it_.call({ op: 'open', url: APP, bounds });
    await settle();
    expect(wc().loaded).toHaveLength(before); // only moved
    language = 'en';
    it_.call({ op: 'open', url: APP, bounds });
    await settle();
    expect(made.sessions[0].cookies.set).toHaveBeenLastCalledWith(expect.objectContaining({ value: 'en' }));
    expect(wc().loaded).toHaveLength(before + 1);
  });

  it('opens nothing but an app, and sends other addresses to the browser', async () => {
    for (const url of ['https://elsewhere.example/page/7', `${AT}/dashboard`, 'javascript:1']) it_.call({ op: 'open', url, bounds });
    expect(made.views).toHaveLength(0);
    it_.call({ op: 'open', url: APP, bounds });
    await lands();
    const go = (url: string) => { const e = { url, preventDefault: vi.fn() }; wc().emit('will-navigate', e); return e.preventDefault.mock.calls.length === 0; };
    expect(go(OTHER)).toBe(true);
    expect(go(`${AT}/dashboard`)).toBe(false);
    expect(wc().opens({ url: 'https://elsewhere.example/' })).toEqual({ action: 'deny' });
    expect(wc().opens({ url: 'file:///c:/x' })).toEqual({ action: 'deny' });
    expect(outside).toEqual([`${AT}/dashboard`, 'https://elsewhere.example/']);
  });

  it('never loads an address that isn’t Jadawel’s sign-in', async () => {
    signIn.mockResolvedValue('https://elsewhere.example/labib#pass=p');
    it_.call({ op: 'open', url: APP, bounds });
    await settle();
    expect(wc().loaded).toEqual([]);
    expect(states.at(-1)).toBe('failed');
  });

  it('says what is wrong, and shows nothing then', async () => {
    it_.call({ op: 'open', url: APP, bounds });
    await lands('/page/7', 404);
    expect([states.at(-1), view().seen]).toEqual(['missing', false]);
    it_.call({ op: 'reload', url: APP, bounds });
    await settle();
    wc().emit('did-fail-load', {}, -105, 'x', APP, true);
    expect(states.at(-1)).toBe('failed');
    it_.call({ op: 'reload', url: APP, bounds });
    await vi.advanceTimersByTimeAsync(31_000);
    expect(states.at(-1)).toBe('failed'); // it never came
  });

  it('signs in again when Jadawel’s own sign-in ended, once', async () => {
    it_.call({ op: 'open', url: APP, bounds });
    await lands();
    it_.call({ op: 'reload', url: APP, bounds });
    await lands('/login');
    expect(signIn).toHaveBeenCalledTimes(2);
    await lands('/login');
    expect(signIn).toHaveBeenCalledTimes(2);
    expect(states.at(-1)).toBe('failed');
  });

  it('goes with the account: another one starts with nothing of the last', async () => {
    it_.call({ op: 'open', url: APP, bounds });
    await lands();
    const first = view();
    who = 'b@example.com';
    it_.call({ op: 'open', url: APP, bounds });
    await settle();
    expect(first.webContents.gone).toBe(true);
    expect(made.sessions[0].clearStorageData).toHaveBeenCalled();
    expect(made.sessions).toHaveLength(2);
    who = undefined;
    it_.call({ op: 'open', url: APP, bounds });
    expect(states.at(-1)).toBe('signedOut');
    expect(view().webContents.gone).toBe(true);
  });

  it('does not stay over a window that was drawn anew', async () => {
    it_.call({ op: 'open', url: APP, bounds });
    await lands();
    window.webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true });
    window.webContents.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false });
    expect(view().seen).toBe(true);
    window.webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
    expect(view().seen).toBe(false);
    it_.call({ op: 'open', url: APP, bounds });
    await settle();
    expect(view().seen).toBe(true);
    it_.close();
    expect(window.webContents.listenerCount('did-start-navigation')).toBe(0);
  });

  it('readies one out of sight, and lets one put away go after a while', async () => {
    it_.call({ op: 'warm', url: APP });
    await lands();
    expect(view().seen).toBe(false);
    it_.call({ op: 'open', url: APP, bounds });
    expect(view().seen).toBe(true); // at once
    it_.call({ op: 'hide' });
    expect(view().seen).toBe(false);
    await vi.advanceTimersByTimeAsync(9 * 60_000);
    expect(wc().gone).toBe(false);
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect(wc().gone).toBe(true);
  });
});

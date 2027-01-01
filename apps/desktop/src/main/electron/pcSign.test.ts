/** LABIB: the sign on the person's screen while an agent in the cloud uses this computer: its words, its page, its Stop. */
import { afterEach, describe, expect, it, vi } from 'vitest';

type Nav = (e: { preventDefault: () => void }, url: string) => void;
const windows: FakeWindow[] = [];
class FakeWindow {
  gone = false;
  shown = 0;
  width = 0;
  page = '';
  protectedNow = false;
  nav: Nav | null = null;
  webContents = {
    executeJavaScript: async () => 300,
    setWindowOpenHandler: () => undefined,
    on: (_e: string, fn: Nav) => { this.nav = fn; },
  };
  constructor(public options: { focusable?: boolean; webPreferences?: Record<string, unknown> }) { windows.push(this); }
  on() { return this; }
  setContentProtection(on: boolean) { this.protectedNow = on; }
  setAlwaysOnTop() {}
  setVisibleOnAllWorkspaces() {}
  at = { x: 0, y: 0, width: 0, height: 0 };
  setBounds(b: { x: number; y: number; width: number; height: number }) { this.at = b; this.width = b.width; }
  getBounds() { return this.at; }
  isDestroyed() { return this.gone; }
  isVisible() { return this.shown > 0; }
  showInactive() { this.shown++; }
  destroy() { this.gone = true; }
  loadURL(url: string) { this.page = decodeURIComponent(url); return Promise.resolve(); }
}
vi.mock('electron', () => ({ BrowserWindow: FakeWindow, screen: { screenToDipPoint: (p: unknown) => p, getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1440, height: 860 } }) } }));

const { createPcSignHost, pcSignPage } = await import('./pcSign');
const { pcSignWords, setWindowLanguage } = await import('@labib/ui/chatWordsCore');
const settle = () => new Promise((r) => setTimeout(r, 5));
const plain = (s: string) => s.replace(/[\u2068\u2069]/g, '');
afterEach(() => { windows.length = 0; setWindowLanguage('en'); });

describe('the sign of an agent using this computer', () => {
  it('names the agents in English and Arabic', () => {
    expect(plain(pcSignWords(['Adel'], 'en').line)).toBe('Adel is using this computer');
    expect(plain(pcSignWords(['Adel', 'Rana'], 'en').line)).toBe('Adel and Rana are using this computer');
    expect(pcSignWords(['a', 'b', 'c'], 'en').line).toBe('3 agents are using this computer');
    expect(plain(pcSignWords(['عادل'], 'ar').line)).toBe('يستخدم عادل هذا الكمبيوتر الآن');
    expect(pcSignWords(['a', 'b', 'c'], 'ar')).toMatchObject({ dir: 'rtl', line: 'يستخدم 3 وكلاء هذا الكمبيوتر الآن', stop: 'إيقاف' });
  });

  it('is a page with no script, where an agent’s name is only text', () => {
    const page = pcSignPage(['<img src=x onerror=alert(1)>']);
    expect(page).not.toContain('<img');
    expect(page).not.toContain('<script');
    expect(page).toContain("default-src 'none'");
  });

  it('takes no focus, stays out of screenshots, and hears Stop and nothing else', async () => {
    const host = createPcSignHost();
    const stop = vi.fn();
    host.show({ names: ['Adel'], onStop: stop });
    await settle();
    const w = windows[0]!;
    expect(w.options).toMatchObject({ focusable: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    expect(w.protectedNow).toBe(true);
    expect(w).toMatchObject({ shown: 1, width: 332 });
    const left = vi.fn();
    w.nav!({ preventDefault: left }, 'https://example.com/');
    expect(stop).not.toHaveBeenCalled();
    w.nav!({ preventDefault: left }, 'https://stop.labib.invalid/');
    expect(stop).toHaveBeenCalledTimes(1);
    expect(left).toHaveBeenCalledTimes(2);
    // another step of the same agent draws nothing new; another language does
    const before = w.page;
    host.show({ names: ['Adel'], onStop: stop });
    expect(w.page).toBe(before);
    setWindowLanguage('ar');
    expect(w.page).toContain('dir="rtl"');
    host.hide();
    expect(w.gone).toBe(true);
    expect(windows).toHaveLength(1);
  });

  it('gets out of the way of an agent’s click, so it lands in the app and never on Stop', async () => {
    const host = createPcSignHost();
    const stop = vi.fn();
    host.show({ names: ['Adel'], onStop: stop });
    await settle();
    const w = windows[0]!;
    const top = { ...w.at };
    await host.clear!({ x: 40, y: 400 });
    expect(w.at).toEqual(top);
    await host.clear!({ x: 720, y: top.y + 20 });
    expect(w.at.y).toBeGreaterThan(700);
    await host.clear!({ x: 720, y: w.at.y + 20 });
    expect(w.at).toEqual(top);
    expect(stop).not.toHaveBeenCalled();
    host.hide();
  });

  it('never comes up after it was taken down while it was being drawn', async () => {
    const host = createPcSignHost();
    host.show({ names: ['Adel'], onStop: () => undefined });
    host.hide();
    await settle();
    expect(windows[0]).toMatchObject({ shown: 0, gone: true });
  });
});

/**
 * LABIB (wave 5 release fix): the menu bar / tray menu speaks the window's language. In an Arabic window every one of
 * its words is Arabic (the release check found it English: "What's New", "Feedback & Support", "Quit Labib"…), names
 * kept whole; and when the window changes language the menu is drawn again in it at once.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

type Item = { label?: string; type?: string; submenu?: Item[] };
const h = vi.hoisted(() => ({ menus: [] as unknown[], tooltips: [] as string[] }));

vi.mock('electron', () => {
  class Tray {
    setToolTip(t: string) { h.tooltips.push(t); }
    setContextMenu() {}
    isDestroyed() { return false; }
    on() {}
  }
  const img = { addRepresentation() {}, setTemplateImage() {} };
  return {
    Tray,
    Menu: { buildFromTemplate: (t: unknown) => { h.menus.push(t); return t; } },
    app: { getName: () => 'Labib' },
    nativeImage: { createEmpty: () => img, createFromBitmap: () => img },
    shell: { openExternal: vi.fn() },
  };
});
vi.mock('./trayGlyph', () => ({ drawGlyph: () => Buffer.alloc(4), drawMark: () => Buffer.alloc(4) }));
vi.mock('./window', () => ({ mainWindow: () => null, showMainWindow: vi.fn() }));
vi.mock('./voiceBar', () => ({ closeVoiceBar: vi.fn(), onVoiceBarChange: () => undefined, openVoiceBar: vi.fn(), voiceBarBot: () => null }));

const { createTray } = await import('./tray');
const { setWindowLanguage } = await import('@labib/ui/chatWordsCore');

const core = {
  services: {
    computer: { status: () => ({ paused: false, background: false, waiting: null }), pause() {}, resume() {} },
    threads: { list: () => [{ botId: 'b1', status: 'running', source: 'desktop', createdAt: 1, lastActiveAt: 2 }, { botId: 'b1', status: 'running', source: 'desktop', createdAt: 1 }] },
    settings: { get: () => ({ power: { keepAwake: false, lidClosed: false }, computer: {} }), update() {} },
    power: { status: () => ({ lidClosed: 'on' }) },
    appUpdate: { status: () => ({ state: 'ready', version: '2026.1210.1', required: false }), install() {} },
    bots: { list: () => [{ id: 'b1', name: 'Echo' }] },
    cloudAccount: { cloudOnly: () => false },
  },
  ctx: { bus: { on: () => () => undefined } },
};

/** every label in the menu, submenus included */
const labels = (items: Item[]): string[] => items.flatMap((i) => [...(i.label ? [i.label] : []), ...(i.submenu ? labels(i.submenu) : [])]);
const last = () => labels(h.menus.at(-1) as Item[]);

afterEach(() => { setWindowLanguage('en'); });

describe('the tray menu', () => {
  it('reads as before in an English window', () => {
    setWindowLanguage('en');
    createTray(core as never, () => undefined);
    expect(last()).toEqual(expect.arrayContaining([
      'Labib: 2 bots working', 'Talk to:', 'Echo', 'Open Labib', 'Settings…', 'About Labib', 'Feedback & Support',
      'Email support@labib.bot', "What's New", 'labib.azoz.cloud', 'Restart to Update to 2026.1210.1', 'Quit Labib',
    ]));
    expect(h.tooltips.at(-1)).toBe('Labib');
  });

  it('is Arabic in an Arabic window, and follows the window when its language changes', () => {
    setWindowLanguage('en');
    createTray(core as never, () => undefined);
    const before = h.menus.length;
    setWindowLanguage('ar');
    // drawn again at once, in Arabic
    expect(h.menus.length).toBeGreaterThan(before);
    const ar = last();
    expect(ar).toEqual(expect.arrayContaining([
      '⁨Labib⁩: وكيلان يعملان', 'تحدّث إلى:', 'Echo', 'افتح لبيب', 'الإعدادات…', 'حول لبيب', 'الملاحظات والدعم',
      'راسل ⁨support@labib.bot⁩', 'ما الجديد', 'labib.azoz.cloud', 'أعد التشغيل للتحديث إلى ⁨2026.1210.1⁩', 'أغلق لبيب',
    ]));
    // nothing of the English menu is left but names
    expect(ar.filter((l) => !/[؀-ۿ]/.test(l))).toEqual(['Echo', 'labib.azoz.cloud']);
    expect(h.tooltips.at(-1)).toBe('لبيب');
    setWindowLanguage('en');
    expect(last()).toContain('Quit Labib');
  });
});

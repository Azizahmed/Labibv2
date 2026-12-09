// Wave 5 release fix: the tray menu's words in Arabic, for main's process (chatWords/tray.ts).
import { describe, expect, it } from 'vitest';
import { onWindowLanguage, setWindowLanguage, trayWords } from '../src/chatWords/core';

describe("the tray menu's words", () => {
  it('count working agents with the Arabic forms, and say idle when none is', () => {
    const ar = trayWords('ar');
    expect([0, 1, 2, 3, 10, 11, 100, 103].map((n) => ar.status('Labib', n).split(': ')[1])).toEqual([
      'لا عمل الآن', 'وكيل واحد يعمل', 'وكيلان يعملان', '3 وكلاء يعملون', '10 وكلاء يعملون', '11 وكيلًا يعملون', '100 وكيلًا يعملون', '103 وكلاء يعملون',
    ]);
    expect(trayWords('en').status('Labib', 1)).toBe('Labib: 1 bot working');
  });

  it('has Arabic for every entry, every lid state included, names kept whole', () => {
    const en = trayWords('en');
    const ar = trayWords('ar');
    expect(Object.keys(ar).sort()).toEqual(Object.keys(en).sort());
    for (const s of ['on', 'off', 'setup', 'paused-battery', 'paused-heat', 'error'] as const) expect(ar.lid(s)).toMatch(/[؀-ۿ]/);
    expect(ar.endCall('Echo')).toBe('أنهِ المكالمة مع ⁨Echo⁩');
    expect(ar.keepAwake('Mac')).toBe('أبقِ ⁨Mac⁩ مستيقظًا');
    expect(ar.keepAwake('computer')).toBe('أبقِ الكمبيوتر مستيقظًا');
    expect(ar.waitingFor(undefined)).toMatch(/نافذته/);
  });

  it("follows the window's language, and tells whoever watches when it changes", () => {
    const seen: string[] = [];
    const stop = onWindowLanguage((l) => seen.push(l));
    setWindowLanguage('ar');
    expect(trayWords().quit('Labib')).toBe('أغلق لبيب');
    setWindowLanguage('ar'); // no change: no word
    setWindowLanguage('en');
    stop();
    setWindowLanguage('ar');
    setWindowLanguage('en');
    expect(seen).toEqual(['ar', 'en']);
    expect(trayWords().quit('Labib')).toBe('Quit Labib');
  });
});

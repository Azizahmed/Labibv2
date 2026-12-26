import { afterEach, describe, expect, it } from 'vitest';
import { LOCALES, addTranslations, en, getLocale, interpolate, intlLocale, isRtl, matchLocale, missingKeys, onLocaleChange, resolveLocale, setLocale, t, tn } from './index';
import { TRANSLATIONS } from './translations';

addTranslations(TRANSLATIONS);

afterEach(() => setLocale('en', false));

describe('matching the system language', () => {
  it('takes an exact tag, then the same language, else English', () => {
    expect(matchLocale(['ar'])).toBe('ar');
    expect(matchLocale(['ar-EG'])).toBe('ar');
    expect(matchLocale(['AR-sa'])).toBe('ar');
    expect(matchLocale(['en-GB'])).toBe('en');
    expect(matchLocale(['sv', 'fi'])).toBe('en');
    expect(matchLocale([])).toBe('en');
    expect(matchLocale(['en_US'.replace('_', '-'), 'th-TH'])).toBe('en');
  });

  // LABIB: Arabic and English only (the owner, 2026-12-15): every other system language falls back to English
  it('offers Arabic and English alone, and English for any other system language', () => {
    expect(LOCALES.map((l) => l.code)).toEqual(['en', 'ar']);
    expect(Object.keys(TRANSLATIONS)).toEqual(['ar']);
    for (const tag of ['fr-FR', 'es-MX', 'pt-BR', 'zh-Hans-SG', 'ja', 'ru', 'hi-IN', 'ur-PK', 'fa-IR']) expect(matchLocale([tag]), tag).toBe('en');
    expect(resolveLocale('fr', ['de-AT'])).toBe('en');
    expect(resolveLocale('auto', ['ar-SA'])).toBe('ar');
  });

  it('knows which languages read right to left', () => {
    expect(isRtl('ar')).toBe(true);
    expect(isRtl('en')).toBe(false);
  });

  it('prefers the first tag the system lists that we have', () => {
    expect(matchLocale(['sv', 'ar-SA', 'en'])).toBe('ar');
    expect(matchLocale(['fr-CA', 'en-US', 'ar'])).toBe('en');
  });

  it('resolves the setting: a chosen language wins, Automatic and junk follow the system', () => {
    expect(resolveLocale('ar', ['en'])).toBe('ar');
    expect(resolveLocale('auto', ['ar-AE'])).toBe('ar');
    expect(resolveLocale('klingon', ['ar'])).toBe('ar');
    expect(resolveLocale(null, ['en-AU'])).toBe('en');
  });
});

describe('translating', () => {
  it('fills parameters and leaves unknown ones visible', () => {
    expect(interpolate('Message {name} on {machine}', { name: 'Ada', machine: 'Mac' })).toBe('Message Ada on Mac');
    expect(interpolate('Keep {thisMachine} awake', {})).toBe('Keep {thisMachine} awake');
  });

  it('speaks the chosen language and falls back to English for a key a dictionary lacks', () => {
    setLocale('ar');
    expect(t('common.cancel')).toBe('إلغاء');
    expect(t('no.such.key')).toBe('no.such.key');
    expect(getLocale()).toBe('ar');
    expect(intlLocale()).toBe('ar');
    setLocale('en', false);
    expect(intlLocale()).toBeUndefined();
  });

  it('picks plural forms by the language’s rules', () => {
    expect(tn('sidebar.phonesOnline', 1)).toBe('1 phone online');
    expect(tn('sidebar.phonesOnline', 3)).toBe('3 phones online');
    setLocale('ar');
    expect(tn('sidebar.phonesOnline', 0)).toBe('لا جوالات متصلة');
    expect(tn('sidebar.phonesOnline', 2)).toBe('جوالان متصلان');
    expect(tn('sidebar.phonesOnline', 3)).toBe('3 جوالات متصلة');
  });

  it('tells listeners of a change, once per real change', () => {
    let n = 0;
    const off = onLocaleChange(() => { n += 1; });
    setLocale('ar');
    setLocale('ar');
    setLocale('ar', false);
    off();
    setLocale('en');
    expect(n).toBe(2);
  });

  it('reads keys added to en in place (Labib strings) alongside upstream keys in EN and AR', () => {
    (en as Record<string, string>)['labib.test.key'] = 'Skills';
    try {
      expect(t('labib.test.key')).toBe('Skills');
      expect(t('prefs.channels.whatsapp.scan')).not.toBe('prefs.channels.whatsapp.scan');
      setLocale('ar', false);
      expect(t('labib.test.key')).toBe('Skills');
      expect(t('prefs.channels.whatsapp.scan')).not.toBe('prefs.channels.whatsapp.scan');
    } finally {
      delete (en as Record<string, string>)['labib.test.key'];
    }
  });

  it('has every language translated in full, parameters kept', () => {
    for (const l of LOCALES) {
      if (l.code === 'en') continue;
      expect(missingKeys(l.code), l.code).toEqual([]);
      const dict = TRANSLATIONS[l.code]!;
      for (const [key, value] of Object.entries(dict)) {
        const source: string | undefined = en[key as keyof typeof en];
        if (!source) continue; // a plural form English lacks
        const params = [...source.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
        for (const p of params) expect(value, `${l.code} ${key}`).toContain(`{${p}}`);
      }
    }
  });
});

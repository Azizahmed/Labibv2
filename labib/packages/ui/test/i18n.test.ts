import { describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale, t, tn } from '@appubot/chat-core';
import { AR, EN, installTranslations } from '../src/i18n';

const params = (s: string): string[] => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort();

describe('Labib\'s strings', () => {
  it('have Arabic for every English key, with the same parameters', () => {
    for (const [key, text] of Object.entries(EN)) {
      expect(AR[key], `Arabic for ${key}`).toBeTruthy();
      // a plural form that says its number in words ("one agent", "two agents") has no {count}
      if (/_(zero|one|two)$/.test(key)) continue;
      expect(params(AR[key]!), `parameters of ${key}`).toEqual(params(text));
    }
  });

  it('have English for every Arabic key but the plural forms English does not have', () => {
    for (const key of Object.keys(AR)) {
      if (/_(zero|two|few|many)$/.test(key)) continue;
      expect(EN[key], `English for ${key}`).toBeTruthy();
    }
  });

  it('all start with labib. (so they never meet a key of AppuBot\'s)', () => {
    for (const key of [...Object.keys(EN), ...Object.keys(AR)]) expect(key.startsWith('labib.')).toBe(true);
  });

  it('give t() the English, and the Arabic once the interface is Arabic, whichever order the app loads its own table', async () => {
    installTranslations();
    installTranslations(); // once only
    setLocale('en');
    expect(t('labib.hire.open')).toBe('Add an agent team');
    expect(t('labib.face.surprise')).toBe('Surprise me');
    expect(t('labib.hire.noMatch', { query: 'zzz' })).toBe('Nothing matches “zzz”.');
    expect(tn('labib.hire.members', 1)).toBe('1 agent');
    expect(tn('labib.hire.members', 5)).toBe('5 agents');
    // the app hands chat-core's Arabic table to `addTranslations` as it opens (a whole language's table is replaced)
    addTranslations(TRANSLATIONS);
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    expect(t('labib.hire.open')).toBe('إضافة فريق وكلاء');
    expect(t('labib.face.surprise')).toBe('فاجئني');
    expect(t('common.settings')).toBe(TRANSLATIONS.ar!['common.settings']);
    expect(tn('labib.hire.members', 2)).toBe('وكيلان');
    expect(tn('labib.hire.members', 3)).toBe('3 وكلاء');
    expect(tn('labib.hire.members', 11)).toBe('11 وكيلا');
    expect(tn('labib.hire.members', 100)).toBe('100 وكيل');
    // loaded again later (a second `addTranslations` of the same table): ours are still there, it is the same object
    addTranslations(TRANSLATIONS);
    expect(t('labib.hire.open')).toBe('إضافة فريق وكلاء');
    setLocale('en');
  });

  it('say "sign in to <agent> on <computer>" in both languages (the failure card of a turn that needs a sign-in)', async () => {
    installTranslations();
    addTranslations(TRANSLATIONS);
    const who = { agent: 'Claude Code', computer: 'Aziz’s Cloud Computer', bot: 'Office manager' };
    setLocale('en');
    expect(t('labib.signIn.title', who)).toBe('Sign in to Claude Code on Aziz’s Cloud Computer to continue');
    expect(t('labib.signIn.action')).toBe('Sign in');
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    expect(t('labib.signIn.title', who)).toBe('سجّل الدخول إلى Claude Code على Aziz’s Cloud Computer للمتابعة');
    expect(t('labib.signIn.action')).toBe('تسجيل الدخول');
    setLocale('en');
  });
});

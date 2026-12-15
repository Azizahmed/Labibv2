// LABIB: the chat background tiles are named after Saudi regions (the owner, 2026-12-15). Only the names changed:
// the stored ids (`WALLPAPERS`) and the pictures stay, so a saved choice still opens the same picture.
import { afterAll, describe, expect, it } from 'vitest';
import { CHAT_BACKGROUNDS, WALLPAPERS } from './chatBackground';
import { addTranslations, setLocale, t } from './i18n';
import { TRANSLATIONS } from './i18n/translations';

const NAMES: Record<string, [en: string, ar: string]> = {
  none: ['No background', 'بدون خلفية'],
  mountains: ['Asir', 'عسير'],
  peaks: ['Tabuk', 'تبوك'],
  forest: ['Jazan', 'جيزان'],
  ocean: ['Jeddah', 'جده'],
  dunes: ['Al-Qassim', 'القصيم'],
  city: ['Riyadh', 'الرياض'],
  aurora: ['Eastern Province', 'الشرقية'],
  hills: ['Madinah', 'المدينة المنورة'],
};

describe('chat background names', () => {
  afterAll(() => setLocale('en'));

  it('keeps the stored ids people already saved', () => {
    expect(WALLPAPERS).toEqual(['mountains', 'peaks', 'forest', 'ocean', 'dunes', 'city', 'aurora', 'hills']);
    expect(CHAT_BACKGROUNDS).toEqual(['none', ...WALLPAPERS, 'custom']);
  });

  it('names each tile after a Saudi region, in English and in Arabic', () => {
    addTranslations(TRANSLATIONS);
    for (const [id, [en, ar]] of Object.entries(NAMES)) {
      setLocale('en');
      expect(t(`appearance.chatBackground.${id}`), id).toBe(en);
      setLocale('ar');
      expect(t(`appearance.chatBackground.${id}`), id).toBe(ar);
    }
  });
});

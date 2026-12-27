/** What an account has left of its photos and voice minutes, as Settings › Billing says it in both languages. */
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import type { CloudExtras } from '@appubot/protocol';
import { installTranslations } from '../src/i18n';
import { EXTRAS_AR, EXTRAS_EN } from '../src/extras/strings';
import { EXTRAS_TITLE, ExtrasRows, extrasShown, photoFacts, voiceFacts, type ExtrasKit } from '../src/extras';
import { navTitleWords } from '../src/appWords';

const h = createElement;
const KIT: ExtrasKit = {
  Button: ({ children, disabled }: { children: ReactNode; disabled?: boolean }) => h('button', { disabled }, children),
  Meter: ({ value }) => h('meter', { value }),
};
const SAR10 = { amount: 1000, currency: 'SAR', display: 'SAR 10', interval: 'once' as const, taxInclusive: true };
const EXTRAS: CloudExtras = {
  photos: { available: true, remaining: 193, free: { photos: 10, used: 10 }, plan: { photos: 100, used: 7, renewsAt: Date.UTC(2027, 0, 20, 12) }, bought: { photos: 100, used: 0 }, pack: { photos: 100, price: SAR10 } },
  voice: { available: true, remainingSeconds: 520, free: { seconds: 900, usedSeconds: 380 }, bought: { seconds: 0, usedSeconds: 0 }, extraHour: SAR10 },
};
const page = (locale: 'en' | 'ar', extras: CloudExtras) => { setLocale(locale); return renderToStaticMarkup(h(ExtrasRows, { kit: KIT, extras, onBuy: () => {} })).replace(/[⁦-⁩]/g, ''); };

beforeAll(async () => {
  installTranslations();
  addTranslations(TRANSLATIONS);
  setLocale('ar');
  await vi.waitFor(() => expect(t('labib.extras.photos')).toBe('الصور'));
});

describe('photos and voice minutes', () => {
  it('have the same words in both languages, plain ones in Arabic', () => {
    expect(Object.keys(EXTRAS_AR)).toEqual(Object.keys(EXTRAS_EN));
    for (const [k, v] of Object.entries(EXTRAS_EN)) expect((EXTRAS_AR[k]!.match(/\{\w+\}/g) ?? []).sort(), k).toEqual((v.match(/\{\w+\}/g) ?? []).sort());
    expect(Object.values(EXTRAS_AR).join('')).not.toMatch(/[ً-ٍ٠-٩!—]/);
    expect(navTitleWords(EXTRAS_TITLE, 'ar')).toBe(EXTRAS_AR['labib.extras.title']);
  });
  it('say what is left, where it came from, and what more costs', () => {
    const en = page('en', EXTRAS);
    for (const s of ['Photos left: 193', 'used this month: 7 of 100', 'Free photos used: 10 of 10', 'Bought photos used: 0 of 100', 'Buy 100 photos · SAR 10', 'Minutes left: 8', 'Add an hour · SAR 10']) expect(en).toContain(s);
    // nothing bought: no line about it
    expect(en).not.toContain('Bought minutes');
    const ar = page('ar', EXTRAS);
    for (const s of ['الصور المتبقية: 193', 'شراء 100 صورة · 10 ر.س', 'إضافة ساعة · 10 ر.س', '20 يناير']) expect(ar).toContain(s);
    expect(ar).not.toMatch(/labib\.|\{\w+\}/);
  });
  it('the meter is what is used of everything given', () => {
    expect(photoFacts(EXTRAS.photos!).used).toBeCloseTo(17 / 210);
    expect(voiceFacts(EXTRAS.voice!).used).toBeCloseTo(380 / 900);
    expect(photoFacts({ ...EXTRAS.photos!, plan: undefined, free: { photos: 0, used: 0 }, bought: { photos: 0, used: 0 } }).used).toBe(1);
  });
  it('one the server doesn’t offer isn’t shown', () => {
    expect(extrasShown({ ...EXTRAS, photos: { ...EXTRAS.photos!, available: false } })).toEqual(['voice']);
    expect(extrasShown({})).toEqual([]);
  });
});

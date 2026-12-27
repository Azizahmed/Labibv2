/** Settings › Photos: a key's check as it is typed, the lists' choices, and the page drawn in both languages. */
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import { PhotoFailure, PhotoSettingsSchema } from '@appubot/protocol';
import { installTranslations } from '../src/i18n';
import { PHOTOS_AR, PHOTOS_EN } from '../src/photos/strings';
import { PhotosSettings, dayChoices, keyProblem, modelChoices, type PhotosBridge, type PhotosKit } from '../src/photos';

const h = createElement;
const box = (tag: string) => ({ title, description, children }: { title?: ReactNode; description?: ReactNode; children?: ReactNode }) => h(tag, null, title, description, children);
const KIT: PhotosKit = {
  SettingsGroup: box('section'), SettingRow: box('div'), Badge: box('b'), Meter: ({ value }) => h('meter', { value }),
  Button: ({ children }: { children: ReactNode }) => h('button', null, children),
  Input: (p: Record<string, unknown>) => h('input', { type: p.type, placeholder: p.placeholder as string }),
  Select: ({ children, value }: { children: ReactNode; value: string }) => h('select', { value, onChange: () => {} }, children),
  row: '', rowTitle: '', rowDescription: '',
};
const BRIDGE: PhotosBridge = { call: async () => undefined, confirm: () => {}, openLink: () => {} };
const settings = (o: object = {}) => ({ ...PhotoSettingsSchema.parse(o), today: 4, signedIn: false });
const page = (locale: 'en' | 'ar', initial: Parameters<typeof PhotosSettings>[0]['initial']) => {
  setLocale(locale);
  return renderToStaticMarkup(h(PhotosSettings, { kit: KIT, bridge: BRIDGE, initial }));
};

beforeAll(async () => {
  installTranslations();
  addTranslations(TRANSLATIONS);
  setLocale('ar');
  await vi.waitFor(() => expect(t('labib.photos.nav')).toBe('الصور'));
});

describe('the words', () => {
  it('are the same keys in both languages, with their blanks, and one for every failure', () => {
    expect(Object.keys(PHOTOS_AR)).toEqual(Object.keys(PHOTOS_EN));
    for (const [k, v] of Object.entries(PHOTOS_EN)) expect((PHOTOS_AR[k]!.match(/\{\w+\}/g) ?? []).sort(), k).toEqual((v.match(/\{\w+\}/g) ?? []).sort());
    for (const why of PhotoFailure.options) expect(PHOTOS_EN[`labib.photos.why.${why}`], why).toBeTruthy();
    expect(Object.values(PHOTOS_AR).join('')).not.toMatch(/[ً-ٍ٠-٩!—]/);
  });
});

describe('the lists and the key', () => {
  it('a key is there and in one piece', () => {
    expect(keyProblem('  ')).toBe('labib.photos.err.empty');
    expect(keyProblem('a b')).toBe('labib.photos.err.spaces');
    expect(keyProblem(' abc ')).toBeNull();
  });
  it('keeps the day’s limit and the model that are set among the choices', () => {
    expect(dayChoices(30)).toContain(30);
    expect(dayChoices(7).slice(0, 3)).toEqual([5, 7, 10]);
    const models = [{ id: 'z/z', name: 'Zed' }, { id: 'google/gemini-3.1-flash-image', name: 'Nano' }, { id: 'a/a', name: 'Ay' }];
    expect(modelChoices('openrouter', undefined, models).map((m) => [m.value, m.label])).toEqual([['', 'Nano'], ['a/a', 'Ay'], ['z/z', 'Zed']]);
    expect(modelChoices('openrouter', 'gone/model', undefined).map((m) => m.value)).toEqual(['', 'gone/model']);
  });
});

describe('the page', () => {
  it('without a key: both services, no picks', () => {
    const html = page('en', { settings: settings() });
    expect(html).toContain('OpenRouter');
    expect(html).toContain('Meta Muse');
    expect(html.match(/Add key/g)).toHaveLength(2);
    expect(html).not.toContain('Photos a day');
  });
  it('with included photos: what is left, a way to buy more, and no key needed', () => {
    const price = { amount: 1000, currency: 'SAR', display: 'SAR 10', interval: 'once' as const, taxInclusive: true };
    const included = { available: true, remaining: 7, free: { photos: 10, used: 3 }, bought: { photos: 0, used: 0 }, pack: { photos: 100, price } };
    setLocale('en');
    const at = (bridge: PhotosBridge, now: object) => renderToStaticMarkup(h(PhotosSettings, { kit: KIT, bridge, initial: { settings: { ...settings(), ...now } } }));
    const html = at({ ...BRIDGE, buyPhotos: async () => true }, { signedIn: true, included });
    expect(html).toContain('Photos left: 7');
    expect(html).toContain('Buy 100 photos');
    expect(at(BRIDGE, { signedIn: true, included })).not.toContain('Buy 100 photos');
    // the server has none to give: nothing is said of them
    expect(at(BRIDGE, { signedIn: true, included: { ...included, available: false } })).not.toContain('Photos left');
    expect(at(BRIDGE, {})).toContain('Sign in to Labib to get 10 free photos');
  });
  it.each(['en', 'ar'] as const)('with a key, in %s: no untranslated key left', (locale) => {
    const html = page(locale, { settings: settings({ use: 'openrouter', openrouter: { hasKey: true } }), form: 'muse', tests: { openrouter: { ok: false, line: 'labib.photos.why.auth' } } });
    expect(html).not.toMatch(/labib\.photos|\{\w+\}/);
    expect(html).toContain('type="password"');
    expect(html).toContain(locale === 'ar' ? 'رفضت الخدمة المفتاح' : 'The service refused this key');
    expect(html).toContain(locale === 'ar' ? 'صور اليوم: 4' : 'Made today: 4');
  });
});

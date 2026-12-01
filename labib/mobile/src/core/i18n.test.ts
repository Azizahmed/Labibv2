import { describe, expect, test } from 'vitest';
import { LANGS, interpolate, isRtl, localeTag, missingKeys, resolveLang, shortDate, translate, translatePlural } from './i18n';
import { formatValue, numberFormat } from './cards';
import { ar, en } from './strings';

describe('the two languages', () => {
  test('Arabic and English only; Arabic is right to left', () => {
    expect([...LANGS].sort()).toEqual(['ar', 'en']);
    expect(isRtl('ar')).toBe(true);
    expect(isRtl('en')).toBe(false);
  });

  test('every English key is in Arabic', () => {
    expect(missingKeys('ar')).toEqual([]);
    expect(missingKeys('en')).toEqual([]);
  });

  test('Arabic has no key English lacks (a typo would never show)', () => {
    const base = (k: string) => k.replace(/_(zero|one|two|few|many|other)$/, '');
    const english = new Set(Object.keys(en).map(base));
    expect(Object.keys(ar).filter((k) => !english.has(base(k)))).toEqual([]);
  });

  test('the same {parameters} in both', () => {
    const params = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort().join(',');
    const bad = Object.keys(en).filter((k) => ar[k] !== undefined && params(ar[k]) !== params((en as Record<string, string>)[k]!) && !/_(zero|one|two)$/.test(k));
    expect(bad).toEqual([]);
  });

  test('Arabic’s plural forms are all there for every plural', () => {
    const forms = new Intl.PluralRules('ar').resolvedOptions().pluralCategories;
    const plurals = [...new Set(Object.keys(en).filter((k) => /_one$/.test(k)).map((k) => k.replace(/_one$/, '')))];
    expect(plurals.length).toBeGreaterThan(0);
    for (const p of plurals) for (const f of forms) expect(ar[`${p}_${f}`], `${p}_${f}`).toBeTypeOf('string');
  });
});

describe('choosing', () => {
  test('a chosen language is itself', () => {
    expect(resolveLang('ar', ['en-US'])).toBe('ar');
    expect(resolveLang('en', ['ar-SA'])).toBe('en');
  });
  test('automatic follows the phone’s first language that is ours, else English', () => {
    expect(resolveLang('auto', ['ar-SA', 'en-US'])).toBe('ar');
    expect(resolveLang('auto', ['fr-FR', 'ar'])).toBe('ar');
    expect(resolveLang('auto', ['de-DE', 'en-GB'])).toBe('en');
    expect(resolveLang('auto', ['de-DE'])).toBe('en');
    expect(resolveLang(null, [])).toBe('en');
    expect(resolveLang('klingon', ['ar_SA'])).toBe('ar');
  });
});

describe('words', () => {
  test('parameters fill in; an unknown one stays as written', () => {
    expect(interpolate('Hi {name}, {x}', { name: 'Ali' })).toBe('Hi Ali, {x}');
    expect(translate('en', 'pair.confirm', { name: 'Mac' })).toBe('Pair with “Mac”?');
    expect(translate('ar', 'pair.confirm', { name: 'ماك' })).toBe('الاقتران بـ «ماك»؟');
  });
  test('plurals follow each language’s own rules', () => {
    expect(translatePlural('en', 'groups.members', 1)).toBe('1 member');
    expect(translatePlural('en', 'groups.members', 3)).toBe('3 members');
    expect(translatePlural('ar', 'groups.members', 1)).toBe('عضو واحد');
    expect(translatePlural('ar', 'groups.members', 2)).toBe('عضوان');
    expect(translatePlural('ar', 'groups.members', 5)).toBe('5 أعضاء');
    expect(translatePlural('ar', 'groups.members', 11)).toBe('11 عضوًا');
    expect(translatePlural('ar', 'groups.members', 100)).toBe('100 عضو');
  });
  test('a missing key reads as the key itself rather than nothing', () => {
    expect(translate('en', 'no.such.key' as never)).toBe('no.such.key');
  });
});

describe('dates and numbers in Arabic: Latin digits, the Gregorian calendar', () => {
  const dec1 = Date.UTC(2026, 11, 1, 12);
  test('one locale tag for both languages', () => {
    expect(localeTag('ar')).toBe('ar-SA-u-nu-latn-ca-gregory');
    expect(localeTag('en')).toBe('en');
  });

  test('the team’s short date is 1 December, not the Hijri date in Arabic-Indic digits', () => {
    const ar = shortDate(dec1, 'ar');
    expect(ar).toMatch(/^1 ديسمبر$/);
    expect(ar).not.toMatch(/[٠-٩]/);
    expect(shortDate(dec1, 'en')).toBe('Dec 1');
  });

  test('cards’ dates and numbers use the same locale', () => {
    expect(formatValue('2026-12-01', 'ar', 'date')).not.toMatch(/[٠-٩]|هـ/);
    expect(formatValue('2026-12-01', 'ar', 'date')).toContain('2026');
    expect(numberFormat('ar').format(1234)).not.toMatch(/[٠-٩]/);
  });
});

describe('no promise of a notification until push works (#46)', () => {
  test('outside the notification settings, no string says a notification will come', () => {
    const promise = /you (will |’ll |'ll )?get a notification|you.ll be notified|we.ll notify|يصلك إشعار|ستصلك|سيصلك إشعار|نرسل لك إشعار/i;
    const bad = [...Object.entries(en), ...Object.entries(ar)].filter(([k, v]) => !k.startsWith('settings.') && promise.test(v)).map(([k]) => k);
    expect(bad).toEqual([]);
  });

  test('the approvals list says you see a request when you open the app', () => {
    expect(translate('en', 'approvals.empty.body')).toContain('You’ll see it when you open the app.');
    expect(translate('ar', 'approvals.empty.body')).toContain('وتراه حين تفتح التطبيق');
  });
});

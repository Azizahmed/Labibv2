/**
 * The phone's language: Arabic and English only (docs/PLAN.md, decision 12), Arabic written right to left.
 *
 * The app's own words are `strings.ts` (both languages, the same keys: a test holds them to it). The chat's words
 * (a tool's sentence, a date) come from chat-core, which has its own `t` and `setLocale`; `applyLanguage` points both
 * at the same language so a screen never mixes them.
 */
import { TRANSLATIONS, addTranslations, setLocale as setChatCoreLocale } from '@appubot/chat-core';
import { ar, en, type MessageKey } from './strings';

export type Lang = 'ar' | 'en';
/** What the person chose: follow the phone's language, or one of ours. */
export type LangSetting = 'auto' | Lang;
export const LANGS: readonly Lang[] = ['ar', 'en'];
export const DEFAULT_LANG: Lang = 'en';

export type { MessageKey };
export type Params = Record<string, string | number>;

const tables: Record<Lang, Record<string, string>> = { ar, en };

export const isRtl = (lang: Lang): boolean => lang === 'ar';

/**
 * The one locale for dates and numbers on the phone: Arabic with Latin digits and the Gregorian calendar (Saudi apps'
 * own habit; a bare `ar-SA` gives Arabic-Indic digits and the Hijri calendar). Cards, pickers and the team use it.
 */
export const localeTag = (lang: Lang): string => (lang === 'ar' ? 'ar-SA-u-nu-latn-ca-gregory' : 'en');

/** A short date ("Dec 1", "1 ديسمبر"), as the team's lists show what is older than a week. */
export function shortDate(ts: number, lang: Lang): string {
  try { return new Date(ts).toLocaleDateString(localeTag(lang), { day: 'numeric', month: 'short' }); } catch { return ''; }
}
export const isLang = (s: unknown): s is Lang => s === 'ar' || s === 'en';
export const isLangSetting = (s: unknown): s is LangSetting => s === 'auto' || isLang(s);

/**
 * The language the setting means: a chosen one is itself; `auto` is the first of the phone's languages (BCP 47 tags,
 * most wanted first: "ar-SA", "en-US") that is one of ours, else English.
 */
export function resolveLang(setting: string | null | undefined, systemTags: readonly string[]): Lang {
  if (isLang(setting)) return setting;
  for (const tag of systemTags) {
    const lang = tag.trim().toLowerCase().split(/[-_]/)[0];
    if (isLang(lang)) return lang;
  }
  return DEFAULT_LANG;
}

/** `{name}` parameters filled in; one that isn't given stays as written, so a wrong call shows instead of hiding. */
export function interpolate(template: string, params?: Params): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}

/** The string for `key` in `lang` (English when a key has no translation yet). */
export function translate(lang: Lang, key: MessageKey, params?: Params): string {
  return interpolate(tables[lang][key] ?? en[key] ?? key, params);
}

/** A plural: `key_one` / `key_other` (and Arabic's `_zero`, `_two`, `_few`, `_many`) by `count`, as `Intl.PluralRules` picks. */
export function translatePlural(lang: Lang, key: string, count: number, params?: Params): string {
  const form = new Intl.PluralRules(lang).select(count);
  const pick = (t: Record<string, string>) => t[`${key}_${form}`] ?? t[`${key}_other`];
  return interpolate(pick(tables[lang]) ?? pick(en) ?? key, { count, ...params });
}

/** The keys a language lacks (every one of ours must have them all). */
export function missingKeys(lang: Lang): string[] {
  const forms = new Set(new Intl.PluralRules(lang).resolvedOptions().pluralCategories);
  return Object.keys(en).filter((k) => {
    if (k in tables[lang]) return false;
    const form = /_(zero|one|two|few|many|other)$/.exec(k)?.[1];
    // a plural form the language doesn't have isn't missing
    return !form || forms.has(form as Intl.LDMLPluralRule);
  });
}

/** Point chat-core's words and dates at the language too. */
export function applyLanguage(lang: Lang): void {
  const arabic = TRANSLATIONS.ar;
  if (arabic) addTranslations({ ar: arabic });
  setChatCoreLocale(lang, true);
}

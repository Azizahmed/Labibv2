/**
 * The languages the apps' interface speaks. `code` is the BCP 47 tag the dictionaries are keyed by and the one given
 * to `Intl` for dates and numbers; `native` is how the language names itself (what the Language setting shows);
 * `rtl` marks a language written right to left (the desktop sets `<html dir>` from it).
 */
// LABIB: Arabic and English only (docs/PLAN.md, decision 12; the owner, 2026-12-15): a system in any other language
// falls back to English (`matchLocale`), and Arabic in any region ("ar-EG") to Arabic
export const LOCALES = [
  { code: 'en', name: 'English', native: 'English' },
  { code: 'ar', name: 'Arabic', native: 'العربية', rtl: true },
] as const;

export type LocaleCode = (typeof LOCALES)[number]['code'];

/** Whether the language is written right to left (Arabic). */
export function isRtl(code: LocaleCode): boolean {
  return !!(LOCALES.find((l) => l.code === code) as { rtl?: boolean } | undefined)?.rtl;
}

/** The interface language setting: follow the system, or one of ours. */
export type LanguageSetting = 'auto' | LocaleCode;

export const DEFAULT_LOCALE: LocaleCode = 'en';

export function isLocaleCode(s: string): s is LocaleCode {
  return LOCALES.some((l) => l.code === s);
}

/** The locale's entry (its names), for the picker. */
export function localeInfo(code: LocaleCode): (typeof LOCALES)[number] {
  return LOCALES.find((l) => l.code === code) ?? LOCALES[0];
}

/**
 * The best of our locales for the system's language tags, in the order the system prefers them (`navigator.languages`,
 * `Intl.DateTimeFormat().resolvedOptions().locale`): an exact tag first ("en"), then one of the same language
 * ("ar-SA" → ar, "en-GB" → en); English when none fits ("fr-FR", "ja").
 */
export function matchLocale(tags: readonly string[]): LocaleCode {
  // the person's order wins: their second language in full beats their third one exactly
  for (const tag of tags.map((t) => t.trim().toLowerCase()).filter(Boolean)) {
    const exact = LOCALES.find((l) => l.code.toLowerCase() === tag);
    if (exact) return exact.code;
    const lang = tag.split('-')[0]!;
    const same = LOCALES.find((l) => l.code.toLowerCase().split('-')[0] === lang);
    if (same) return same.code;
  }
  return DEFAULT_LOCALE;
}

/** What the setting resolves to: `auto` follows the system, a known code is itself, anything else follows the system. */
export function resolveLocale(setting: string | null | undefined, systemTags: readonly string[]): LocaleCode {
  if (setting && setting !== 'auto' && isLocaleCode(setting)) return setting;
  return matchLocale(systemTags);
}

/**
 * `Intl.PluralRules` for the phone. Hermes (React Native's engine) has no `Intl.PluralRules`, so `new
 * Intl.PluralRules(...)` threw "undefined cannot be used as a constructor" the first time a counted word showed (a
 * chat's "3 steps"), and the app closed as soon as a bot's chat opened. The phone's words (`i18n.ts`) and chat-core's
 * (`tn`) both ask for it; `installPluralRules` puts this one in place where the engine has none, for the two languages the
 * app speaks: English and Arabic, by CLDR's cardinal rules.
 */
type Form = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';

const isArabic = (locale: string | undefined): boolean => /^ar\b/i.test(locale ?? '');

/** CLDR's cardinal plural form of `n` in English or Arabic (a fraction is "other" in both, as in the rules for integers' "v = 0"). */
export function pluralForm(locale: string | undefined, n: number): Form {
  const integer = Number.isInteger(n);
  if (!isArabic(locale)) return integer && Math.abs(n) === 1 ? 'one' : 'other';
  if (!integer) return 'other';
  const a = Math.abs(n);
  const r = a % 100;
  if (a === 0) return 'zero';
  if (a === 1) return 'one';
  if (a === 2) return 'two';
  if (r >= 3 && r <= 10) return 'few';
  if (r >= 11 && r <= 99) return 'many';
  return 'other';
}

const CATEGORIES: Record<'en' | 'ar', Form[]> = { en: ['one', 'other'], ar: ['zero', 'one', 'two', 'few', 'many', 'other'] };

class PluralRulesLite {
  private readonly locale: 'en' | 'ar';
  constructor(locales?: string | readonly string[]) {
    const first = Array.isArray(locales) ? locales[0] : (locales as string | undefined);
    this.locale = isArabic(first) ? 'ar' : 'en';
  }
  select(n: number): Form { return pluralForm(this.locale, n); }
  resolvedOptions() {
    return { locale: this.locale, type: 'cardinal' as const, pluralCategories: [...CATEGORIES[this.locale]], minimumIntegerDigits: 1, minimumFractionDigits: 0, maximumFractionDigits: 3 };
  }
  static supportedLocalesOf(locales?: string | readonly string[]): string[] {
    return (Array.isArray(locales) ? [...locales] : locales ? [locales as string] : []).filter((l) => /^(en|ar)\b/i.test(l));
  }
}

/** Puts `PluralRulesLite` in as `Intl.PluralRules` when the engine has none (Hermes); leaves a real one alone. */
export function installPluralRules(g: { Intl?: Record<string, unknown> } = globalThis as never): boolean {
  if (!g.Intl) g.Intl = {};
  if (typeof g.Intl.PluralRules === 'function') return false;
  g.Intl.PluralRules = PluralRulesLite;
  return true;
}

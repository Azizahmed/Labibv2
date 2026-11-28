import { afterEach, describe, expect, it } from 'vitest';
import { installPluralRules, pluralForm } from './pluralRules';

const real = Intl.PluralRules;
afterEach(() => { (Intl as { PluralRules: unknown }).PluralRules = real; });

describe('plural forms where the engine has no Intl.PluralRules (Hermes)', () => {
  it('picks what the real Intl.PluralRules picks, in English and Arabic', () => {
    for (const lang of ['en', 'ar', 'ar-SA', 'en-US']) {
      const rules = new real(lang);
      for (let n = 0; n <= 250; n++) expect(pluralForm(lang, n), `${lang} ${n}`).toBe(rules.select(n));
      expect(pluralForm(lang, 1.5)).toBe(rules.select(1.5));
    }
  });

  it('installs itself only where there is none, and then works with new', () => {
    expect(installPluralRules()).toBe(false);
    (Intl as { PluralRules?: unknown }).PluralRules = undefined;
    expect(installPluralRules()).toBe(true);
    const ar = new Intl.PluralRules('ar');
    expect([0, 1, 2, 5, 11, 100].map((n) => ar.select(n))).toEqual(['zero', 'one', 'two', 'few', 'many', 'other']);
    expect(ar.resolvedOptions().pluralCategories).toEqual(['zero', 'one', 'two', 'few', 'many', 'other']);
    expect(new Intl.PluralRules('en').select(3)).toBe('other');
  });

  it('lets the phone\'s counted words and chat-core\'s work with it in place', async () => {
    (Intl as { PluralRules?: unknown }).PluralRules = undefined;
    installPluralRules();
    const { translatePlural, missingKeys } = await import('./i18n');
    expect(() => translatePlural('ar', 'chat.steps', 3)).not.toThrow();
    expect(() => translatePlural('en', 'chat.steps', 1)).not.toThrow();
    expect(missingKeys('ar')).toEqual([]);
    const { tn } = await import('@appubot/chat-core');
    expect(() => tn('steps', 3)).not.toThrow();
  });
});

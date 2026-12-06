/**
 * LABIB (#83): the model picker's effort names follow the language at once. In Settings › General, after a switch from
 * Arabic to English the picker still said «متوسط» (Medium) until something else redrew it: its names were a memo kept
 * by the list of efforts alone, which a language change leaves as it was.
 *
 * The picker's memo is held as React holds it between draws of one mounted picker: made again only when a dependency
 * changed (`Object.is`). The test draws the same picker, with the same list, before and after each switch.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/** one mounted component's memo, as React keeps it between its draws */
const memo: { deps?: readonly unknown[]; value?: unknown } = {};
vi.mock('react', async (importOriginal) => {
  const react = await importOriginal<typeof import('react')>();
  return {
    ...react,
    useMemo: <T,>(make: () => T, deps: readonly unknown[]): T => {
      const same = memo.deps && memo.deps.length === deps.length && deps.every((d, i) => Object.is(d, memo.deps![i]));
      if (!same) { memo.deps = deps; memo.value = make(); }
      return memo.value as T;
    },
    useSyncExternalStore: <T,>(_subscribe: unknown, snapshot: () => T): T => snapshot(),
  };
});

import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { installTranslations } from '@labib/ui/i18n';
import { useEffortNames } from './effortNames';

/** the agent's efforts, as `useChoices` hands the same list to every draw */
const EFFORTS = [{ id: 'low', name: 'Low' }, { id: 'medium', name: 'Medium' }, { id: 'high', name: 'High' }];
/** the trigger's effort, as ModelPicker reads it */
const drawn = (effort = 'medium') => useEffortNames(EFFORTS).find((e) => e.id === effort)?.name;
const settle = () => new Promise((r) => setTimeout(r, 50));

beforeAll(() => { installTranslations(); addTranslations({ ar: TRANSLATIONS.ar }); });
afterAll(() => setLocale('en', false));

describe('the model picker’s effort follows the language at once', () => {
  it('says «متوسط» in Arabic and Medium straight after the switch to English, and back', async () => {
    setLocale('ar', false);
    await settle();
    expect(drawn()).toBe('متوسط');
    expect(useEffortNames(EFFORTS).map((e) => e.name)).toEqual(['منخفض', 'متوسط', 'مرتفع']);
    // the switch to English: the same list, drawn again
    setLocale('en', false);
    expect(drawn()).toBe('Medium');
    // and back to Arabic
    setLocale('ar', false);
    await settle();
    expect(drawn()).toBe('متوسط');
    expect(drawn('high')).toBe('مرتفع');
  });
});

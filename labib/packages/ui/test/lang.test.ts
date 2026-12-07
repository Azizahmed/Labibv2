/**
 * useLang draws a component again when its strings come, not only when the language changes (wave 3, 3b): Labib's
 * Arabic joins chat-core's table a moment after a switch to Arabic, and the window's buttons kept "Minimise",
 * "Maximise" and "Close" until the app was restarted.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addTranslations, setLocale } from '@appubot/chat-core';
import { langStore } from '../src/lang';

describe('useLang', () => {
  it('sees something new when strings arrive for the language already on screen', () => {
    setLocale('ar');
    const drawn = langStore.getSnapshot();
    addTranslations({}); // strings came (here none new: what matters is that it says so)
    expect(langStore.getSnapshot()).not.toBe(drawn);
    setLocale('en');
  });

  it('still sees a change of language', () => {
    setLocale('en');
    const drawn = langStore.getSnapshot();
    setLocale('ar');
    expect(langStore.getSnapshot()).not.toBe(drawn);
    expect(langStore.getSnapshot().startsWith('ar:')).toBe(true);
    setLocale('en');
  });

  it('is what useLang follows', () => {
    const src = readFileSync(join(__dirname, '../src/lang.ts'), 'utf8');
    expect(src).toContain('useSyncExternalStore(langStore.subscribe, langStore.getSnapshot, langStore.getSnapshot)');
  });
});

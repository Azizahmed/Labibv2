import { useSyncExternalStore } from 'react';
import { getLocale, onLocaleChange } from '@appubot/chat-core';
import type { Lang } from '@labib/catalogue';

/** The catalogue language for the interface's: Arabic for Arabic, English for everything else. */
export const langOf = (code: string): Lang => (code === 'ar' ? 'ar' : 'en');

/*
 * What a component draws with: the language and how many times its strings have changed. Labib's Arabic joins
 * chat-core's table a moment after a switch to Arabic (i18n.ts, then `addTranslations` says so through
 * `onLocaleChange`); with the language alone as the snapshot React saw nothing new then, and a component drawn in
 * between (the window's buttons) kept the English it fell back on (wave 3, 3b). The desktop's `useLocale` does the same.
 */
let strings = 0;
// heard first (before any component subscribes), so each component's check already sees the new count
onLocaleChange(() => { strings++; });
const drawnWith = (): string => `${getLocale()}:${strings}`;
/** what `useLang` follows (test/lang.test.ts) */
export const langStore = { subscribe: onLocaleChange, getSnapshot: drawnWith };

/** The interface's language as a catalogue language; the component draws again when it changes, or when its strings come. */
export function useLang(): Lang {
  useSyncExternalStore(langStore.subscribe, langStore.getSnapshot, langStore.getSnapshot);
  return langOf(getLocale());
}

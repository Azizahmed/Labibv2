import { useSyncExternalStore } from 'react';
import { getLocale, onLocaleChange } from '@appubot/chat-core';
import type { Lang } from '@labib/catalogue';

/** The catalogue language for the interface's: Arabic for Arabic, English for everything else. */
export const langOf = (code: string): Lang => (code === 'ar' ? 'ar' : 'en');

/** The interface's language as a catalogue language; the component draws again when it changes. */
export function useLang(): Lang {
  return langOf(useSyncExternalStore(onLocaleChange, getLocale, getLocale));
}

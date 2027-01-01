import { useEffect, useSyncExternalStore } from 'react';
// LABIB: decision 12: two languages only
import { LOCALES as ALL_LOCALES, addTranslations, getLocale, hasTranslations, isLocaleCode, isRtl, localeInfo, matchLocale, onLocaleChange, resolveLocale, setLocale, t, tn, type LanguageSetting, type LocaleCode } from '@appubot/chat-core';
import { IS_WEB /* LABIB */, PLATFORM } from './platform';

/*
 * The interface's language, a device-local preference like the appearance ones (not synced to the computer: the
 * phone and another Mac each read in their own): Settings › General › Language, `auto` (the default) following the
 * system's language (`navigator.languages`, matched to one of ours by chat-core `matchLocale`). It drives chat-core's
 * `t()`/`tn()` and, for a chosen language, the locale every date and number formatter there uses (`intlLocale`);
 * on Automatic those keep the system's own habits. `<html lang>` follows it too.
 */
const KEY = 'appubot:language';

// LABIB: Labib offers two languages only, Arabic and English (docs/PLAN.md, decision 12); chat-core now lists only
// those two (the owner, 2026-12-15), so Automatic on a system in another language reads in English. On a fresh install
// Arabic is the default; once a user picks Arabic, English or Automatic, that choice stays saved.
const OFFERED = new Set<LocaleCode>(['en', 'ar']);
const LOCALES = ALL_LOCALES.filter((l) => OFFERED.has(l.code));
const offered = (code: LocaleCode): LocaleCode => (OFFERED.has(code) ? code : 'ar');

function read(): LanguageSetting {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'auto') return 'auto';
    return v && isLocaleCode(v) && OFFERED.has(v) ? v : 'ar'; // LABIB: Arabic default on fresh install
  } catch { return 'ar'; }
}

let setting: LanguageSetting = read();

/** The system's language tags, most preferred first. */
export function systemTags(): string[] {
  if (typeof navigator === 'undefined') return [];
  return [...(navigator.languages ?? []), navigator.language].filter((s): s is string => !!s);
}

/** What Automatic resolves to here. */
export function systemLocale(): LocaleCode { return offered(matchLocale(systemTags())); } // LABIB: offered only

/**
 * Every language but English is a chunk of its own (~200 KB the window would otherwise parse at every launch), loaded
 * once the interface needs one: before the first render when the setting or the system asks for one (`i18nReady`),
 * and before a language picked later is applied, so nothing shows in English first.
 */
let loading: Promise<void> | null = null;
function loadTranslations(): Promise<void> {
  loading ??= import('@appubot/chat-core/translations').then((m) => addTranslations(m.TRANSLATIONS));
  return loading;
}
const wanted = (): LocaleCode => offered(resolveLocale(setting, systemTags())); // LABIB: offered only

/** Resolves once the language the interface will start in can be drawn: at once (null) for English. */
export function i18nReady(): Promise<void> | null {
  return hasTranslations(wanted()) ? null : loadTranslations().catch(() => undefined);
}

/** Apply the setting now (main.tsx, before the first render; again by `useI18n`). */
export function applyLanguage(): void { apply(); }

function apply(): void {
  const code = wanted();
  // (a language whose strings aren't here yet is applied when they are)
  if (!hasTranslations(code)) { void loadTranslations().then(apply, () => undefined); return; }
  setLocale(code, setting !== 'auto');
  if (typeof document !== 'undefined') {
    document.documentElement.lang = code;
    // Arabic reads right to left: the whole layout follows (flex rows, text alignment), as the system's apps do
    document.documentElement.dir = isRtl(code) ? 'rtl' : 'ltr';
  }
}

export function setLanguage(next: LanguageSetting): void {
  setting = next;
  try { localStorage.setItem(KEY, next); } catch { /* storage unavailable */ }
  apply();
}

/*
 * LABIB: what a component draws with: the language and how many times its strings have changed. Strings can come after
 * the language does (Labib's Arabic joins chat-core's table a moment after a switch to Arabic, `@labib/ui` i18n.ts,
 * then `addTranslations` says so): with the language alone as the snapshot React saw nothing new then, and a component
 * drawn in between (Settings' section list) kept the English it fell back on until it was opened again (#82).
 */
let strings = 0;
// heard first (before any component subscribes), so each component's check already sees the new count
onLocaleChange(() => { strings++; });
const subscribe = (cb: () => void) => onLocaleChange(cb);
const drawnWith = (): string => `${getLocale()}:${strings}`;
/** what `useLocale` follows (i18n.test.ts) */
export const localeStore = { subscribe, getSnapshot: drawnWith };

/** The interface's current language; a component using it re-renders when it changes, or when its strings come. */
export function useLocale(): LocaleCode { useSyncExternalStore(subscribe, drawnWith, drawnWith); return getLocale(); }

/**
 * LABIB (#83): what a memo of translated words is kept by (`useMemo` deps): the language and how many times its strings
 * changed. A memo kept by its data alone kept the words of the language it was made in («متوسط» after a switch to
 * English) until its data changed.
 */
export function useWordsKey(): string { return useSyncExternalStore(subscribe, drawnWith, drawnWith); }

export function useLanguageSetting(): LanguageSetting { useLocale(); return setting; }

/** `t` for a component: the same function, but the component re-renders when the language changes. */
export function useT(): typeof t { useLocale(); return t; }

/** Mounted once at the app's root: applies the setting and follows the system's language while on Automatic. */
export function useI18n(): void {
  useEffect(() => {
    apply();
    const onChange = () => { if (setting === 'auto') apply(); };
    window.addEventListener('languagechange', onChange);
    return () => window.removeEventListener('languagechange', onChange);
  }, []);
}

/** The kind of computer this is, in the current language, for `{machine}` / `{thisMachine}` in strings. */
export function machineParams(): { machine: string; thisMachine: string } {
  // LABIB: in a browser it may be a phone as well, and the computer the agents work on is not this one
  if (IS_WEB) return { machine: t('labib.machine.device'), thisMachine: t('labib.machine.thisDevice') };
  if (PLATFORM === 'darwin') return { machine: t('machine.mac'), thisMachine: t('machine.thisMac') };
  if (PLATFORM === 'win32') return { machine: t('machine.pc'), thisMachine: t('machine.thisPc') };
  return { machine: t('machine.computer'), thisMachine: t('machine.thisComputer') };
}

// before the first render, so nothing flashes in English first
if (typeof document !== 'undefined') apply();

export { LOCALES, localeInfo, t, tn, type LanguageSetting, type LocaleCode };

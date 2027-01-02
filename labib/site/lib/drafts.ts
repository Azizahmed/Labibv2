'use client';
import { useCallback, useSyncExternalStore } from 'react';

/**
 * What an operator typed in the panel and hasn't sent: it stays while they look at another section and come back. Kept in
 * memory only, never on this computer's disk: it may hold a customer's own words. While anything is kept, closing or
 * reloading the page asks first.
 */
const kept = new Map<string, unknown>();
const watchers = new Set<() => void>();
const askFirst = (e: BeforeUnloadEvent): void => { e.preventDefault(); e.returnValue = ''; };
function changed(): void {
  if (typeof window !== 'undefined') window[kept.size ? 'addEventListener' : 'removeEventListener']('beforeunload', askFirst);
  for (const w of watchers) w();
}
const watch = (w: () => void): (() => void) => { watchers.add(w); return () => { watchers.delete(w); }; };

/** keep what was typed; back to what it started as, there is nothing to keep */
export function keepDraft<T>(key: string, value: T, initial: T): void {
  if (JSON.stringify(value) !== JSON.stringify(initial)) kept.set(key, value);
  else if (!kept.delete(key)) return;
  changed();
}
export function forgetDraft(key: string): void { if (kept.delete(key)) changed(); }
/** at sign-out, and when somebody else signs in here */
export function clearDrafts(): void { if (kept.size) { kept.clear(); changed(); } }
export const hasDraft = (key: string): boolean => kept.has(key);
export const hasDrafts = (): boolean => kept.size > 0;
/** what is kept under keys that start like this */
export const draftsUnder = <T>(prefix: string): { key: string; value: T }[] => [...kept].filter(([k]) => k.startsWith(prefix)).map(([key, value]) => ({ key, value: value as T }));

/** like useState, for a box whose text outlives the screen it is on. The third forgets it: it was sent or cancelled */
export function useDraft<T>(key: string, initial: T): [T, (v: T) => void, () => void] {
  const read = (): T | undefined => kept.get(key) as T | undefined;
  const value = useSyncExternalStore(watch, read, read);
  const start = JSON.stringify(initial);
  const set = useCallback((v: T) => keepDraft(key, v, JSON.parse(start) as T), [key, start]);
  const forget = useCallback(() => forgetDraft(key), [key]);
  return [value === undefined ? initial : value, set, forget];
}

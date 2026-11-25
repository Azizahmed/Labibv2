/** React's side of the model: read a slice of it, and the language's words. */
import { useCallback, useSyncExternalStore } from 'react';
import { model, type Model } from '../platform/app';
import { isRtl, translate, translatePlural, type MessageKey, type Params } from '../core/i18n';

/**
 * A slice of the model. `select` must give the same value (the same object, not a copy) while nothing it reads
 * changed: pick a field or a list, and derive anything new with `useMemo` in the component.
 */
export function useApp<T>(select: (m: Model) => T): T {
  return useSyncExternalStore(model.subscribe, () => select(model.get()), () => select(model.get()));
}

export interface Words {
  t: (key: MessageKey, params?: Params) => string;
  tn: (key: string, count: number, params?: Params) => string;
  lang: 'ar' | 'en';
  rtl: boolean;
}

export function useWords(): Words {
  const lang = useApp((m) => m.lang);
  const t = useCallback((key: MessageKey, params?: Params) => translate(lang, key, params), [lang]);
  const tn = useCallback((key: string, count: number, params?: Params) => translatePlural(lang, key, count, params), [lang]);
  return { t, tn, lang, rtl: isRtl(lang) };
}

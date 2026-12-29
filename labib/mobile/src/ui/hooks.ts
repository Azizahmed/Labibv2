/** React's side of the model: read a slice of it, and the language's words. */
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { CONNECT_QUIET_MS, isConnectingPhase, shouldDimRoster, shouldShowConnStrip } from '../core/connectQuiet';
import { hasRoster } from '../core/rosterKept';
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

/**
 * Quiet-connect visibility (core/connectQuiet.ts, matching desktop's lib/connectionQuiet.ts): uses the global
 * `connSince` timestamp so navigating between screens while a cloud computer wakes never resets the 30 s quiet window.
 */
export function useQuietConn(): { showStrip: boolean; dimRoster: boolean } {
  const conn = useApp((m) => m.conn);
  const connSince = useApp((m) => m.connSince);
  const hasCached = useApp((m) => hasRoster(m) || m.tasks.loaded || m.notes.loaded);
  const connecting = isConnectingPhase(conn.phase);
  const [late, setLate] = useState(() => connecting && connSince > 0 && Date.now() - connSince >= CONNECT_QUIET_MS);

  useEffect(() => {
    if (!connecting || !connSince) { setLate(false); return; }
    const left = connSince + CONNECT_QUIET_MS - Date.now();
    if (left <= 0) { setLate(true); return; }
    setLate(false);
    const t = setTimeout(() => setLate(true), left);
    return () => clearTimeout(t);
  }, [connecting, connSince]);

  return {
    showStrip: shouldShowConnStrip(conn, { hasCached, late }),
    dimRoster: shouldDimRoster(conn, { hasCached, late }),
  };
}

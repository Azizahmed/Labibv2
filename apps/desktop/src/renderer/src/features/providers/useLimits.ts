/**
 * The agents' plan limits for the pickers and Settings › Usage: what the computer last read (the snapshot, then
 * `providers.limits` events), read again when a picker or Usage opens (`refreshLimits('stale')`: the computer only
 * reads what's over 5 min old) or the Refresh button is pressed (`'force'`). A computer from before plan limits
 * (`limitsSupported` false) is never asked.
 */
import { useEffect, useState } from 'react';
import type { ProviderLimits } from '@appubot/protocol';
import { call } from '../../lib/actions';
import { activeComputer } from '../../lib/gateway';
import { getState, setState, useStore } from '../../lib/store';
import { t as lo } from '../../lib/i18n'; // LABIB: in the interface's language (labib.lo.*)

/**
 * LABIB: the last ask, per computer and per set of agents: one shared by all let a picker's ask for one agent swallow
 * the rail's for the others, and one computer's hold back the next one's
 */
const asks = new Map<string, { at: number; running: Promise<void> | null }>();
/** a stale read is asked at most this often from the window (the computer has its own, longer gap) */
const STALE_ASK_MS = 30_000;

/** LABIB: some agents' answer laid over the list: each in its place, new ones at the end, none dropped */
export function withLimits(list: readonly ProviderLimits[], answer: readonly ProviderLimits[]): ProviderLimits[] {
  const fresh = new Map(answer.map((l) => [l.providerId, l]));
  const known = new Set(list.map((l) => l.providerId));
  return [...list.map((l) => fresh.get(l.providerId) ?? l), ...answer.filter((l) => !known.has(l.providerId))];
}

/** Ask the computer to read the limits again; resolves once the store has the answer. */
export function refreshLimits(mode: 'stale' | 'force' = 'stale', ids?: string[]): Promise<void> {
  if (!getState().limitsSupported) return Promise.resolve();
  const from = activeComputer();
  const key = `${from} ${ids ? [...ids].sort().join(',') : '*'}`;
  const last = asks.get(key);
  if (mode === 'stale' && last && (last.running || Date.now() - last.at < STALE_ASK_MS)) return last.running ?? Promise.resolve();
  const p = call('providers.limits', { refresh: mode, ...(ids ? { ids } : {}) }, { timeoutMs: 90_000, ...(mode === 'force' ? { errorTitle: lo('labib.lo.providers.limitsFailed') } : {}) })
    .then((res) => {
      if (!res || activeComputer() !== from) return; // LABIB: another computer is on screen by now: these are not its numbers
      setState((s) => ({ limits: ids ? withLimits(s.limits, res.limits) : res.limits }));
    })
    .finally(() => { const a = asks.get(key); if (a?.running === p) a.running = null; });
  asks.set(key, { at: Date.now(), running: p });
  return p;
}

/** Every agent's limits, and a stale read asked once when the caller mounts (`on`). */
export function useAllLimits(on = true): ProviderLimits[] {
  const limits = useStore((s) => s.limits);
  useEffect(() => { if (on) void refreshLimits('stale'); }, [on]);
  return limits;
}

/** A clock that ticks every `ms` (countdowns to a reset), only while mounted. */
export function useNow(ms = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

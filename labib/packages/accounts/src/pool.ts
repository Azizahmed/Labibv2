/**
 * The pool's choice of account for a turn (contract 4), pure. With the pool on, a turn runs:
 *  1. on the thread's current account while it is below 90% of every window it has;
 *  2. otherwise on the account with the earliest reset among those below 90% (its unused share expires first);
 *  3. if every account is at or above 90%, on the one that is back first (the latest reset among its full windows).
 * An account whose last turn failed on a usage limit is passed over until its reset (`skippedUntil`); one that is
 * signed out never runs. With none usable the thread stays where it is, and the agent says why.
 */
import { POOL_THRESHOLD_PERCENT, type LimitWindow, type ProviderLimits } from '@appubot/protocol';
import { windowCovers, type ModelRef } from '@appubot/chat-core';

export interface PoolAccount {
  id: string;
  /** signed in and switched on: it can run a turn at all */
  available: boolean;
  limits?: ProviderLimits;
  skippedUntil?: number;
}

export type SwitchReason = 'limit' | 'error' | 'unavailable';

export interface PoolChoice {
  id: string;
  /** why the thread left its current account (absent: it stays) */
  reason?: SwitchReason;
  /** the window that made it leave (`limit`) */
  window?: LimitWindow;
}

/** how much of a window is used now: nothing once its reset has passed (it refilled while nobody looked) */
export function usedNow(w: LimitWindow, now: number): number {
  if (w.resetsAt && w.resetsAt <= now) return 0;
  return w.status === 'rejected' ? Math.max(100, w.usedPercent) : w.usedPercent;
}

/** the windows that count for this turn: those covering its model (when known), else all of them */
export function windowsFor(limits: ProviderLimits | undefined, model?: ModelRef): LimitWindow[] {
  if (!limits || limits.status === 'unavailable' || limits.status === 'signed_out') return [];
  if (!model) return limits.windows;
  let ws = limits.windows.filter((w) => windowCovers(w, model));
  if (ws.some((w) => w.scope.kind === 'models' || w.scope.kind === 'names')) ws = ws.filter((w) => w.scope.kind !== 'rest');
  return ws;
}

/** its fullest window, and how full */
export function fullest(acc: PoolAccount, now: number, model?: ModelRef): { used: number; window?: LimitWindow } {
  let out: { used: number; window?: LimitWindow } = { used: 0 };
  for (const w of windowsFor(acc.limits, model)) {
    const u = usedNow(w, now);
    if (u > out.used) out = { used: u, window: w };
  }
  if (acc.limits?.spendLimitReached) out = { used: 100, ...(out.window ? { window: out.window } : {}) };
  return out;
}

const below = (acc: PoolAccount, now: number, model?: ModelRef): boolean => fullest(acc, now, model).used < POOL_THRESHOLD_PERCENT;
const usable = (acc: PoolAccount, now: number): boolean => acc.available && !(acc.skippedUntil && acc.skippedUntil > now);

/** the earliest reset still to come among its windows (Infinity: none known) */
export function nextReset(acc: PoolAccount, now: number, model?: ModelRef): number {
  let at = Infinity;
  for (const w of windowsFor(acc.limits, model)) if (w.resetsAt && w.resetsAt > now && w.resetsAt < at) at = w.resetsAt;
  return at;
}

/** when it is below the threshold again: the latest reset among its windows at or above it (Infinity: unknown) */
export function backAt(acc: PoolAccount, now: number, model?: ModelRef): number {
  let at = 0;
  for (const w of windowsFor(acc.limits, model)) {
    if (usedNow(w, now) < POOL_THRESHOLD_PERCENT) continue;
    if (!w.resetsAt) return Infinity;
    at = Math.max(at, w.resetsAt);
  }
  return at || Infinity;
}

/** the first of `list` by `key`, ties going to the earlier one in the list (the default sign-in first) */
function least<T>(list: T[], key: (x: T) => number): T | undefined {
  let best: T | undefined;
  let bestKey = Infinity;
  for (const x of list) {
    const k = key(x);
    if (best === undefined || k < bestKey) { best = x; bestKey = k; }
  }
  return best;
}

/** The account this turn runs on. `accounts` in list order (the default sign-in first); `currentId` the thread's. */
export function pickAccount(accounts: PoolAccount[], currentId: string, now = Date.now(), model?: ModelRef): PoolChoice {
  const current = accounts.find((a) => a.id === currentId);
  if (current && usable(current, now) && below(current, now, model)) return { id: currentId };
  const ready = accounts.filter((a) => usable(a, now));
  const fresh = ready.filter((a) => below(a, now, model));
  const pick = least(fresh, (a) => nextReset(a, now, model))
    ?? least(ready, (a) => backAt(a, now, model))
    // every account is passed over after a limit error: the one whose wait ends first
    ?? least(accounts.filter((a) => a.available), (a) => a.skippedUntil ?? Infinity);
  if (!pick || pick.id === currentId) return { id: currentId };
  // the current one may still be the best of the full ones (it resets first): it stays
  if (current && usable(current, now) && !fresh.length && backAt(current, now, model) <= backAt(pick, now, model)) return { id: currentId };
  const reason: SwitchReason = !current || !current.available ? 'unavailable' : current.skippedUntil && current.skippedUntil > now ? 'error' : 'limit';
  const window = reason === 'limit' && current ? fullest(current, now, model).window : undefined;
  return { id: pick.id, reason, ...(window ? { window } : {}) };
}

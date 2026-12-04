/**
 * Whether the computer this window shows holds its agents' network sends (docs/design/network-hold.md): a cloud computer
 * whose start proved its egress says so in `outward.list` (`netHold`). The Full access note then says what is held and
 * what still runs straight away, instead of that nothing is.
 */
import { useSyncExternalStore } from 'react';

let on = false;
const listeners = new Set<() => void>();

/** What the computer said on connecting; false for one that didn't say (the local computer, an older one). */
export function setNetHold(value: boolean): void {
  if (value === on) return;
  on = value;
  for (const l of listeners) l();
}

export const netHoldOn = (): boolean => on;

export function useNetHold(): boolean {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    netHoldOn,
    netHoldOn,
  );
}

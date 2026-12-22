// LABIB: homeView.ts's rules read from the window's stores (docs/HOME-DESIGN.md, "The window").
import { activeComputer, setStartGate } from '../../lib/gateway';
import { useCloud } from './cloudAccount';
import { useCloudLink } from './cloudClient';
import { copyOnly, homeInCloud, refusedLine } from './homeView';
import { IS_WEB } from '../../lib/platform';
import { useSync } from './syncStore';

/** Labib works in their cloud computer and the plan works: the window belongs there */
export function useHomeInCloud(): boolean {
  const status = useSync((s) => s.status);
  const view = useCloud((s) => s.view);
  return homeInCloud(status, view);
}

/** what is on screen is this computer's copy, to read only */
export function useCopyOnly(): boolean {
  const status = useSync((s) => s.status);
  const computer = useCloudLink((s) => s.computer);
  return copyOnly(status, computer);
}

/**
 * Whether a plan ending means the agents come back to their computer: their own cloud computer (a team's stays the
 * team's), Labib with a home, and a window on a computer that has Labib.
 */
export function useAgentsComeBack(team?: string): boolean {
  return useSync((s) => !!s.status?.home) && !team && !IS_WEB;
}

export const copyOnlyNow = (): boolean => copyOnly(useSync.getState().status, activeComputer());

/**
 * Nothing that starts work leaves the window while it shows a copy: the buttons are off where they are, and this is the
 * one line for any way left (the core refuses it too, `home_elsewhere`).
 */
setStartGate(() => (copyOnlyNow() ? refusedLine(useSync.getState().status) : null));

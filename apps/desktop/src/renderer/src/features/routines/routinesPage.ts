// LABIB: the whole file is Labib's (wave 3, #5). Whether the Routines page is in the main area: opened from its own
// entry on the rail (after Tasks), it takes the chat's place as My tasks does, and leaves the way My tasks leaves:
// for a bot, a chat, a room, Settings, or My tasks itself.
import { useSyncExternalStore } from 'react';
import { closeTasks } from '@labib/ui/tasks';
import { closeHire, getHireUi } from '@labib/ui/hire';
import { getState, setState, ui } from '../../lib/store';

let open = false;
const listeners = new Set<() => void>();
const set = (v: boolean): void => {
  if (open === v) return;
  open = v;
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export const routinesOpen = (): boolean => open;
export const useRoutinesOpen = (): boolean => useSyncExternalStore(subscribe, routinesOpen, routinesOpen);

/** the page in the main area: My tasks, Hire a team, Settings and the Marketplace give way to it */
export function openRoutines(): void {
  closeTasks();
  if (getHireUi().page) closeHire();
  const s = getState();
  if (s.settingsSection !== null || s.appsOpen || s.sideView !== null) {
    setState({ settingsSection: null, settingsTarget: null, appsOpen: false, sideView: null, mainPage: null });
  }
  set(true);
}
export const closeRoutines = (): void => set(false);
export const toggleRoutines = (): void => (open ? closeRoutines() : openRoutines());

// navigating anywhere else (a bot, a chat, a room, Settings) leaves the page, as it leaves My tasks
let wrapped = false;
export function leaveRoutinesOnNavigation(): void {
  if (wrapped) return;
  wrapped = true;
  for (const k of ['selectBot', 'selectGroup', 'openThread'] as const) {
    const was = ui[k] as (...a: unknown[]) => void;
    (ui as Record<string, unknown>)[k] = (...a: unknown[]) => { closeRoutines(); return was(...a); };
  }
}

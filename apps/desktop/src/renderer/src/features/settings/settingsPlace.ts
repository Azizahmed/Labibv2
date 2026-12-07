// LABIB: the whole file is Labib's (wave 3, #4). Settings is a page in the main area now, so it takes the place of what
// was there, and going back (Esc or its back control: `ui.closeSettings`) returns to it: My tasks on the view it had,
// the Routines page, Hire a team on its page, or the Marketplace on its view. The chat itself never left the store, so
// it comes back by itself. Navigating elsewhere (a bot, a chat, a room) leaves Settings without going back.
//
// Every "open Settings › X" in the app goes through `ui.openSettings`, so both are wrapped here once, before anything
// else wraps them (My tasks no longer wraps `openSettings`: this closes it, after noting it was open).
import { closeTasks, openTasks, tasksUi, type TasksView } from '@labib/ui/tasks';
import { closeHire, getHireUi, openHire, openTeamHire, type HireUi } from '@labib/ui/hire';
import { getState, ui, type AppState } from '../../lib/store';
import { closeRoutines, openRoutines, routinesOpen } from '../routines/routinesPage';

export type SettingsPlace =
  | { kind: 'tasks'; view: TasksView }
  | { kind: 'routines' }
  | { kind: 'hire'; hire: HireUi }
  | { kind: 'apps'; view: AppState['appsView'] }
  | null;

/** where the window is now, besides the chat (null: the chat, or a room) */
export function placeNow(): SettingsPlace {
  const tasks = tasksUi();
  if (tasks.open) return { kind: 'tasks', view: tasks.view };
  if (routinesOpen()) return { kind: 'routines' };
  const hire = getHireUi();
  if (hire.page && hire.bridge) return { kind: 'hire', hire: { ...hire } };
  const s = getState();
  if (s.appsOpen) return { kind: 'apps', view: s.appsView };
  return null;
}

/** the place again, as it was */
export function returnTo(place: SettingsPlace): void {
  if (!place) return;
  if (place.kind === 'tasks') openTasks(place.view);
  else if (place.kind === 'routines') openRoutines();
  else if (place.kind === 'apps') ui.openApps(place.view);
  else if (place.hire.bridge && place.hire.page === 'team' && place.hire.teamId) openTeamHire(place.hire.bridge, place.hire.teamId, place.hire.back);
  else if (place.hire.bridge && place.hire.page) openHire(place.hire.bridge, place.hire.page);
}

let back: SettingsPlace = null;
/** where going back from Settings leads (null: the chat) */
export const settingsBack = (): SettingsPlace => back;

let installed = false;
export function installSettingsPlace(): void {
  if (installed) return;
  installed = true;
  const open = ui.openSettings.bind(ui);
  const close = ui.closeSettings.bind(ui);
  ui.openSettings = (section, target) => {
    // a page opened from Settings' own column keeps where the person came from
    if (getState().settingsSection === null) back = placeNow();
    closeTasks();
    closeRoutines();
    if (getHireUi().page) closeHire();
    open(section, target);
  };
  ui.closeSettings = () => {
    const to = getState().settingsSection === null ? null : back;
    back = null;
    close();
    returnTo(to);
  };
}

installSettingsPlace();

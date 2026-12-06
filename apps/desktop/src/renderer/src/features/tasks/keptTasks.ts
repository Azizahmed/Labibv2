/**
 * LABIB: what the window keeps of each computer's My tasks between visits (features/tasks/TasksHost.tsx's bridge), so
 * the list and the Schedule show at once when a computer comes on screen while it is asked again. A cloud computer's
 * list goes in its `remembered` slice, and with it into its sealed saved copy (features/cloud/cloudCacheData.ts), so it
 * is there even at the next launch while the computer wakes. This Mac's stays in memory for the run: its core answers
 * in milliseconds, and this window's localStorage (where this Mac's `remembered` goes) keeps no one's tasks.
 */
import { readKeptTasks, type KeptTasks } from '@labib/ui/tasks/host';
import { activeComputer } from '../../lib/gateway';
import { withAnswer } from '../../lib/rememberedData';
import { getState, setState } from '../../lib/store';
import { useCloudLink } from '../cloud/cloudClient';

/** the computer on screen: this Mac, the person's own cloud computer, or a team's */
export function tasksWhere(): string {
  return activeComputer() === 'cloud' ? `cloud:${useCloudLink.getState().team ?? ''}` : 'local';
}
/** where a cloud computer's list is kept in its `remembered` (and so in its saved copy) */
export const KEPT_TASKS_KEY = 'labib.tasks';
/** a list bigger than this isn't kept (the copy's `remembered` holds 1.5 M characters in all) */
const KEPT_MAX_CHARS = 1_000_000;
/** this Mac's list, for this run only */
let macKept: KeptTasks | null = null;

export function keptTasks(): KeptTasks | null {
  if (tasksWhere() === 'local') return macKept;
  return readKeptTasks(getState().remembered[KEPT_TASKS_KEY]?.value);
}
export function keepTasks(k: KeptTasks): void {
  if (tasksWhere() === 'local') { macKept = k; return; }
  if (JSON.stringify(k).length > KEPT_MAX_CHARS) return;
  setState((s) => ({ remembered: withAnswer(s.remembered, KEPT_TASKS_KEY, k) }));
}

/** for tests: forget this Mac's */
export function forgetMacTasks(): void { macKept = null; }

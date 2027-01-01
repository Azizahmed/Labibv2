/**
 * What My tasks takes from the window (apps/desktop's `features/tasks/TasksHost.tsx`): the computer's methods and the
 * app's actions (`bridge`), its tooltip (`kit`), and the small store the rail's icon and the page share. The calls go to
 * the computer on screen: on a team's cloud computer that is the team's list.
 */
import { useSyncExternalStore, type ComponentType, type ReactNode, type RefObject } from 'react';
import { TaskSchema, type Bot, type MethodName, type MethodParams, type MethodResult, type Task, type TaskPatch, type TaskStatus, type TaskSyncState } from '@appubot/protocol';
import { todayKey } from './model';

export type TasksMethod = Extract<MethodName, `tasks.${string}`>;

export interface TasksBridge {
  /** a call to the computer on screen; it throws the computer's refusal (`code`) */
  call<M extends TasksMethod>(method: M, params: MethodParams<M>): Promise<MethodResult<M>>;
  /** the window's bots, as a hook: their faces and names in the Assignee column and on captured tasks */
  useBots(): readonly Bot[];
  /** the name the Team column shows for a task with no team: the workspace's (or "Personal") */
  useTeamName(): string | undefined;
  /** a team's computer: who is on the team, and which of them is at this window; none on a person's own */
  useTeam?(): { me: string; people: readonly { id: string; email: string }[] } | null;
  /** open a conversation (a captured task's link back to where it came from) */
  openChat(threadId: string): void;
  toast(title: string, level?: 'success' | 'error' | 'info'): void;
  /** the app's confirmation dialog */
  confirm(o: { title: string; body: string; confirmLabel: string; danger?: boolean; onConfirm: () => void | Promise<void> }): void;
  /** the Apps page, where the person connects a calendar (calendar sync) */
  openApps?(): void;
  /** a task sent from a note (Notes' Send to Tasks): the Notes tab on that note */
  openNote?(noteId: string): void;
  /**
   * Which computer is on screen (`local`, `cloud:<team>`): an answer that comes after a switch to another one is
   * dropped, so one computer's list never shows on another's page.
   */
  where?(): string;
  /** the list as this window last saw it on the computer on screen, shown at once while that computer is asked */
  kept?(): KeptTasks | null;
  /** keep what the computer on screen just answered, for the next time (a cloud computer's goes in its saved copy) */
  keep?(k: KeptTasks): void;
}

/** what the window keeps of a computer's list between visits */
export interface KeptTasks {
  items: Task[];
  sync: TaskSyncState | null;
}

/** a kept list read back (from a saved copy): the tasks that still read, or null when it isn't one */
export function readKeptTasks(v: unknown): KeptTasks | null {
  if (!v || typeof v !== 'object' || !Array.isArray((v as { items?: unknown }).items)) return null;
  const raw = v as { items: unknown[]; sync?: unknown };
  const items = raw.items.flatMap((x) => { const r = TaskSchema.safeParse(x); return r.success ? [r.data] : []; });
  const sync = raw.sync && typeof raw.sync === 'object' && Array.isArray((raw.sync as { apps?: unknown }).apps) ? (raw.sync as TaskSyncState) : null;
  return { items, sync };
}

/** one row of the app's menu (apps/desktop's `components/ui/Menu`) */
export interface TasksMenuItem {
  label: string;
  leading?: ReactNode;
  onSelect: () => void;
  current?: boolean;
  hint?: ReactNode;
}

/**
 * The app's own pieces My tasks draws with, so its pickers look like every other in Labib: the tooltip, the popover
 * (a panel anchored to its trigger, closed by Escape or a click outside) and the menu (keyboard, focus, the current
 * choice marked). `align: 'start'` is the trigger's left edge, so the pickers pass 'end' in Arabic to open toward the
 * reading side.
 */
export interface TasksKit {
  Tooltip: ComponentType<{ label: ReactNode; children: ReactNode; side?: 'top' | 'bottom' | 'start' | 'end' }>;
  Popover: ComponentType<{ open: boolean; onClose: () => void; anchor: RefObject<HTMLElement | null>; side?: 'top' | 'bottom'; align?: 'start' | 'end'; className?: string; label?: string; children: ReactNode }>;
  Menu: ComponentType<{
    trigger: (props: { onClick: () => void; 'aria-expanded': boolean; 'aria-haspopup': 'menu' }) => ReactNode;
    items: TasksMenuItem[];
    align?: 'start' | 'end';
    className?: string;
    anchorClassName?: string;
  }>;
}

export type TasksView = 'tasks' | 'schedule' | 'notes' | 'meetings';
/** how the Tasks tab draws them: the board (a column per state, cards dragged between them) or the list */
export type TasksLayout = 'board' | 'list';

export interface TasksUi {
  items: Task[];
  /** there is a list to show: the computer's, or the one kept from the last visit (`stale`) */
  loaded: boolean;
  /** what is shown is the kept list (or nothing yet): the computer's own answer is on its way */
  stale: boolean;
  /** the computer has no My tasks (an older Labib) */
  unavailable: boolean;
  /** the page is in the main area */
  open: boolean;
  view: TasksView;
  /** the Tasks tab's layout, remembered in this window (`LAYOUT_KEY`) */
  layout: TasksLayout;
  /** the groups folded away */
  folded: TaskStatusKey[];
  /** the tasks whose subtasks are hidden */
  collapsed: string[];
  schedule: { mode: 'month' | 'week'; anchor: string };
  /** today where the window runs (the badge and the dates follow midnight) */
  today: string;
  /** calendar sync, when the person may change it (null: not theirs, or an older computer) */
  sync: TaskSyncState | null;
  /** the task just opened from elsewhere (a note's In Tasks): brought into view and lit for a moment */
  flash: string | null;
}
type TaskStatusKey = Task['status'];

/** where the window remembers the layout picked (this window's own storage; nothing reaches the computer) */
export const LAYOUT_KEY = 'labib.tasks.layout';
function storedLayout(): TasksLayout {
  try { return globalThis.localStorage?.getItem(LAYOUT_KEY) === 'board' ? 'board' : 'list'; } catch { return 'list'; }
}

const initial = (): TasksUi => ({
  items: [], loaded: false, stale: false, unavailable: false, open: false, view: 'tasks', layout: storedLayout(), folded: [], collapsed: [],
  schedule: { mode: 'month', anchor: todayKey() }, today: todayKey(), sync: null, flash: null,
});
let state: TasksUi = initial();
const listeners = new Set<() => void>();

export function setTasksUi(patch: Partial<TasksUi>): void {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}
export const tasksUi = (): TasksUi => state;
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export function useTasksUi<T>(pick: (s: TasksUi) => T): T {
  return useSyncExternalStore(subscribe, () => pick(state), () => pick(state));
}

/** the board or the list, kept for the next time the page opens */
export function setTasksLayout(layout: TasksLayout): void {
  if (layout === state.layout) return;
  setTasksUi({ layout });
  try { globalThis.localStorage?.setItem(LAYOUT_KEY, layout); } catch { /* not kept: the board next time */ }
}

export const openTasks = (view?: TasksView): void => setTasksUi({ open: true, ...(view ? { view } : {}) });
export const closeTasks = (): void => { if (state.open) setTasksUi({ open: false }); };
export const toggleTasks = (): void => setTasksUi({ open: !state.open });

/**
 * A task opened from elsewhere (a note's In Tasks mark): the Tasks tab, its group unfolded and its parents open, the row
 * brought into view and lit. False when the list doesn't have it (removed, or not this person's).
 */
export function showTask(id: string): boolean {
  const task = state.items.find((x) => x.id === id);
  if (!task) return false;
  const up: Task[] = [];
  for (let p = task.parentId; p;) { const t = state.items.find((x) => x.id === p); if (!t || up.includes(t)) break; up.push(t); p = t.parentId; }
  const statuses = new Set([task.status, ...up.map((t) => t.status)]);
  setTasksUi({ open: true, view: 'tasks', flash: id, folded: state.folded.filter((s) => !statuses.has(s)), collapsed: state.collapsed.filter((c) => !up.some((t) => t.id === c)) });
  return true;
}

let bridgeNow: TasksBridge | null = null;

/** one read at a time; a read asked for meanwhile runs once the current one is done */
function single(run: (bridge: TasksBridge) => Promise<void>) {
  let running: Promise<void> | null = null;
  let again: TasksBridge | null = null;
  const go = (bridge: TasksBridge): Promise<void> => {
    if (running) { again = bridge; return running; }
    const p: Promise<void> = run(bridge).finally(() => {
      if (running !== p) return;
      running = null;
      const next = again;
      again = null;
      if (next) void go(next);
    });
    running = p;
    return p;
  };
  return { go, reset: () => { running = null; again = null; } };
}

const refused = (e: { code?: string } | undefined): boolean => e?.code === 'unavailable' || e?.code === 'method_not_found';

/**
 * A read that failed while the computer's own list is still awaited (its link not quite up yet: a cloud computer waking,
 * a client a moment from connected) is tried again a few times, each a little later; a reconnect and `tasks.changed`
 * read it again too.
 */
export const RETRY_MS = 1000;
export const RETRY_MAX = 5;
let retries = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
function stopRetrying(): void {
  retries = 0;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
}
function retrySoon(bridge: TasksBridge, at: string | undefined): void {
  if (retries >= RETRY_MAX || retryTimer) return;
  retries += 1;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (bridge.where?.() === at && state.stale) void reloadTasks(bridge);
  }, RETRY_MS * retries);
}

const listRead = single(async (bridge) => {
  const at = bridge.where?.();
  try {
    const r = await bridge.call('tasks.list', { dismissed: false });
    if (bridge.where?.() !== at) return;
    stopRetrying();
    setTasksUi({ items: r.items, loaded: true, stale: false, unavailable: false });
    bridge.keep?.({ items: r.items, sync: state.sync });
  } catch (e) {
    if (bridge.where?.() !== at) return;
    // an older computer has no My tasks; any other failure (the link not up yet, or dropped) keeps what is shown (the
    // kept list, or "Loading") and asks again a little later
    if (refused(e as { code?: string })) { stopRetrying(); setTasksUi({ loaded: true, stale: false, unavailable: true, items: [] }); }
    else if (state.stale) retrySoon(bridge, at);
    else if (!state.loaded) setTasksUi({ loaded: true });
  }
});

// calendar sync on its own: its answer waits on the person's connected apps (the first listing after a computer wakes
// reaches Composio), and the list never waits for it
const syncRead = single(async (bridge) => {
  const at = bridge.where?.();
  // only the person sees sync; a member, a limited device or an older computer is refused, and the switch hides
  const sync = await bridge.call('tasks.sync.get', {}).catch(() => null);
  if (bridge.where?.() !== at) return;
  setTasksUi({ sync });
  if (!state.stale) bridge.keep?.({ items: state.items, sync });
});

/** reads the list again from the computer on screen (on `tasks.changed`, a reconnect, a switch of computer) */
export function reloadTasks(bridge: TasksBridge | null = bridgeNow): Promise<void> {
  if (!bridge) return Promise.resolve();
  bridgeNow = bridge;
  void syncRead.go(bridge);
  return listRead.go(bridge);
}

/**
 * Another computer is on screen (or the page's first look at one): its list as this window last saw it shows at once
 * (`stale` until the computer answers), or nothing and "Loading" when there is none; never the previous computer's.
 * Reads still running for the previous one are let go.
 */
export function showComputerTasks(bridge: TasksBridge): void {
  bridgeNow = bridge;
  listRead.reset();
  syncRead.reset();
  stopRetrying();
  const kept = bridge.kept?.() ?? null;
  setTasksUi({ items: kept?.items ?? [], loaded: !!kept, stale: true, unavailable: false, sync: kept?.sync ?? null, flash: null });
}

/** the day moved on (the window stayed open past midnight) */
export function tickToday(now = todayKey()): void {
  if (now !== state.today) setTasksUi({ today: now });
}

const put = (t: Task) => setTasksUi({ items: state.items.some((x) => x.id === t.id) ? state.items.map((x) => (x.id === t.id ? t : x)) : [...state.items, t] });

/** a change, shown at once and kept by the computer; what it refuses puts the task back and says so */
export async function changeTask(bridge: TasksBridge, id: string, patch: TaskPatch, failed: string): Promise<void> {
  const before = state.items.find((x) => x.id === id);
  if (before) {
    const shown: Task = { ...before, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== null && v !== undefined)) } as Task;
    for (const [k, v] of Object.entries(patch)) if (v === null) delete (shown as Record<string, unknown>)[k];
    if (patch.review === 'dismissed') setTasksUi({ items: state.items.filter((x) => x.id !== id) });
    else put(shown);
  }
  try {
    const t = await bridge.call('tasks.update', { id, patch });
    if (t.review === 'dismissed') setTasksUi({ items: state.items.filter((x) => x.id !== id) });
    else put(t);
  } catch (e) {
    if (before) put(before);
    bridge.toast(failed, 'error');
    void reloadTasks(bridge);
    throw e;
  }
}

/**
 * A task moved to another state (a card dropped on a column, the status menu, the arrow keys): shown at once and kept
 * by the computer, which decides who may (only the assignee or an admin moves a person's task on a team's computer); a
 * refusal puts it back and says so. False when there was nothing to move: no such task, or it is already there.
 */
export async function moveTask(bridge: TasksBridge, id: string, status: TaskStatus, failed: string): Promise<boolean> {
  const task = state.items.find((x) => x.id === id);
  if (!task || task.status === status) return false;
  await changeTask(bridge, id, { status }, failed);
  return true;
}

/** where a card was let go: the task it carries (`TASK_DRAG_TYPE`) to the column's state */
export const TASK_DRAG_TYPE = 'application/x-labib-task';
export function dropTask(bridge: TasksBridge, data: Pick<DataTransfer, 'getData'>, status: TaskStatus, failed: string): Promise<boolean> {
  const id = data.getData(TASK_DRAG_TYPE);
  return id ? moveTask(bridge, id, status, failed).catch(() => false) : Promise.resolve(false);
}

export async function addTask(bridge: TasksBridge, input: MethodParams<'tasks.add'>, failed: string): Promise<Task | null> {
  try {
    const t = await bridge.call('tasks.add', input);
    put(t);
    return t;
  } catch {
    bridge.toast(failed, 'error');
    return null;
  }
}

export async function removeTask(bridge: TasksBridge, id: string, failed: string): Promise<void> {
  try {
    await bridge.call('tasks.remove', { id });
    void reloadTasks(bridge);
  } catch {
    bridge.toast(failed, 'error');
  }
}

/** calendar sync on (a connected calendar's slug) or off (null); what the computer refuses is said, and nothing changes */
export async function setTaskSync(bridge: TasksBridge, app: string | null, failed: string): Promise<void> {
  try {
    setTasksUi({ sync: await bridge.call('tasks.sync.set', { app }) });
  } catch {
    bridge.toast(failed, 'error');
  }
}

/** for tests: start again */
export function resetTasksUi(patch: Partial<TasksUi> = {}): void {
  state = { ...initial(), ...patch };
  bridgeNow = null;
  listRead.reset();
  syncRead.reset();
  stopRetrying();
  for (const l of listeners) l();
}

/**
 * My tasks on the phone (the Tasks tab): the list as the computer keeps it (`tasks.*`, labib/packages/tasks), in the
 * desktop's three groups with each task's subtasks under it, and dates in words with Latin digits and the Gregorian
 * calendar in Arabic too. Pure: the model (platform/app.ts) holds the list, the screen draws it.
 */
import type { Task, TaskStatus } from '@appubot/protocol';
import { addDays, dayKey, dueNowCount, fromDayKey, timeWords } from '@labib/tasks';

export { dayKey, dueNowCount };

export interface PhoneTasks {
  items: Task[];
  /** there is a list to show: the computer's, or the one this phone last saw there (`stale`) */
  loaded: boolean;
  /** the computer has no My tasks (an older Labib) */
  unavailable: boolean;
  /** what is shown is the list last seen there (or nothing yet): the computer's own answer is on its way */
  stale: boolean;
}
export const emptyTasks = (): PhoneTasks => ({ items: [], loaded: false, unavailable: false, stale: false });

/**
 * A computer comes on screen: the list this phone last saw there (this run, or kept from an earlier one: tasksKept.ts)
 * shows at once until it answers, or nothing
 * yet and "Loading" (a sleeping cloud computer takes a while to wake).
 */
export const tasksOnArrival = (kept: readonly Task[] | undefined): PhoneTasks => ({ items: kept ? [...kept] : [], loaded: !!kept, unavailable: false, stale: true });
/** the computer's own list */
export const tasksAnswered = (items: Task[]): PhoneTasks => ({ items, loaded: true, unavailable: false, stale: false });
/**
 * The computer couldn't be asked: an older one has no My tasks; otherwise (the link dropped, still waking) what is shown
 * stays, the list last seen or "Loading", until the next hello reads it again.
 */
export function tasksNotRead(m: PhoneTasks, code: string | undefined): PhoneTasks {
  if (code === 'unavailable' || code === 'method_not_found') return { items: [], loaded: true, unavailable: true, stale: false };
  return m.stale ? m : { ...m, loaded: true };
}
/** the quiet word over the list: "Loading" before any list, "Updating" over the one last seen, nothing once it answered */
export function tasksWaiting(m: PhoneTasks): 'loading' | 'updating' | null {
  if (m.unavailable) return null;
  if (!m.loaded) return 'loading';
  return m.stale ? 'updating' : null;
}

export const STATUSES: readonly TaskStatus[] = ['todo', 'in_progress', 'done'];

/** a row of the list: the task, how deep it sits, its subtasks' count and how many open tasks it waits on */
export interface TaskLine { task: Task; depth: number; subtasks: number; blocked: number }

/** the three groups, each a flat list of rows: a task, then its subtasks under it (whatever their own state) */
export function taskSections(items: readonly Task[]): { status: TaskStatus; lines: TaskLine[] }[] {
  const ids = new Set(items.map((t) => t.id));
  const kids = (id: string) => items.filter((t) => t.parentId === id);
  const blocked = (t: Task) => t.blockedBy.filter((b) => items.some((x) => x.id === b && x.status !== 'done')).length;
  const count = (id: string, seen: Set<string>): number => kids(id).reduce((n, k) => (seen.has(k.id) ? n : (seen.add(k.id), n + 1 + count(k.id, seen))), 0);
  const lines = (t: Task, depth: number, seen: Set<string>): TaskLine[] => {
    seen.add(t.id);
    return [{ task: t, depth, subtasks: count(t.id, new Set([t.id])), blocked: blocked(t) }, ...kids(t.id).filter((k) => !seen.has(k.id)).flatMap((k) => lines(k, depth + 1, seen))];
  };
  return STATUSES.map((status) => {
    const seen = new Set<string>();
    return { status, lines: items.filter((t) => t.status === status && !(t.parentId && ids.has(t.parentId))).flatMap((t) => lines(t, 0, seen)) };
  });
}

/**
 * The status action on a task (its sheet): the three states, the task's own marked. A choice of its own state changes
 * nothing; another is the change sent to the computer, which decides who may (`tasks.update`).
 */
export function statusChoices(t: Pick<Task, 'status'>): { status: TaskStatus; current: boolean }[] {
  return STATUSES.map((status) => ({ status, current: status === t.status }));
}
export const statusChange = (t: Pick<Task, 'status'>, status: TaskStatus): { status: TaskStatus } | null => (status === t.status ? null : { status });

/** the list with this task as the computer now has it (a dismissed one leaves) */
export function withTask(items: readonly Task[], t: Task): Task[] {
  if (t.review === 'dismissed') return items.filter((x) => x.id !== t.id);
  return items.some((x) => x.id === t.id) ? items.map((x) => (x.id === t.id ? t : x)) : [...items, t];
}

/** a due day in words with its time when it has one ("Tomorrow 5:00 PM", «غدًا 5:00 م»), and whether it has passed for an open task */
export function dueLabel(t: Task, today: string, lang: 'en' | 'ar', words: { today: string; tomorrow: string; yesterday: string }): { text: string; overdue: boolean } | null {
  if (!t.due) return null;
  const overdue = t.status !== 'done' && t.due < today;
  const at = t.time ? ` ${timeWords(t.time, lang)}` : '';
  if (t.due === today) return { text: words.today + at, overdue };
  if (t.due === addDays(today, 1)) return { text: words.tomorrow + at, overdue };
  if (t.due === addDays(today, -1)) return { text: words.yesterday + at, overdue };
  const sameYear = t.due.slice(0, 4) === today.slice(0, 4);
  const text = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA-u-nu-latn-ca-gregory' : 'en-GB', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) }).format(fromDayKey(t.due));
  return { text: text + at, overdue };
}

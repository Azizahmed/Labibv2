/**
 * What the My tasks page draws, worked out without React: the groups with their subtasks, the blocked marks, the days
 * of the Schedule's month and week, and dates in words. Dates read with Latin digits and the Gregorian calendar in Arabic
 * too (`ar-SA-u-nu-latn-ca-gregory`).
 */
import type { Task, TaskPriority, TaskStatus } from '@appubot/protocol';
import { addDays, dayKey, fromDayKey } from '@labib/tasks';

export { addDays, dayKey, fromDayKey, dueNowCount, isDueNow } from '@labib/tasks';

export const STATUSES: readonly TaskStatus[] = ['todo', 'in_progress', 'done'];
export const PRIORITIES: readonly TaskPriority[] = ['urgent', 'high', 'normal', 'low'];

/** a task with the subtasks shown under it */
export interface TaskNode { task: Task; children: TaskNode[] }

/**
 * The page's three groups, To do, In progress and Done, each holding its top tasks (a task whose parent isn't on the
 * list stands on its own), their subtasks under them whatever their own state, in the order they were made.
 */
export function groupTasks(items: readonly Task[]): Record<TaskStatus, TaskNode[]> {
  const ids = new Set(items.map((t) => t.id));
  const kids = new Map<string, Task[]>();
  for (const t of items) if (t.parentId && ids.has(t.parentId)) kids.set(t.parentId, [...(kids.get(t.parentId) ?? []), t]);
  const seen = new Set<string>();
  const node = (t: Task): TaskNode => {
    seen.add(t.id);
    return { task: t, children: (kids.get(t.id) ?? []).filter((c) => !seen.has(c.id)).map(node) };
  };
  const out: Record<TaskStatus, TaskNode[]> = { todo: [], in_progress: [], done: [] };
  for (const t of items) if (!(t.parentId && ids.has(t.parentId))) out[t.status].push(node(t));
  return out;
}

/** how many tasks a group holds, subtasks included */
export const countNodes = (nodes: readonly TaskNode[]): number => nodes.reduce((n, x) => n + 1 + countNodes(x.children), 0);

/** the tasks this one still waits on: the ones it names that aren't done */
export function openBlockers(t: Task, items: readonly Task[]): Task[] {
  return t.blockedBy.flatMap((id) => { const b = items.find((x) => x.id === id); return b && b.status !== 'done' ? [b] : []; });
}

/** the flag's colour for a priority (the reference's: red, amber, blue, grey) */
export const PRIORITY_TONE: Record<TaskPriority, string> = { urgent: 'urgent', high: 'high', normal: 'normal', low: 'low' };

/** the locale dates are written in: Latin digits and the Gregorian calendar in Arabic as well */
export const dateLocale = (lang: 'en' | 'ar'): string => (lang === 'ar' ? 'ar-SA-u-nu-latn-ca-gregory' : 'en-GB');

/** a due day in words: Today, Tomorrow, Yesterday, or the day ("3 Dec", "3 ديسمبر"), with the year when it isn't this one */
export function dueWords(due: string, today: string, lang: 'en' | 'ar', words: { today: string; tomorrow: string; yesterday: string }): string {
  if (due === today) return words.today;
  if (due === addDays(today, 1)) return words.tomorrow;
  if (due === addDays(today, -1)) return words.yesterday;
  const d = fromDayKey(due);
  const sameYear = due.slice(0, 4) === today.slice(0, 4);
  return new Intl.DateTimeFormat(dateLocale(lang), { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) }).format(d);
}

/** a day in full, for a calendar cell's name ("Thursday 3 December 2026") */
export const longDay = (key: string, lang: 'en' | 'ar'): string =>
  new Intl.DateTimeFormat(dateLocale(lang), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(fromDayKey(key));

/** a month's title ("December 2026", "ديسمبر 2026") */
export const monthTitle = (key: string, lang: 'en' | 'ar'): string =>
  new Intl.DateTimeFormat(dateLocale(lang), { month: 'long', year: 'numeric' }).format(fromDayKey(key));

/** a day of the month alone, in Latin digits */
export const dayNumber = (key: string): string => String(Number(key.slice(8, 10)));

/** the week starts on Sunday, as in Saudi Arabia */
export const weekStart = (key: string): string => addDays(key, -fromDayKey(key).getDay());

/** the seven short weekday names from Sunday */
export function weekdayNames(lang: 'en' | 'ar'): string[] {
  const f = new Intl.DateTimeFormat(dateLocale(lang), { weekday: 'short' });
  return Array.from({ length: 7 }, (_, i) => f.format(fromDayKey(addDays('2026-11-29', i)))); // 29 Nov 2026 was a Sunday
}

/** the weeks a month's calendar shows: whole weeks from the Sunday on or before the 1st to the Saturday on or after its last day */
export function monthGrid(anchor: string): string[][] {
  const first = `${anchor.slice(0, 7)}-01`;
  const d = fromDayKey(first);
  const last = dayKey(new Date(d.getFullYear(), d.getMonth() + 1, 0, 12));
  const weeks: string[][] = [];
  for (let start = weekStart(first); start <= last; start = addDays(start, 7)) weeks.push(Array.from({ length: 7 }, (_, i) => addDays(start, i)));
  return weeks;
}

/** the week a day falls in, Sunday first */
export const weekDays = (anchor: string): string[] => Array.from({ length: 7 }, (_, i) => addDays(weekStart(anchor), i));

/** the next or previous month's (or week's) anchor */
export function shiftAnchor(anchor: string, mode: 'month' | 'week', by: number): string {
  if (mode === 'week') return addDays(anchor, 7 * by);
  const d = fromDayKey(`${anchor.slice(0, 7)}-01`);
  return dayKey(new Date(d.getFullYear(), d.getMonth() + by, 1, 12));
}

/** the tasks due on each day (not the dismissed ones), most urgent first */
export function tasksByDay(items: readonly Task[]): Map<string, Task[]> {
  const rank = (p: TaskPriority) => PRIORITIES.indexOf(p);
  const out = new Map<string, Task[]>();
  for (const t of items) if (t.due && t.review !== 'dismissed') out.set(t.due, [...(out.get(t.due) ?? []), t]);
  for (const list of out.values()) list.sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || rank(a.priority) - rank(b.priority));
  return out;
}

/** today, where this window runs */
export const todayKey = (): string => dayKey(new Date());

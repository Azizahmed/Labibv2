/**
 * What the My tasks page draws, worked out without React: the groups with their subtasks, the blocked marks, the days
 * of the Schedule's month and week, and dates in words. Dates read with Latin digits and the Gregorian calendar in Arabic
 * too (`ar-SA-u-nu-latn-ca-gregory`).
 */
import type { Task, TaskPriority, TaskStatus } from '@appubot/protocol';
import { clockHours } from '@appubot/chat-core';
import { addDays, dayKey, fromDayKey, minutesOf, timeOf, timeWords, DEFAULT_EVENT_MINUTES } from '@labib/tasks';

export { addDays, dayKey, fromDayKey, dueNowCount, isDueNow, timeWords, durationWords, minutesOf, timeOf, parseTime } from '@labib/tasks';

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

/**
 * The board's three columns: every task under its own state (a subtask too, with its parent named on its card), in the
 * order they were made, as the list keeps them. The order within a column isn't kept anywhere: a team's shared list
 * would need one order for everyone, so the cards stay in the list's order.
 */
export function boardColumns(items: readonly Task[]): Record<TaskStatus, Task[]> {
  const out: Record<TaskStatus, Task[]> = { todo: [], in_progress: [], done: [] };
  for (const t of items) out[t.status].push(t);
  return out;
}

/** the state an arrow key moves a card to, following the reading direction (in Arabic ← goes on to the next column) */
export function statusByKey(status: TaskStatus, key: string, rtl: boolean): TaskStatus | null {
  const step = key === 'ArrowRight' ? (rtl ? -1 : 1) : key === 'ArrowLeft' ? (rtl ? 1 : -1) : key === 'Home' ? -9 : key === 'End' ? 9 : 0;
  if (!step) return null;
  const at = Math.min(Math.max(STATUSES.indexOf(status) + step, 0), STATUSES.length - 1);
  return STATUSES[at] === status ? null : STATUSES[at]!;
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

/** the clock the person chose in Appearance (24-hour, or 12 by default in both languages) */
export const clockStyle = (): '12h' | '24h' => (clockHours().hourCycle === 'h23' ? '24h' : '12h');

/**
 * A task's due day and time in words: "Tomorrow 5:00 PM", «غدًا 5:00 م», "3 Dec 9:30 AM", or the day alone for an
 * all-day task. Latin digits in Arabic too.
 */
export function dueLabel(t: Pick<Task, 'due' | 'time'>, today: string, lang: 'en' | 'ar', words: { today: string; tomorrow: string; yesterday: string }, clock: '12h' | '24h' = '12h'): string {
  if (!t.due) return '';
  const day = dueWords(t.due, today, lang, words);
  return t.time ? `${day} ${timeWords(t.time, lang, clock)}` : day;
}

/* ------------------------------------------------------------------ the week's hours */

/** the height of one hour in the week view, in px */
export const HOUR_PX = 48;
/** what a drag in the week view snaps to, in minutes */
export const SNAP_MINUTES = 15;
/** a timed task with no length is drawn this long */
export const BLOCK_MINUTES = DEFAULT_EVENT_MINUTES;

/** the time at `y` px down a day's column of hours, snapped to `snap` minutes and kept inside the day */
export function timeAt(y: number, hourPx = HOUR_PX, snap = SNAP_MINUTES): string {
  const m = Math.round(((y / hourPx) * 60) / snap) * snap;
  return timeOf(Math.min(Math.max(m, 0), 24 * 60 - snap));
}

/** a timed task placed in its day's column: from the top and how tall (px), and which of the side-by-side lanes */
export interface Placed { task: Task; top: number; height: number; lane: number; lanes: number }

/**
 * Lays one day's timed tasks out at their hours: each one from its time for its length (30 minutes when it has none,
 * cut at midnight); tasks that overlap share the width in lanes, as a calendar's week does.
 */
export function layoutDay(tasks: readonly Task[], hourPx = HOUR_PX): Placed[] {
  const timed = tasks.filter((t) => t.time).map((t) => {
    const start = minutesOf(t.time!);
    const end = Math.min(start + (t.duration ?? BLOCK_MINUTES), 24 * 60);
    return { task: t, start, end };
  }).sort((a, b) => a.start - b.start || b.end - a.end);
  const out: Placed[] = [];
  // clusters of tasks that overlap one another; each takes the first lane free at its start
  let cluster: { item: (typeof timed)[number]; lane: number }[] = [];
  let clusterEnd = -1;
  const flush = () => {
    const lanes = Math.max(1, ...cluster.map((c) => c.lane + 1));
    for (const c of cluster) {
      out.push({ task: c.item.task, top: (c.item.start / 60) * hourPx, height: Math.max(((c.item.end - c.item.start) / 60) * hourPx, hourPx / 4), lane: c.lane, lanes });
    }
    cluster = [];
  };
  for (const item of timed) {
    if (item.start >= clusterEnd && cluster.length) flush();
    const busy = new Set(cluster.filter((c) => c.item.end > item.start).map((c) => c.lane));
    let lane = 0;
    while (busy.has(lane)) lane++;
    cluster.push({ item, lane });
    clusterEnd = Math.max(clusterEnd, item.end);
  }
  if (cluster.length) flush();
  return out;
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

/** the seven short weekday names from Sunday (`narrow`: one letter in English, the name's first letter in Arabic, for small grids) */
export function weekdayNames(lang: 'en' | 'ar', width: 'short' | 'narrow' = 'short'): string[] {
  const f = new Intl.DateTimeFormat(dateLocale(lang), { weekday: width });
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

/** the tasks due on each day (not the dismissed ones): the all-day ones first, most urgent first, then by their time */
export function tasksByDay(items: readonly Task[]): Map<string, Task[]> {
  const rank = (p: TaskPriority) => PRIORITIES.indexOf(p);
  const out = new Map<string, Task[]>();
  for (const t of items) if (t.due && t.review !== 'dismissed') out.set(t.due, [...(out.get(t.due) ?? []), t]);
  for (const list of out.values()) {
    list.sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done')
      || Number(!!a.time) - Number(!!b.time)
      || (a.time && b.time ? minutesOf(a.time) - minutesOf(b.time) : 0)
      || rank(a.priority) - rank(b.priority));
  }
  return out;
}

/* ------------------------------------------------------------------ the date picker */

/** the day a key moves the picker's focus to (arrows follow the reading direction: in Arabic → goes back a day) */
export function moveDay(day: string, key: string, rtl: boolean): string | null {
  switch (key) {
    case 'ArrowLeft': return addDays(day, rtl ? 1 : -1);
    case 'ArrowRight': return addDays(day, rtl ? -1 : 1);
    case 'ArrowUp': return addDays(day, -7);
    case 'ArrowDown': return addDays(day, 7);
    case 'Home': return weekStart(day);
    case 'End': return addDays(weekStart(day), 6);
    case 'PageUp': return sameDayIn(day, -1);
    case 'PageDown': return sameDayIn(day, 1);
    default: return null;
  }
}

/** the same day of another month, or that month's last day when it is shorter */
function sameDayIn(day: string, by: number): string {
  const d = fromDayKey(day);
  const last = new Date(d.getFullYear(), d.getMonth() + by + 1, 0, 12).getDate();
  return dayKey(new Date(d.getFullYear(), d.getMonth() + by, Math.min(d.getDate(), last), 12));
}

/** the times the picker lists: every half hour, with the task's own time among them when it is between */
export function timeChoices(current?: string, step = 30): string[] {
  const out = Array.from({ length: (24 * 60) / step }, (_, i) => timeOf(i * step));
  if (current && !out.includes(current)) out.push(current);
  return out.sort((a, b) => minutesOf(a) - minutesOf(b));
}

/** the lengths a meeting can be given in the picker, in minutes */
export const DURATIONS: readonly number[] = [15, 30, 45, 60, 90, 120];

/** today, where this window runs */
export const todayKey = (): string => dayKey(new Date());

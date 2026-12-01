/** Days for My tasks: a task's dates are the day alone (YYYY-MM-DD), read in the computer's own time zone. */
import type { Task } from '@appubot/protocol';

const pad = (n: number): string => String(n).padStart(2, '0');

/** the day `d` falls on where this runs, as YYYY-MM-DD */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** YYYY-MM-DD as a local date at noon (clear of daylight-saving edges) */
export function fromDayKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1, 12);
}

export function addDays(key: string, n: number): string {
  const d = fromDayKey(key);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}

/** an open task of the person's that is due today or before (the rail's badge, the only reminder for now: decision 3) */
export function isDueNow(t: Task, today: string): boolean {
  return t.status !== 'done' && t.review !== 'dismissed' && t.assignee.kind === 'person' && !!t.due && t.due <= today;
}

/** how many of these tasks are open and due today or overdue (the rail's badge) */
export function dueNowCount(items: readonly Task[], today: string): number {
  return items.reduce((n, t) => n + (isDueNow(t, today) ? 1 : 0), 0);
}

/**
 * My tasks' calendar sync, one way: Labib to the calendar the person connected in Apps (Google Calendar), off until
 * they switch it on. Pure of files and networks: the host (host.ts) gives it the book's tasks, a way to note a task's
 * event (`TaskBook.link`) and the calendar (calendar.ts, or a fake in the tests).
 *
 * - A task gets an event when it has a day and a time, is the person's (assigned to them, on their own computer's list,
 *   not a team member's), is not dismissed, and is not a capture still waiting for Keep: a bot's capture reaches the
 *   calendar once the person keeps it. A finished task keeps its event but never gets a new one, nor does a day past.
 * - The event follows the task: a new title, notes, day, time or length updates it; a task deleted or dismissed, or
 *   one whose time is taken away, deletes it. The event's link stays on the task (`calendar`).
 * - Changes made in the calendar don't come back to Labib (that is the two-way sync of a later round).
 *
 * Every change is worked through in order, one pass at a time; a pass that comes while one runs is folded into the next.
 * A task the calendar refused isn't tried again until it changes, or sync is switched on again.
 */
import type { Task, TaskCalendarLink } from '@appubot/protocol';
import { addDays, minutesOf, timeOf } from './dates';

/** what the calendar is given for a task */
export interface CalendarEvent {
  title: string;
  notes: string;
  /** YYYY-MM-DD */
  day: string;
  /** HH:MM on the computer's clock */
  time: string;
  /** minutes; a task with none is shown for 30 */
  duration: number;
  /** the computer's time zone (IANA) */
  timeZone: string;
}

/** one calendar app the person connected */
export interface TaskCalendar {
  /** its slug in Apps (`googlecalendar`) */
  app: string;
  name: string;
  create(e: CalendarEvent): Promise<{ eventId: string; url?: string }>;
  update(eventId: string, e: CalendarEvent): Promise<{ url?: string } | void>;
  /** deleting one that is already gone is not an error */
  remove(eventId: string): Promise<void>;
}

/** a task's length in the calendar when it has none */
export const DEFAULT_EVENT_MINUTES = 30;

/** whether this task belongs in the person's calendar */
export function wantsEvent(t: Task): boolean {
  return !!t.due && !!t.time && t.assignee.kind === 'person' && t.assignee.id === undefined && t.owner === undefined
    && t.review !== 'dismissed' && t.review !== 'pending';
}

/** what the event says, to see whether it must change */
export const eventSig = (t: Task): string => JSON.stringify([t.title, t.notes, t.due, t.time, t.duration ?? null]);

export function eventOf(t: Task, timeZone: string): CalendarEvent {
  return { title: t.title, notes: t.notes, day: t.due!, time: t.time!, duration: t.duration ?? DEFAULT_EVENT_MINUTES, timeZone };
}

/** when an event ends: its day and time (a meeting past midnight ends the next day) */
export function eventEnd(e: Pick<CalendarEvent, 'day' | 'time' | 'duration'>): { day: string; time: string } {
  const end = minutesOf(e.time) + e.duration;
  return { day: addDays(e.day, Math.floor(end / 1440)), time: timeOf(end) };
}

export interface CalendarSyncOptions {
  /** the book's tasks now */
  items: () => Task[];
  /** note (or take away) the event a task is synced to */
  link: (id: string, calendar: TaskCalendarLink | null) => void;
  /** the calendar sync writes to, or null while sync is off */
  calendar: () => Promise<TaskCalendar | null>;
  today: () => string;
  /** whether this copy of Labib is the one that writes tasks' events (one of them does; a task removed here is taken out here) */
  writes?: () => boolean;
  timeZone?: () => string;
  /** a pass ended: the first error it met, or none */
  onResult?: (error: string | undefined) => void;
  log?: (msg: string) => void;
}

export interface CalendarSync {
  /** the tasks changed (or sync was switched on): bring the calendar up to date */
  kick(o?: { retry?: boolean }): Promise<void>;
  /** these tasks went on another copy of Labib, which takes their events out itself */
  forget(ids: Iterable<string>): void;
  /** the passes so far are done (tests) */
  idle(): Promise<void>;
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function createCalendarSync(o: CalendarSyncOptions): CalendarSync {
  const zone = o.timeZone ?? (() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  /** the events tasks had at the end of the last pass, to find the tasks that went */
  let known = new Map<string, TaskCalendarLink>();
  /** a task the calendar refused, as it was then: not tried again until it changes */
  const refused = new Map<string, string>();
  let running: Promise<void> | null = null;
  let again = false;

  const pass = async (): Promise<void> => {
    const cal = await o.calendar();
    const items = o.items();
    if (!cal) { known = linksOf(items); return; }
    let error: string | undefined;
    const fail = (e: unknown) => {
      error ??= message(e);
      o.log?.(`tasks: the calendar refused a change: ${message(e)}`);
    };
    // the events of tasks that went (deleted with their subtasks); one the calendar refused is tried on the next pass
    const ids = new Set(items.map((t) => t.id));
    const unremoved = new Map<string, TaskCalendarLink>();
    for (const [id, link] of known) {
      if (ids.has(id) || link.app !== cal.app) continue;
      try { await cal.remove(link.eventId); } catch (e) { unremoved.set(id, link); fail(e); }
    }
    const today = o.today();
    for (const t of (o.writes?.() ?? true) ? items : []) {
      const link = t.calendar && t.calendar.app === cal.app ? t.calendar : undefined;
      const sig = eventSig(t);
      if (refused.get(t.id) === sig) continue;
      try {
        if (wantsEvent(t)) {
          if (!link) {
            if (t.status === 'done' || t.due! < today) continue;
            const r = await cal.create(eventOf(t, zone()));
            o.link(t.id, { app: cal.app, eventId: r.eventId, ...(r.url ? { url: r.url } : {}), sig });
          } else if (link.sig !== sig) {
            const r = await cal.update(link.eventId, eventOf(t, zone()));
            const url = (r && r.url) || link.url;
            o.link(t.id, { ...link, ...(url ? { url } : {}), sig });
          }
        } else if (link) {
          await cal.remove(link.eventId);
          o.link(t.id, null);
        }
        refused.delete(t.id);
      } catch (e) {
        refused.set(t.id, sig);
        fail(e);
      }
    }
    known = new Map([...unremoved, ...linksOf(o.items())]);
    o.onResult?.(error);
  };

  const kick = (k: { retry?: boolean } = {}): Promise<void> => {
    if (k.retry) refused.clear();
    if (running) { again = true; return running; }
    running = pass()
      .catch((e: unknown) => { o.log?.(`tasks: calendar sync stopped: ${message(e)}`); o.onResult?.(message(e)); })
      .finally(() => {
        running = null;
        if (again) { again = false; void kick(); }
      });
    return running;
  };

  return {
    kick,
    forget(ids) { for (const id of ids) known.delete(id); },
    async idle() { while (running) await running; },
  };
}

function linksOf(items: readonly Task[]): Map<string, TaskCalendarLink> {
  return new Map(items.flatMap((t) => (t.calendar ? [[t.id, t.calendar] as const] : [])));
}

/**
 * The calendars My tasks can sync to (sync.ts), reached through the person's connected apps (AppuBot's Apps page,
 * Composio): the computer runs the app's own tools for the person, with their default account of that app. Google
 * Calendar for now; another calendar app is one more entry in `CALENDAR_APPS`.
 */
import { eventEnd, type CalendarEvent, type TaskCalendar } from './sync';

/** what the host needs of the core's connected apps (apps/desktop's `ComposioService`) */
export interface ConnectedApps {
  connections(): Promise<{ slug: string; status: string }[]>;
  /** one tool of one of the person's apps, run by the computer (not a bot): Composio's multi-execute answer as text */
  runForPerson(tool: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }>;
}

interface CalendarApp {
  name: string;
  create: string;
  update: string;
  remove: string;
  /** the tool's arguments for an event */
  args(e: CalendarEvent): Record<string, unknown>;
}

/** YYYY-MM-DD and HH:MM as a local date-time without a zone ("2026-12-03T17:00:00"), read in `timezone` */
const localDateTime = (day: string, time: string): string => `${day}T${time}:00`;

export const CALENDAR_APPS: Record<string, CalendarApp> = {
  googlecalendar: {
    name: 'Google Calendar',
    create: 'GOOGLECALENDAR_CREATE_EVENT',
    update: 'GOOGLECALENDAR_UPDATE_EVENT',
    remove: 'GOOGLECALENDAR_DELETE_EVENT',
    args: (e) => {
      const end = eventEnd(e);
      return {
        calendar_id: 'primary',
        summary: e.title,
        description: e.notes,
        start_datetime: localDateTime(e.day, e.time),
        end_datetime: localDateTime(end.day, end.time),
        event_duration_hour: Math.floor(e.duration / 60),
        event_duration_minutes: e.duration % 60,
        timezone: e.timeZone,
      };
    },
  },
};

/** an app answer's JSON, or null */
function parse(text: string): unknown {
  try { return JSON.parse(text); } catch { return null; }
}

/** the first object (depth first) that has one of these keys */
function find(v: unknown, test: (o: Record<string, unknown>) => boolean, depth = 0): Record<string, unknown> | null {
  if (!v || typeof v !== 'object' || depth > 8) return null;
  if (!Array.isArray(v) && test(v as Record<string, unknown>)) return v as Record<string, unknown>;
  for (const x of Array.isArray(v) ? v : Object.values(v)) {
    const r = find(x, test, depth + 1);
    if (r) return r;
  }
  return null;
}

/** the error an app answer carries, if any (Composio reports a failed tool as `successful: false` with `error`) */
export function answerError(text: string, isError: boolean): string | undefined {
  const j = parse(text);
  const failed = find(j, (o) => o.successful === false || (typeof o.error === 'string' && o.error !== ''));
  if (failed) return typeof failed.error === 'string' && failed.error ? failed.error : 'The calendar refused it.';
  if (isError) return text.slice(0, 300) || 'The calendar refused it.';
  return undefined;
}

/** the event an app answer describes: its id and its page */
export function eventIn(text: string): { eventId?: string; url?: string } {
  const j = parse(text);
  const ev = find(j, (o) => typeof o.htmlLink === 'string' || (o.kind === 'calendar#event' && typeof o.id === 'string'));
  if (!ev) return {};
  return { ...(typeof ev.id === 'string' ? { eventId: ev.id } : {}), ...(typeof ev.htmlLink === 'string' ? { url: ev.htmlLink } : {}) };
}

/** one connected calendar, through the person's apps */
export function appCalendar(apps: ConnectedApps, slug: string): TaskCalendar | null {
  const app = CALENDAR_APPS[slug];
  if (!app) return null;
  const run = async (tool: string, args: Record<string, unknown>): Promise<string> => {
    const r = await apps.runForPerson(tool, args);
    const err = answerError(r.text, r.isError);
    if (err) throw new Error(`${app.name}: ${err}`);
    return r.text;
  };
  return {
    app: slug,
    name: app.name,
    async create(e) {
      const ev = eventIn(await run(app.create, app.args(e)));
      if (!ev.eventId) throw new Error(`${app.name} didn’t say which event it made.`);
      return { eventId: ev.eventId, ...(ev.url ? { url: ev.url } : {}) };
    },
    async update(eventId, e) {
      const ev = eventIn(await run(app.update, { ...app.args(e), event_id: eventId }));
      return ev.url ? { url: ev.url } : undefined;
    },
    async remove(eventId) {
      try {
        await run(app.remove, { calendar_id: 'primary', event_id: eventId });
      } catch (e) {
        // already deleted in the calendar
        if (/not ?found|404|deleted|gone/i.test(e instanceof Error ? e.message : String(e))) return;
        throw e;
      }
    },
  };
}

/** the calendars the person connected in Apps that sync can use */
export async function connectedCalendars(apps: ConnectedApps | undefined): Promise<{ slug: string; name: string }[]> {
  if (!apps) return [];
  let list: { slug: string; status: string }[];
  try { list = await apps.connections(); } catch { return []; }
  const slugs = new Set(list.filter((c) => c.status.toUpperCase() === 'ACTIVE' && CALENDAR_APPS[c.slug]).map((c) => c.slug));
  return [...slugs].map((slug) => ({ slug, name: CALENDAR_APPS[slug]!.name }));
}

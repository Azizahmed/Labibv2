/**
 * Calendar sync (the owner's finding #67), one way, with a fake calendar connector: off by default and nothing reaches
 * the calendar; switched on by the person alone, a timed task gets an event and keeps its link, a change of title or
 * time follows, a time taken away, a dismiss or a delete takes the event away; a capture waits for Keep; a member's or a
 * bot's task stays out. Also the connected-apps adapter (Google Calendar through Composio) with a fake Apps service.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Task } from '@appubot/protocol';
import { CALENDAR_APPS, appCalendar, answerError, connectedCalendars, eventIn, type ConnectedApps } from '../src/calendar';
import { TASKS_FILE, createTasksHost, type TaskCaller, type TasksCore, type TasksHostApi } from '../src/host';
import { eventEnd, type CalendarEvent, type TaskCalendar } from '../src/sync';

/** a calendar that keeps its events in memory and says what it was asked */
function fakeCalendar(app = 'googlecalendar') {
  const events = new Map<string, CalendarEvent>();
  const log: string[] = [];
  let next = 0;
  let down = false;
  const cal: TaskCalendar = {
    app, name: 'Google Calendar',
    async create(e) {
      if (down) throw new Error('Google Calendar: unreachable');
      const id = `ev${++next}`;
      events.set(id, e);
      log.push(`create ${e.title} ${e.day} ${e.time} ${e.duration}`);
      return { eventId: id, url: `https://calendar.example/${id}` };
    },
    async update(id, e) {
      if (down) throw new Error('Google Calendar: unreachable');
      events.set(id, e);
      log.push(`update ${id} ${e.title} ${e.day} ${e.time} ${e.duration}`);
    },
    async remove(id) {
      if (down) throw new Error('Google Calendar: unreachable');
      events.delete(id);
      log.push(`remove ${id}`);
    },
  };
  return { cal, events, log, setDown: (v: boolean) => { down = v; } };
}

const owner: TaskCaller = { role: 'owner' };
const NOW = new Date(2026, 11, 2, 9, 0).getTime(); // 2 Dec 2026, 09:00 where the test runs
const TOMORROW = '2026-12-03';

let dir: string;
let fake: ReturnType<typeof fakeCalendar>;
let host: TasksHostApi;
let emitted = 0;
let botId = 'b_ledger';

function start(o: { calendars?: { slug: string; name: string }[] } = {}): TasksHostApi {
  const core: TasksCore = {
    paths: { dataDir: dir },
    bus: { emit: () => { emitted++; } },
    log: { warn: () => undefined },
    s: {
      bots: { get: () => undefined },
      threads: { messages: () => [{ role: 'user', via: 'desktop' }] },
    },
  };
  return createTasksHost(core, {
    fail: (code, message) => Object.assign(new Error(message), { code }),
    now: () => NOW,
    calendar: (slug) => (slug === fake.cal.app ? fake.cal : null),
    calendars: async () => o.calendars ?? [{ slug: 'googlecalendar', name: 'Google Calendar' }],
    timeZone: () => 'Asia/Riyadh',
  });
}
const get = (id: string): Task => host.list({ dismissed: true }, owner).items.find((t) => t.id === id)!;
const asBot = (): TaskCaller => ({ role: 'agent', agent: { botId, threadId: 'th1' } });
const codeOf = (p: Promise<unknown>) => p.then(() => 'none', (e: { code?: string }) => e.code ?? 'error');

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'labib-tasks-sync-'));
  fake = fakeCalendar();
  emitted = 0;
  botId = 'b_ledger';
  host = start();
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('sync off (the default)', () => {
  it('keeps every task in Labib alone', async () => {
    host.add({ title: 'Meeting with Mohammed', due: TOMORROW, time: '17:00', duration: 60 }, owner);
    await host.synced();
    expect(fake.log).toEqual([]);
    expect(await host.syncGet(owner)).toEqual({ app: null, apps: [{ slug: 'googlecalendar', name: 'Google Calendar' }] });
  });
});

describe('sync on', () => {
  it('copies the timed tasks on, keeps the link, and follows a change of title, time, length and day', async () => {
    const meeting = host.add({ title: 'Meeting with Mohammed', due: TOMORROW, time: '17:00', duration: 60 }, owner);
    host.add({ title: 'All day: pay the bill', due: TOMORROW }, owner);
    host.add({ title: 'Long gone', due: '2026-11-20', time: '10:00' }, owner);
    expect(await host.syncSet({ app: 'googlecalendar' }, owner)).toMatchObject({ app: 'googlecalendar' });
    expect(fake.log).toEqual(['create Meeting with Mohammed 2026-12-03 17:00 60']);
    expect(get(meeting.id).calendar).toMatchObject({ app: 'googlecalendar', eventId: 'ev1', url: 'https://calendar.example/ev1' });
    expect(fake.events.get('ev1')).toMatchObject({ timeZone: 'Asia/Riyadh' });

    host.update({ id: meeting.id, patch: { title: 'Meeting with Mohammed Alshukra', time: '17:30', duration: 45 } }, owner);
    await host.synced();
    expect(fake.log.at(-1)).toBe('update ev1 Meeting with Mohammed Alshukra 2026-12-03 17:30 45');
    host.update({ id: meeting.id, patch: { due: '2026-12-04' } }, owner);
    await host.synced();
    expect(fake.log.at(-1)).toBe('update ev1 Meeting with Mohammed Alshukra 2026-12-04 17:30 45');
    // a change the event doesn't carry (the priority) calls nothing
    const calls = fake.log.length;
    host.update({ id: meeting.id, patch: { priority: 'high' } }, owner);
    await host.synced();
    expect(fake.log).toHaveLength(calls);
  });

  it('a new timed task goes on at once; a time taken away or a delete takes its event away', async () => {
    await host.syncSet({ app: 'googlecalendar' }, owner);
    const a = host.add({ title: 'Call the bank', due: TOMORROW, time: '10:30' }, owner);
    const b = host.add({ title: 'Dentist', due: TOMORROW, time: '16:00', duration: 30 }, owner);
    await host.synced();
    expect(fake.events.size).toBe(2);
    expect(fake.events.get('ev1')).toMatchObject({ duration: 30 }); // no length: half an hour in the calendar
    host.update({ id: a.id, patch: { time: null } }, owner);
    await host.synced();
    expect(fake.log.at(-1)).toBe('remove ev1');
    expect(get(a.id).calendar).toBeUndefined();
    host.remove({ id: b.id }, owner);
    await host.synced();
    expect(fake.log.at(-1)).toBe('remove ev2');
    expect(fake.events.size).toBe(0);
  });

  it('a bot\'s capture reaches the calendar once the person keeps it, and leaves when they dismiss it', async () => {
    await host.syncSet({ app: 'googlecalendar' }, owner);
    const c = host.add({ title: 'Meeting with Noura', due: TOMORROW, time: '11:00', duration: 60 }, asBot());
    await host.synced();
    expect(fake.log).toEqual([]);
    host.update({ id: c.id, patch: { review: 'kept' } }, owner);
    await host.synced();
    expect(fake.log).toEqual(['create Meeting with Noura 2026-12-03 11:00 60']);
    host.update({ id: c.id, patch: { review: 'dismissed' } }, owner);
    await host.synced();
    expect(fake.log.at(-1)).toBe('remove ev1');
  });

  it('leaves out a bot\'s own work and a team member\'s task', async () => {
    await host.syncSet({ app: 'googlecalendar' }, owner);
    host.add({ title: 'Draft the report', due: TOMORROW, time: '14:00', assignee: { kind: 'bot' } }, asBot());
    host.add({ title: 'Sara\'s call', due: TOMORROW, time: '15:00' }, { role: 'full', member: 'm_sara' });
    await host.synced();
    expect(fake.log).toEqual([]);
  });

  it('switched off, the calendar hears nothing more; on again, it catches up without making the event twice', async () => {
    await host.syncSet({ app: 'googlecalendar' }, owner);
    const t = host.add({ title: 'Stand-up', due: TOMORROW, time: '09:00' }, owner);
    await host.synced();
    expect(await host.syncSet({ app: null }, owner)).toMatchObject({ app: null });
    host.update({ id: t.id, patch: { time: '09:15' } }, owner);
    await host.synced();
    expect(fake.log).toEqual(['create Stand-up 2026-12-03 09:00 30']);
    await host.syncSet({ app: 'googlecalendar' }, owner);
    expect(fake.log).toEqual(['create Stand-up 2026-12-03 09:00 30', 'update ev1 Stand-up 2026-12-03 09:15 30']);
  });

  it('keeps the choice in the file, and a computer started again goes on syncing', async () => {
    await host.syncSet({ app: 'googlecalendar' }, owner);
    expect(JSON.parse(readFileSync(join(dir, TASKS_FILE), 'utf8')).sync).toEqual({ app: 'googlecalendar' });
    host = start();
    expect((await host.syncGet(owner)).app).toBe('googlecalendar');
    host.add({ title: 'After the restart', due: TOMORROW, time: '12:00' }, owner);
    await host.synced();
    expect(fake.log).toEqual(['create After the restart 2026-12-03 12:00 30']);
  });

  it('says when the calendar refused, and doesn\'t try the same task again until it changes', async () => {
    await host.syncSet({ app: 'googlecalendar' }, owner);
    fake.setDown(true);
    const t = host.add({ title: 'Offline', due: TOMORROW, time: '12:00' }, owner);
    await host.synced();
    expect((await host.syncGet(owner)).error).toMatch(/unreachable/);
    fake.setDown(false);
    host.add({ title: 'Other', due: '2026-12-05' }, owner);
    await host.synced();
    expect(fake.log).toEqual([]);
    host.update({ id: t.id, patch: { time: '12:30' } }, owner);
    await host.synced();
    expect(fake.log).toEqual(['create Offline 2026-12-03 12:30 30']);
    expect((await host.syncGet(owner)).error).toBeUndefined();
  });
});

describe('who may switch it', () => {
  it('the person alone: not a bot, a team member or a limited device; and only a calendar that is connected', async () => {
    expect(await codeOf(host.syncSet({ app: 'googlecalendar' }, asBot()))).toBe('forbidden');
    expect(await codeOf(host.syncSet({ app: 'googlecalendar' }, { role: 'full', member: 'm_sara' }))).toBe('forbidden');
    expect(await codeOf(host.syncSet({ app: 'googlecalendar' }, { role: 'limited', member: 'm_sara' }))).toBe('forbidden');
    expect(await codeOf(host.syncGet({ role: 'limited' }))).toBe('forbidden');
    expect(await codeOf(host.syncSet({ app: 'outlook' }, owner))).toBe('invalid_params');
    // the owner's own phone (a full device of no member) may
    expect(await host.syncSet({ app: 'googlecalendar' }, { role: 'full' })).toMatchObject({ app: 'googlecalendar' });
  });

  it('with no calendar connected there is nothing to switch on', async () => {
    host = start({ calendars: [] });
    expect(await host.syncGet(owner)).toEqual({ app: null, apps: [] });
    expect(await codeOf(host.syncSet({ app: 'googlecalendar' }, owner))).toBe('invalid_params');
  });
});

describe('Google Calendar through the connected apps', () => {
  function fakeApps(answer: (tool: string, args: Record<string, unknown>) => { text: string; isError: boolean }, connections = [{ slug: 'googlecalendar', status: 'ACTIVE' }]) {
    const calls: [string, Record<string, unknown>][] = [];
    const apps: ConnectedApps = {
      connections: async () => connections,
      runForPerson: async (tool, args) => { calls.push([tool, args]); return answer(tool, args); },
    };
    return { apps, calls };
  }
  const ok = (data: unknown) => ({ text: JSON.stringify({ successful: true, data: { results: [{ response: { successful: true, data } }] } }), isError: false });
  const ev: CalendarEvent = { title: 'Meeting', notes: 'Room 2', day: '2026-12-03', time: '23:30', duration: 60, timeZone: 'Asia/Riyadh' };

  it('makes, changes and deletes an event with the app\'s own tools, in the computer\'s time zone', async () => {
    const { apps, calls } = fakeApps((tool) => (tool.endsWith('DELETE_EVENT') ? ok({}) : ok({ id: 'g123', htmlLink: 'https://www.google.com/calendar/event?eid=g123', kind: 'calendar#event' })));
    const cal = appCalendar(apps, 'googlecalendar')!;
    expect(await cal.create(ev)).toEqual({ eventId: 'g123', url: 'https://www.google.com/calendar/event?eid=g123' });
    expect(calls[0]).toEqual(['GOOGLECALENDAR_CREATE_EVENT', {
      calendar_id: 'primary', summary: 'Meeting', description: 'Room 2', start_datetime: '2026-12-03T23:30:00', end_datetime: '2026-12-04T00:30:00',
      event_duration_hour: 1, event_duration_minutes: 0, timezone: 'Asia/Riyadh',
    }]);
    await cal.update('g123', { ...ev, time: '10:00', duration: 90 });
    expect(calls[1]![0]).toBe('GOOGLECALENDAR_UPDATE_EVENT');
    expect(calls[1]![1]).toMatchObject({ event_id: 'g123', start_datetime: '2026-12-03T10:00:00', end_datetime: '2026-12-03T11:30:00', event_duration_hour: 1, event_duration_minutes: 30 });
    await cal.remove('g123');
    expect(calls[2]).toEqual(['GOOGLECALENDAR_DELETE_EVENT', { calendar_id: 'primary', event_id: 'g123' }]);
  });

  it('turns the app\'s refusal into an error, and an event already deleted there into nothing', async () => {
    const refused = { text: JSON.stringify({ successful: false, error: 'Insufficient permissions' }), isError: true };
    const { apps } = fakeApps((tool) => (tool.endsWith('DELETE_EVENT') ? { text: JSON.stringify({ successful: false, error: 'Not Found' }), isError: true } : refused));
    const cal = appCalendar(apps, 'googlecalendar')!;
    await expect(cal.create(ev)).rejects.toThrow('Google Calendar: Insufficient permissions');
    await expect(cal.remove('gone')).resolves.toBeUndefined();
    expect(answerError(JSON.stringify({ data: { results: [{ successful: false, error: 'quota' }] } }), false)).toBe('quota');
    expect(eventIn('not json')).toEqual({});
  });

  it('lists the calendars connected and working, and none when Apps isn\'t signed in', async () => {
    expect(await connectedCalendars(fakeApps(() => ok({}), [{ slug: 'googlecalendar', status: 'ACTIVE' }, { slug: 'gmail', status: 'ACTIVE' }]).apps)).toEqual([{ slug: 'googlecalendar', name: 'Google Calendar' }]);
    expect(await connectedCalendars(fakeApps(() => ok({}), [{ slug: 'googlecalendar', status: 'EXPIRED' }]).apps)).toEqual([]);
    expect(await connectedCalendars({ connections: async () => { throw new Error('Sign in once in Apps'); }, runForPerson: async () => ok({}) })).toEqual([]);
    expect(await connectedCalendars(undefined)).toEqual([]);
    expect(Object.keys(CALENDAR_APPS)).toEqual(['googlecalendar']);
    expect(eventEnd({ day: '2026-12-31', time: '23:00', duration: 120 })).toEqual({ day: '2027-01-01', time: '01:00' });
  });
});

/**
 * A due day with a time, and a meeting's length (the owner's finding #68): reading the times people and agents write,
 * keeping them on a task, clearing them with the day, the bots' tools filling them in, and a list kept before times
 * (version 1, the day alone) reading on unchanged and written again as version 2.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TaskSchema } from '@appubot/protocol';
import { TaskBook, TaskError, durationWords, lengthBetween, parseTime, timeWords, type TaskViewer } from '../src';
import { registerTaskTools, whenOf } from '../src/bridge';
import { TASKS_FILE, TASKS_FILE_VERSION, createTasksHost, readTaskFile, type TasksCore } from '../src/host';

const owner: TaskViewer = { kind: 'person', admin: true };
const bot: TaskViewer = { kind: 'bot', botId: 'b1', manager: false, askedByPerson: () => true };
let n = 0;
const book = () => new TaskBook([], { now: () => 1_000, newId: () => `t${++n}` });
const code = (fn: () => unknown): string => {
  try { fn(); } catch (e) { return e instanceof TaskError ? e.code : `other: ${String(e)}`; }
  return 'none';
};

describe('reading a time of day', () => {
  it('reads the 24-hour clock, am and pm, and the Arabic times of day, with Arabic digits too', () => {
    const cases: [string, string | null][] = [
      ['17:00', '17:00'], ['9:05', '09:05'], ['5 pm', '17:00'], ['5:30 p.m.', '17:30'], ['12 pm', '12:00'], ['12 am', '00:00'],
      ['noon', '12:00'], ['midnight', '00:00'], ['17h', '17:00'], ['at 3 in the afternoon', '15:00'],
      ['٥ العصر', '17:00'], ['5 العصر', '17:00'], ['٥:٣٠ م', '17:30'], ['5:00 م', '17:00'], ['الساعة 9 صباحًا', '09:00'], ['8 ص', '08:00'],
      ['12 الظهر', '12:00'], ['1 الظهر', '13:00'], ['4 بعد الظهر', '16:00'], ['7 المساء', '19:00'], ['10 الليل', '22:00'], ['12 الليل', '00:00'],
      // no morning or evening word: the 24-hour clock
      ['5', '05:00'],
      ['soon', null], ['25:00', null], ['9:75', null], ['13 pm', null], ['', null],
    ];
    for (const [said, kept] of cases) expect([said, parseTime(said)]).toEqual([said, kept]);
  });

  it('writes a time for a person in English and Arabic, with Latin digits, on the clock they chose', () => {
    expect(timeWords('17:00', 'en')).toBe('5:00 PM');
    expect(timeWords('17:00', 'ar')).toBe('5:00 م');
    expect(timeWords('00:30', 'en')).toBe('12:30 AM');
    expect(timeWords('09:05', 'ar')).toBe('9:05 ص');
    expect(timeWords('17:00', 'en', '24h')).toBe('17:00');
    expect(durationWords(90, 'en')).toBe('1 h 30 min');
    expect(durationWords(30, 'ar')).toBe('30 د');
    expect(lengthBetween('17:00', '18:30')).toBe(90);
    expect(lengthBetween('23:30', '00:15')).toBe(45);
    expect(lengthBetween('10:00', '10:00')).toBeNull();
  });
});

describe('a task with a time and a length', () => {
  it('keeps the time and length with the day, and the protocol reads them', () => {
    const b = book();
    const t = b.add({ title: 'Meeting with Mohammed', due: '2026-12-03', time: '17:00', duration: 60 }, owner);
    expect(t).toMatchObject({ due: '2026-12-03', time: '17:00', duration: 60 });
    expect(TaskSchema.parse(t)).toMatchObject({ time: '17:00', duration: 60 });
    expect(() => TaskSchema.parse({ ...t, time: '5 pm' })).toThrow();
  });

  it('refuses a time without a day and a length without a time', () => {
    const b = book();
    expect(code(() => b.add({ title: 'x', time: '17:00' }, owner))).toBe('invalid_params');
    expect(code(() => b.add({ title: 'x', due: '2026-12-03', duration: 30 }, owner))).toBe('invalid_params');
    const t = b.add({ title: 'x' }, owner);
    expect(code(() => b.update(t.id, { time: '09:00' }, owner))).toBe('invalid_params');
  });

  it('takes the time and length away with the day, and the length with the time', () => {
    const b = book();
    const t = b.add({ title: 'x', due: '2026-12-03', time: '17:00', duration: 45 }, owner);
    expect(b.update(t.id, { time: null }, owner)).not.toHaveProperty('duration');
    b.update(t.id, { time: '10:00', duration: 30 }, owner);
    const cleared = b.update(t.id, { due: null }, owner);
    expect(cleared).not.toHaveProperty('due');
    expect(cleared).not.toHaveProperty('time');
    expect(cleared).not.toHaveProperty('duration');
    // moving the day keeps the time
    b.update(t.id, { due: '2026-12-04', time: '08:00' }, owner);
    expect(b.update(t.id, { due: '2026-12-05' }, owner)).toMatchObject({ due: '2026-12-05', time: '08:00' });
  });

  it('lets a bot capture with a time, and change the time of its own task', () => {
    const b = book();
    const c = b.add({ title: 'Call Noura', due: '2026-12-03', time: '17:00', duration: 30 }, bot);
    expect(c).toMatchObject({ time: '17:00', duration: 30, review: 'pending' });
    const mine = b.add({ title: 'Draft the report', assignee: { kind: 'bot' }, due: '2026-12-03' }, bot);
    expect(b.update(mine.id, { time: '14:00', duration: 90 }, bot)).toMatchObject({ time: '14:00', duration: 90 });
  });
});

describe('the bots fill in the time', () => {
  it('turns what the agent wrote into a time and a length; an end time becomes the length', () => {
    expect(whenOf({ time: '5 pm', minutes: 60 })).toEqual({ time: '17:00', duration: 60 });
    expect(whenOf({ time: '٥ العصر', end: '6:30 pm' })).toEqual({ time: '17:00', duration: 90 });
    expect(whenOf({ time: null })).toEqual({ time: null });
    expect(whenOf({})).toEqual({});
    expect(() => whenOf({ time: 'later' })).toThrow(/isn't a time/);
    expect(() => whenOf({ end: '18:00' })).toThrow(/needs the start/);
  });

  it('task_capture sends the day, the time and the length, and the title stays free of the time', async () => {
    const tools = new Map<string, (a: Record<string, unknown>) => Promise<{ content: { text: string }[]; isError?: boolean }>>();
    const calls: [string, Record<string, unknown>][] = [];
    registerTaskTools((name, _def, run) => { tools.set(name, run); }, async (m, p) => {
      calls.push([m, p]);
      return { id: 'task_1', title: String(p.title), status: 'todo', assignee: { kind: 'person' }, review: 'pending', blockedBy: [], suggested: [], due: p.due, time: p.time, duration: p.duration };
    });
    const r = await tools.get('task_capture')!({ title: 'اجتماع مع محمد الشكرة', due: '2026-12-03', time: '5 pm', minutes: 60 });
    expect(r.isError).toBeUndefined();
    expect(calls[0]).toEqual(['tasks.add', { title: 'اجتماع مع محمد الشكرة', due: '2026-12-03', time: '17:00', duration: 60 }]);
    expect(r.content[0]!.text).toContain('2026-12-03 at 17:00 for 60 min');
    // a time the tool can't read never reaches the computer
    expect((await tools.get('task_capture')!({ title: 'x', due: '2026-12-03', time: 'after lunch' })).isError).toBe(true);
    expect(calls).toHaveLength(1);
    await tools.get('task_update')!({ id: 'task_1', time: '18:00', end: '19:00' });
    expect(calls[1]).toEqual(['tasks.update', { id: 'task_1', patch: { time: '18:00', duration: 60 } }]);
  });
});

describe('a list kept before times (version 1)', () => {
  const fakeCore = (dataDir: string): TasksCore => ({
    paths: { dataDir },
    bus: { emit: () => undefined },
    log: { warn: () => undefined },
    s: { bots: { get: () => undefined }, threads: { messages: () => [] } },
  });

  it('reads its day-only tasks as they were, all day, and writes the file again as version 2', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'labib-tasks-v1-'));
    const file = join(dir, TASKS_FILE);
    const old = { id: 't1', title: 'Meeting with Mohammed — 5 in the afternoon', notes: '', status: 'todo', priority: 'normal', due: '2026-12-03', assignee: { kind: 'person' }, shared: false, blockedBy: [], source: { kind: 'person' }, suggested: [], createdAt: 1, updatedAt: 1 };
    writeFileSync(file, JSON.stringify({ version: 1, items: [old] }));
    expect(readTaskFile(file)).toMatchObject({ version: 1, sync: { app: null } });

    const host = createTasksHost(fakeCore(dir), { fail: (c, m) => Object.assign(new Error(m), { code: c }) });
    const [t] = host.list({ dismissed: false }, { role: 'owner' }).items;
    expect(t).toMatchObject({ id: 't1', due: '2026-12-03' });
    expect(t).not.toHaveProperty('time');
    const kept = JSON.parse(readFileSync(file, 'utf8')) as { version: number; items: unknown[]; sync: unknown };
    expect(kept.version).toBe(TASKS_FILE_VERSION);
    expect(kept.sync).toEqual({ app: null });
    expect(kept.items).toHaveLength(1);
    // and it takes a time like any other task
    expect(host.update({ id: 't1', patch: { title: 'Meeting with Mohammed', time: '17:00', duration: 60 } }, { role: 'owner' })).toMatchObject({ time: '17:00', duration: 60 });
    rmSync(dir, { recursive: true, force: true });
  });
});

import { describe, expect, test } from 'vitest';
import type { Task } from '@appubot/protocol';
import { dueLabel, dueNowCount, emptyTasks, statusChange, statusChoices, taskSections, tasksAnswered, tasksNotRead, tasksOnArrival, tasksWaiting, withTask } from './tasks';
import { translate, translatePlural } from './i18n';

let n = 0;
const task = (o: Partial<Task> & Pick<Task, 'title'>): Task => ({
  id: `t${++n}`, notes: '', status: 'todo', priority: 'normal', assignee: { kind: 'person' }, shared: false, blockedBy: [],
  source: { kind: 'person' }, suggested: [], createdAt: n, updatedAt: n, ...o,
});
const TODAY = '2026-12-01';
const words = { today: 'Today', tomorrow: 'Tomorrow', yesterday: 'Yesterday' };

describe('My tasks on the phone', () => {
  test('three groups, each task followed by its subtasks, with their count and what it waits on', () => {
    const site = task({ title: 'Website', status: 'done' });
    const landing = task({ title: 'Landing', parentId: site.id });
    const bench = task({ title: 'Benchmark', status: 'in_progress' });
    const brand = task({ title: 'Brand', status: 'in_progress', blockedBy: [bench.id] });
    const bill = task({ title: 'Bill', due: TODAY, source: { kind: 'bot', id: 'b_ledger' }, review: 'pending' });
    const s = taskSections([site, landing, bench, brand, bill]);
    expect(s.map((x) => x.status)).toEqual(['todo', 'in_progress', 'done']);
    expect(s[0]!.lines.map((l) => l.task.title)).toEqual(['Bill']);
    expect(s[2]!.lines.map((l) => [l.task.title, l.depth, l.subtasks])).toEqual([['Website', 0, 1], ['Landing', 1, 0]]);
    expect(s[1]!.lines.find((l) => l.task.title === 'Brand')!.blocked).toBe(1);
  });

  test('the badge counts the person\'s open tasks due today or overdue', () => {
    expect(dueNowCount([
      task({ title: 'late', due: '2026-11-29' }), task({ title: 'today', due: TODAY }), task({ title: 'later', due: '2026-12-05' }),
      task({ title: 'done', due: TODAY, status: 'done' }), task({ title: 'bot', due: TODAY, assignee: { kind: 'bot', id: 'b' } }),
    ], TODAY)).toBe(2);
  });

  test('the status action offers To do, In progress and Done with the task\'s own marked, and sends only a change', () => {
    const a = task({ title: 'a' });
    expect(statusChoices(a)).toEqual([{ status: 'todo', current: true }, { status: 'in_progress', current: false }, { status: 'done', current: false }]);
    expect(statusChange(a, 'in_progress')).toEqual({ status: 'in_progress' });
    expect(statusChange(a, 'todo')).toBeNull();
    const started = withTask([a], { ...a, status: 'in_progress' });
    expect(taskSections(started).find((x) => x.status === 'in_progress')!.lines.map((l) => l.task.title)).toEqual(['a']);
    expect(translate('ar', 'tasks.status.in_progress')).toBe('قيد التنفيذ');
    expect(translate('en', 'tasks.setStatus', { title: 'a', status: 'To do' })).toBe('Status of “a”: To do. Change it');
  });

  test('a dismissed capture leaves the list; a changed one takes its place', () => {
    const a = task({ title: 'a', review: 'pending', source: { kind: 'bot', id: 'b' } });
    expect(withTask([a], { ...a, review: 'kept' })[0]!.review).toBe('kept');
    expect(withTask([a], { ...a, review: 'dismissed' })).toEqual([]);
    expect(withTask([], a)).toEqual([a]);
  });

  test('dates read in words, with Latin digits and the Gregorian calendar in Arabic', () => {
    expect(dueLabel(task({ title: 'x', due: TODAY }), TODAY, 'en', words)).toEqual({ text: 'Today', overdue: false });
    expect(dueLabel(task({ title: 'x', due: '2026-11-29' }), TODAY, 'en', words)).toEqual({ text: '29 Nov', overdue: true });
    expect(dueLabel(task({ title: 'x', due: '2026-11-29', status: 'done' }), TODAY, 'en', words)!.overdue).toBe(false);
    const ar = dueLabel(task({ title: 'x', due: '2026-12-03' }), TODAY, 'ar', words)!.text;
    expect(ar).toContain('ديسمبر');
    expect(ar).toContain('3');
    expect(ar).not.toMatch(/[٠-٩]/);
    expect(dueLabel(task({ title: 'x' }), TODAY, 'en', words)).toBeNull();
  });

  test('a task with a time reads its day and time, in Latin digits in Arabic too', () => {
    const tomorrow = '2026-12-02';
    expect(dueLabel(task({ title: 'x', due: tomorrow, time: '17:00' }), TODAY, 'en', words)!.text).toBe('Tomorrow 5:00 PM');
    expect(dueLabel(task({ title: 'x', due: tomorrow, time: '17:00' }), TODAY, 'ar', { today: 'اليوم', tomorrow: 'غدًا', yesterday: 'أمس' })!.text).toBe('غدًا 5:00 م');
    expect(dueLabel(task({ title: 'x', due: TODAY, time: '09:30' }), TODAY, 'en', words)!.text).toBe('Today 9:30 AM');
  });

  test('its words in both languages', () => {
    expect(translate('en', 'tasks.title')).toBe('My tasks');
    expect(translate('ar', 'tasks.title')).toBe('مهامي');
    expect(translatePlural('ar', 'tasks.due', 2)).toBe('مهمتان مستحقتان اليوم أو متأخرتان');
    expect(translatePlural('en', 'tasks.due', 3)).toBe('3 due today or overdue');
    expect(translate('ar', 'tasks.capturedBy', { bot: 'Ledger' })).toBe('التقطها Ledger');
  });
});

describe('My tasks on the phone while the computer answers (item 49, comment 5)', () => {
  test('a computer seen before this run: its last list at once, "Updating" until it answers', () => {
    const kept = [task({ title: 'Renew the Istimara' })];
    const shown = tasksOnArrival(kept);
    expect(shown).toMatchObject({ items: kept, loaded: true, stale: true });
    expect(tasksWaiting(shown)).toBe('updating');
    const now = tasksAnswered([task({ title: 'Book flights' })]);
    expect(tasksWaiting(now)).toBeNull();
  });

  test('a computer not seen yet: "Loading", never a blank list or "No tasks yet"', () => {
    const shown = tasksOnArrival(undefined);
    expect(shown).toMatchObject({ items: [], loaded: false });
    expect(tasksWaiting(shown)).toBe('loading');
    expect(tasksWaiting(emptyTasks())).toBe('loading');
  });

  test('a read that fails keeps what is shown; an older computer says it has no My tasks', () => {
    const kept = tasksOnArrival([task({ title: 'Kept' })]);
    expect(tasksNotRead(kept, 'not_connected')).toMatchObject({ items: kept.items, stale: true });
    // nothing seen yet: still "Loading", never "No tasks yet"
    expect(tasksWaiting(tasksNotRead(tasksOnArrival(undefined), 'not_connected'))).toBe('loading');
    const old = tasksNotRead(kept, 'method_not_found');
    expect(old).toMatchObject({ items: [], unavailable: true });
    expect(tasksWaiting(old)).toBeNull();
  });

  test('the words in both languages', () => {
    expect(translate('en', 'tasks.loading')).toBe('Loading your tasks…');
    expect(translate('ar', 'tasks.loading')).toBe('يجري تحميل مهامك…');
    expect(translate('en', 'tasks.updating')).toBe('Updating…');
    expect(translate('ar', 'tasks.updating')).toBe('يجري التحديث…');
  });
});

/**
 * My tasks in the window: the groups and subtasks, the blocked mark, the Schedule's month and week, dates in Arabic with
 * Latin digits and the Gregorian calendar, the rail's badge (open tasks of the person due today or overdue), changes
 * shown at once and put back when the computer refuses, and the page drawn in English and in Arabic with a stand-in kit.
 */
import { createElement as h, type ReactNode } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import type { Bot, MethodName, Task } from '@appubot/protocol';
import { installTranslations } from '../src/i18n';
import {
  TasksPage, TasksRailButton, badgeText, changeTask, dueWords, groupTasks, monthGrid, openBlockers, previewTaskHandlers, resetTasksUi,
  shiftAnchor, tasksUi, weekDays, weekdayNames, type TasksBridge, type TasksKit,
} from '../src/tasks';
import { TASKS_AR, TASKS_EN } from '../src/tasks/strings';

beforeAll(async () => {
  installTranslations();
  addTranslations(TRANSLATIONS);
  // Labib's Arabic joins the table once Arabic is picked (i18n.ts)
  setLocale('ar');
  await vi.waitFor(() => expect(t('labib.tasks.title')).toBe('مهامي'));
  setLocale('en');
});
afterEach(() => { resetTasksUi(); setLocale('en'); });

const TODAY = '2026-12-01';
let n = 0;
const task = (o: Partial<Task> & Pick<Task, 'title'>): Task => ({
  id: `t${++n}`, notes: '', status: 'todo', priority: 'normal', assignee: { kind: 'person' }, shared: false, blockedBy: [],
  source: { kind: 'person' }, suggested: [], createdAt: n, updatedAt: n, ...o,
});
const bot = (id: string, name: string): Bot => ({ id, name, slug: id, emoji: '🤖', color: '#2E8EFF', shape: 'circle' } as unknown as Bot);
const BOTS = [bot('b_ledger', 'Ledger'), bot('b_appu', 'Appu')];

const KIT: TasksKit = { Tooltip: ({ children }: { children: ReactNode }) => h('span', { className: 'tip' }, children) };
function fakeBridge(answers: Partial<Record<MethodName, (p: unknown) => unknown>> = {}) {
  const calls: [string, unknown][] = [];
  const toasts: string[] = [];
  const bridge: TasksBridge = {
    call: (async (method: MethodName, params: unknown) => {
      calls.push([method, params]);
      const a = answers[method];
      if (!a) throw Object.assign(new Error('no'), { code: 'forbidden' });
      return a(params);
    }) as TasksBridge['call'],
    useBots: () => BOTS,
    useTeamName: () => 'Personal',
    openChat: () => {},
    toast: (t) => { toasts.push(t); },
    confirm: () => {},
  };
  return { bridge, calls, toasts };
}

/** the reference's kinds of task: a parent with subtasks, a task waiting on another, a capture waiting for the person */
function sample(): Task[] {
  const site = task({ title: 'Website assets', status: 'done', priority: 'urgent', team: 'PMM' });
  const landing = task({ title: 'Landing page', parentId: site.id });
  const bench = task({ title: 'Competitor benchmarking', status: 'in_progress', due: '2026-12-05' });
  const brand = task({ title: 'Brand positioning', status: 'in_progress', blockedBy: [bench.id], due: '2026-12-10' });
  const research = task({ title: 'Market research', status: 'in_progress', assignee: { kind: 'bot', id: 'b_appu' }, due: TODAY });
  const bill = task({ title: 'Pay the electricity bill', due: TODAY, source: { kind: 'bot', id: 'b_ledger', threadId: 'th_ledger' }, review: 'pending', suggested: ['due'] });
  const late = task({ title: 'Renew the Istimara', due: '2026-11-29', priority: 'high' });
  const later = task({ title: 'Book flights', due: '2026-12-06' });
  return [site, landing, bench, brand, research, bill, late, later];
}

describe('the model', () => {
  it('groups by state, with subtasks under their task whatever their own state', () => {
    const items = sample();
    const g = groupTasks(items);
    expect(g.done.map((x) => x.task.title)).toEqual(['Website assets']);
    expect(g.done[0]!.children.map((x) => x.task.title)).toEqual(['Landing page']);
    expect(g.todo.map((x) => x.task.title)).toEqual(['Pay the electricity bill', 'Renew the Istimara', 'Book flights']);
    expect(g.in_progress).toHaveLength(3);
    const brand = items.find((x) => x.title === 'Brand positioning')!;
    expect(openBlockers(brand, items).map((x) => x.title)).toEqual(['Competitor benchmarking']);
    // once what it waits on is done, the mark goes
    expect(openBlockers(brand, items.map((x) => (x.title === 'Competitor benchmarking' ? { ...x, status: 'done' as const } : x)))).toEqual([]);
  });

  it('lays out the month in whole weeks from Sunday, and the week around a day', () => {
    const weeks = monthGrid('2026-12-15');
    expect(weeks[0]![0]).toBe('2026-11-29');
    expect(weeks.at(-1)!.at(-1)).toBe('2027-01-02');
    expect(weeks.flat()).toContain('2026-12-31');
    expect(weekDays('2026-12-03')).toEqual(['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
    expect(shiftAnchor('2026-12-15', 'month', 1)).toBe('2027-01-01');
    expect(shiftAnchor('2026-12-15', 'week', -1)).toBe('2026-12-08');
  });

  it('writes dates in words, Latin digits and the Gregorian calendar in Arabic too', () => {
    const words = { today: 'Today', tomorrow: 'Tomorrow', yesterday: 'Yesterday' };
    expect(dueWords(TODAY, TODAY, 'en', words)).toBe('Today');
    expect(dueWords('2026-12-02', TODAY, 'en', words)).toBe('Tomorrow');
    expect(dueWords('2026-12-03', TODAY, 'en', words)).toBe('3 Dec');
    expect(dueWords('2027-01-03', TODAY, 'en', words)).toBe('3 Jan 2027');
    const ar = dueWords('2026-12-03', TODAY, 'ar', words);
    expect(ar).toContain('3');
    expect(ar).toContain('ديسمبر');
    expect(ar).not.toMatch(/[٠-٩]/);
    expect(weekdayNames('ar')[0]).toContain('الأحد');
    expect(weekdayNames('en')[0]).toBe('Sun');
  });
});

describe('the rail\'s badge', () => {
  it('counts the person\'s open tasks due today or overdue: not done, not dismissed, not a bot\'s own', () => {
    resetTasksUi({ items: sample(), loaded: true, today: TODAY });
    const out = renderToStaticMarkup(h(TasksRailButton, { kit: KIT }));
    // the bill (today) and the Istimara (overdue); the bot's research due today is the bot's
    expect(out).toContain('<span class="lb-tasks-badge" aria-hidden="true">2</span>');
    expect(out).toContain('aria-label="My tasks: 2 due today or overdue"');
    setLocale('ar');
    expect(renderToStaticMarkup(h(TasksRailButton, { kit: KIT }))).toContain('aria-label="مهامي: مهمتان مستحقتان اليوم أو متأخرتان"');
  });

  it('shows no badge with nothing due, and 99+ beyond', () => {
    resetTasksUi({ items: [task({ title: 'later', due: '2026-12-09' }), task({ title: 'done', due: TODAY, status: 'done' })], loaded: true, today: TODAY });
    const out = renderToStaticMarkup(h(TasksRailButton, { kit: KIT }));
    expect(out).not.toContain('lb-tasks-badge');
    expect(out).toContain('aria-label="My tasks"');
    expect(badgeText(7)).toBe('7');
    expect(badgeText(150)).toBe('99+');
  });

  it('follows midnight', () => {
    resetTasksUi({ items: [task({ title: 'tomorrow', due: '2026-12-02' })], loaded: true, today: TODAY });
    expect(renderToStaticMarkup(h(TasksRailButton, { kit: KIT }))).not.toContain('lb-tasks-badge');
    resetTasksUi({ items: tasksUi().items, loaded: true, today: '2026-12-02' });
    expect(renderToStaticMarkup(h(TasksRailButton, { kit: KIT }))).toContain('>1</span>');
  });
});

describe('changes', () => {
  it('show at once, and come back with a word when the computer refuses', async () => {
    const items = sample();
    resetTasksUi({ items, loaded: true, today: TODAY });
    const bill = items.find((x) => x.review === 'pending')!;
    const { bridge, toasts } = fakeBridge();
    const p = changeTask(bridge, bill.id, { status: 'done' }, 'That didn’t save');
    expect(tasksUi().items.find((x) => x.id === bill.id)!.status).toBe('done');
    await expect(p).rejects.toThrow();
    expect(tasksUi().items.find((x) => x.id === bill.id)!.status).toBe('todo');
    expect(toasts).toEqual(['That didn’t save']);
  });

  it('a dismissed capture leaves the list', async () => {
    const items = sample();
    resetTasksUi({ items, loaded: true, today: TODAY });
    const bill = items.find((x) => x.review === 'pending')!;
    const { bridge, calls } = fakeBridge({ 'tasks.update': () => ({ ...bill, review: 'dismissed' }) });
    await changeTask(bridge, bill.id, { review: 'dismissed' }, 'x');
    expect(calls).toEqual([['tasks.update', { id: bill.id, patch: { review: 'dismissed' } }]]);
    expect(tasksUi().items.some((x) => x.id === bill.id)).toBe(false);
  });
});

describe('the page', () => {
  const page = () => renderToStaticMarkup(h(TasksPage, { bridge: fakeBridge().bridge, kit: KIT }));

  it('has the Tasks and Schedule views and no Gantt (the next round), and the reference\'s columns', () => {
    resetTasksUi({ items: sample(), loaded: true, today: TODAY, open: true });
    const out = page();
    expect(out).toContain('My tasks');
    expect(out.match(/role="tab"/g)).toHaveLength(2);
    expect(out).toContain('>Tasks</button>');
    expect(out).toContain('>Schedule</button>');
    expect(out).not.toMatch(/gantt/i);
    for (const c of ['Name', 'Assignee', 'Priority', 'Due', 'Team']) expect(out).toContain(`role="columnheader" class="lb-tasks-cell">${c}<`);
    for (const g of ['To do', 'In progress', 'Done']) expect(out).toContain(g);
    expect(out.match(/Add task/g)?.length).toBeGreaterThanOrEqual(3);
  });

  it('shows subtasks with their count, the blocked mark, a bot\'s face, and a capture with its link and Keep or Dismiss', () => {
    resetTasksUi({ items: sample(), loaded: true, today: TODAY, open: true });
    const out = page();
    expect(out).toContain('aria-label="1 subtask"');
    expect(out).toContain('Waiting on 1 task: Competitor benchmarking');
    expect(out).toContain('title="Appu"');
    expect(out).toContain('Captured by Ledger');
    expect(out).toContain('Open the conversation');
    expect(out).toContain('>Keep</button>');
    expect(out).toContain('>Dismiss</button>');
    expect(out).toContain('title="Suggested by Ledger"');
    expect(out).toContain('data-overdue=""');
  });

  it('reads in Arabic', () => {
    setLocale('ar');
    resetTasksUi({ items: sample(), loaded: true, today: TODAY, open: true });
    const out = page();
    for (const s of ['مهامي', 'المهام', 'الجدول', 'الاسم', 'المسؤول', 'الأولوية', 'الاستحقاق', 'الفريق', 'للتنفيذ', 'قيد التنفيذ', 'منجزة', 'التقطها Ledger', 'افتح المحادثة', 'أبقِها', 'تجاهلها', 'أضف مهمة', 'اليوم', 'عاجلة']) expect(out, s).toContain(s);
    expect(out).not.toMatch(/[٠-٩]/);
    expect(out).not.toContain('Captured by');
  });

  it('draws the Schedule\'s month in both languages, with each task on its day and the undated ones apart', () => {
    for (const lang of ['en', 'ar'] as const) {
      setLocale(lang);
      resetTasksUi({ items: sample(), loaded: true, today: TODAY, open: true, view: 'schedule', schedule: { mode: 'month', anchor: TODAY } });
      const out = page();
      expect(out).toContain(lang === 'ar' ? 'ديسمبر 2026' : 'December 2026');
      expect(out).toContain(lang === 'ar' ? 'بلا تاريخ' : 'No date');
      expect(out).toContain('draggable="true"');
      expect(out).toContain('data-today=""');
      expect(out).toContain('title="Renew the Istimara"');
      expect(out).not.toMatch(/[٠-٩]/);
    }
  });

  it('says so on a computer without My tasks', () => {
    resetTasksUi({ loaded: true, unavailable: true, open: true });
    expect(page()).toContain('can’t keep tasks yet');
  });
});

describe('the preview', () => {
  it('seeds the reference\'s list in the window\'s language, with two captures waiting', () => {
    const fail = (code: string, message: string) => Object.assign(new Error(message), { code });
    const ids = { appu: 'b_appu', ledger: 'b_ledger', office: 'b_office', officeChat: 'th_o', ledgerChat: 'th_l' };
    const en = previewTaskHandlers({ ids, lang: () => 'en', changed: () => {}, fail })['tasks.list']({ dismissed: false }).items;
    expect(en.filter((x) => x.review === 'pending').map((x) => x.source.id)).toEqual(['b_office', 'b_ledger']);
    expect(en.find((x) => x.source.id === 'b_office')!.suggested).toEqual(['priority', 'due']);
    const ar = previewTaskHandlers({ ids, lang: () => 'ar', changed: () => {}, fail })['tasks.list']({ dismissed: false }).items;
    expect(ar[0]!.title).toBe('حملة التواصل الاجتماعي');
    const empty = previewTaskHandlers({ ids, lang: () => 'en', changed: () => {}, fail, empty: true });
    expect(empty['tasks.list']({ dismissed: false }).items).toEqual([]);
  });
});

describe('strings and direction', () => {
  it('has every English string in Arabic, and logical CSS only', () => {
    for (const k of Object.keys(TASKS_EN)) expect(TASKS_AR[k], k).toBeTruthy();
    const css = readFileSync(join(__dirname, '../src/tasks/tasks.css'), 'utf8');
    expect(css).not.toMatch(/(?:margin|padding|border)-(?:left|right)\b|\b(?:left|right):|text-align: (?:left|right)/);
  });
});

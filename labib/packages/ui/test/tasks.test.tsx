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
  DateTimePanel, DueField, PriorityMenu, StatusMenu, SyncButton, TaskBoard, TaskList, TasksPage, LAYOUT_KEY, TASK_DRAG_TYPE, boardColumns, dropTask, moveTask,
  setTasksLayout, statusByKey, type TasksMenuItem, TasksRailButton, badgeText, changeTask, dueLabel, dueWords, groupTasks, layoutDay,
  monthGrid, moveDay, openBlockers, previewTaskHandlers, resetTasksUi, setTaskSync, shiftAnchor, tasksByDay, tasksUi, timeAt, timeChoices, weekDays,
  weekdayNames, HOUR_PX, type TasksBridge, type TasksKit,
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

/** a stand-in for the app's pieces: the popover drawn open in place (saying where it opens), the menu with its items listed */
const popovers: { align?: string | undefined; label?: string | undefined }[] = [];
const KIT: TasksKit = {
  Tooltip: ({ children }: { children: ReactNode }) => h('span', { className: 'tip' }, children),
  Popover: ({ open, align, label, children }) => { popovers.push({ align, label }); return open ? h('div', { role: 'dialog', 'data-align': align, 'aria-label': label }, children) : null; },
  Menu: ({ trigger, items, align }) => h('span', { 'data-menu-align': align },
    trigger({ onClick: () => {}, 'aria-expanded': false, 'aria-haspopup': 'menu' }),
    h('span', { role: 'menu' }, items.map((it) => h('span', { key: it.label, role: 'menuitem', 'data-current': it.current ? '' : undefined }, it.leading, it.label)))),
};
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
    // a clipboard with a check (the owner's mock, 2026-12-04), the rail's 17px line icon, not the page's list with checks
    expect(out).toContain('<rect width="8" height="4" x="8" y="2" rx="1" ry="1"></rect>');
    expect(out).toContain('<path d="m9 14 2 2 4-4"></path>');
    expect(out).toContain('width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"');
    expect(out).not.toContain('m3 17 2 2 4-4');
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

  it('has the Tasks and Calendar views (once Schedule) and no Gantt (the next round), and the reference\'s columns', () => {
    resetTasksUi({ items: sample(), loaded: true, today: TODAY, open: true, layout: 'list' });
    const out = page();
    expect(out).toContain('My tasks');
    expect(out.match(/role="tab"/g)).toHaveLength(2);
    expect(out).toContain('>Tasks</span></button>');
    expect(out).toContain('>Calendar</span></button>');
    expect(out).not.toContain('>Schedule</span></button>');
    expect(out).not.toMatch(/gantt/i);
    for (const c of ['Name', 'Assignee', 'Priority', 'Due', 'Team']) expect(out).toContain(`role="columnheader" class="lb-tasks-cell">${c}<`);
    for (const g of ['To do', 'In progress', 'Done']) expect(out).toContain(g);
    expect(out.match(/Add task/g)?.length).toBeGreaterThanOrEqual(3);
  });

  it('shows subtasks with their count, the blocked mark, a bot\'s face, and a capture with its link and Keep or Dismiss', () => {
    resetTasksUi({ items: sample(), loaded: true, today: TODAY, open: true, layout: 'list' });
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
    resetTasksUi({ items: sample(), loaded: true, today: TODAY, open: true, layout: 'list' });
    const out = page();
    for (const s of ['مهامي', 'المهام', 'التقويم', 'الاسم', 'المسؤول', 'الأولوية', 'الاستحقاق', 'الفريق', 'للتنفيذ', 'قيد التنفيذ', 'منجزة', 'التقطها Ledger', 'افتح المحادثة', 'أبقِها', 'تجاهلها', 'أضف مهمة', 'اليوم', 'عاجلة']) expect(out, s).toContain(s);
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

  it('keeps its ✕ away from the window\'s own buttons, so one set of buttons shows in either language (wave 2, #4)', () => {
    for (const lang of ['en', 'ar'] as const) {
      setLocale(lang);
      resetTasksUi({ items: sample(), loaded: true, today: TODAY, open: true, layout: 'list' });
      const out = page();
      // the ✕ leads the title row, placed away from the window's buttons (the inline start on Windows and Linux)
      expect(out).toMatch(/class="lb-tasks-headrow2"><button[^>]*class="lb-close" data-place="away"/);
      expect(out.indexOf('data-place="away"')).toBeLessThan(out.indexOf('lb-tasks-h1'));
    }
    setLocale('en');
    const css = readFileSync(join(__dirname, '../src/tasks/tasks.css'), 'utf8');
    // the title row keeps the window buttons' corner clear, and the ✕ stays beside the title rather than pushing it there
    expect(css).toMatch(/\.lb-tasks-headrow2 \{[^}]*padding-inline-end: var\(--wco-end/);
    expect(css).toMatch(/html:not\(\[data-platform='darwin'\]\) \.lb-tasks-headrow2 > \.lb-close \{ margin-inline-end: 0; \}/);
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
    expect(en.filter((x) => x.review === 'pending').map((x) => x.source.id)).toEqual(['b_office', 'b_ledger', 'b_ledger']);
    // tasks with a time, and meetings with a length
    expect(en.filter((x) => x.time).map((x) => [x.time, x.duration ?? null])).toEqual([['17:00', 60], ['10:30', null], ['09:00', 30], ['13:00', 90]]);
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

  it('keeps the window\'s notices off the tab row and the rail: under the head, on the end side (left in Arabic)', () => {
    const css = readFileSync(join(__dirname, '../src/tasks/tasks.css'), 'utf8');
    // the head is 103px tall (title, then the tabs); the app's Toaster reads this, 4rem elsewhere
    expect(css).toContain('html:has(.lb-tasks-head) { --lb-toast-top: 112px; }');
    const toaster = readFileSync(join(__dirname, '../../../../apps/desktop/src/renderer/src/features/notifications/Toaster.tsx'), 'utf8');
    expect(toaster).toContain("top: 'var(--lb-toast-top, 4rem)'");
    expect(toaster).toMatch(/className="fixed end-4 /);
    expect(toaster).not.toMatch(/\bright-4\b/);
    // it comes in from, and is swiped out to, the side it sits on
    expect(toaster).toContain("document.documentElement.dir === 'rtl' ? -1 : 1");
  });
});

describe('a day and a time (finding #68)', () => {
  const words = { today: 'Today', tomorrow: 'Tomorrow', yesterday: 'Yesterday' };
  const ar = { today: 'اليوم', tomorrow: 'غدًا', yesterday: 'أمس' };

  it('reads "Tomorrow 5:00 PM", and «غدًا 5:00 م» with Latin digits; a day alone stays the day', () => {
    expect(dueLabel({ due: '2026-12-02', time: '17:00' }, TODAY, 'en', words)).toBe('Tomorrow 5:00 PM');
    expect(dueLabel({ due: '2026-12-02', time: '17:00' }, TODAY, 'ar', ar)).toBe('غدًا 5:00 م');
    expect(dueLabel({ due: '2026-12-02', time: '17:00' }, TODAY, 'en', words, '24h')).toBe('Tomorrow 17:00');
    expect(dueLabel({ due: '2026-12-02' }, TODAY, 'en', words)).toBe('Tomorrow');
    expect(dueLabel({ due: '2026-12-03', time: '09:30' }, TODAY, 'en', words)).toBe('3 Dec 9:30 AM');
    expect(dueLabel({}, TODAY, 'en', words)).toBe('');
  });

  it('shows it in the list\'s Due column, in both languages', () => {
    const meeting = task({ title: 'Meeting with Mohammed', due: '2026-12-02', time: '17:00', duration: 60 });
    resetTasksUi({ items: [meeting], loaded: true, today: TODAY, open: true, layout: 'list' });
    expect(renderToStaticMarkup(h(TasksPage, { bridge: fakeBridge().bridge, kit: KIT }))).toContain('<bdi>Tomorrow 5:00 PM</bdi>');
    setLocale('ar');
    expect(renderToStaticMarkup(h(TasksPage, { bridge: fakeBridge().bridge, kit: KIT }))).toContain('<bdi>غدًا 5:00 م</bdi>');
  });

  it('orders a day\'s tasks: the all-day ones first, then by their time', () => {
    const a = task({ title: 'late', due: TODAY, time: '18:00' });
    const b = task({ title: 'all day', due: TODAY, priority: 'low' });
    const c = task({ title: 'early', due: TODAY, time: '08:15' });
    expect(tasksByDay([a, b, c]).get(TODAY)!.map((x) => x.title)).toEqual(['all day', 'early', 'late']);
  });
});

describe('the Schedule\'s hours (finding #68)', () => {
  it('places a timed task at its hour for its length, half an hour when it has none, and shares the width when tasks overlap', () => {
    const meet = task({ title: 'meet', due: TODAY, time: '17:00', duration: 60 });
    const call = task({ title: 'call', due: TODAY, time: '17:30' });
    const lunch = task({ title: 'lunch', due: TODAY, time: '12:00', duration: 90 });
    const allDay = task({ title: 'all day', due: TODAY });
    const placed = layoutDay([meet, call, lunch, allDay]);
    expect(placed.map((p) => p.task.title)).toEqual(['lunch', 'meet', 'call']);
    expect(placed[0]).toMatchObject({ top: 12 * HOUR_PX, height: 1.5 * HOUR_PX, lane: 0, lanes: 1 });
    expect(placed[1]).toMatchObject({ top: 17 * HOUR_PX, height: HOUR_PX, lane: 0, lanes: 2 });
    expect(placed[2]).toMatchObject({ top: 17.5 * HOUR_PX, height: HOUR_PX / 2, lane: 1, lanes: 2 });
    // a meeting past midnight is cut at the day's end
    const late = layoutDay([task({ title: 'late', due: TODAY, time: '23:30', duration: 120 })])[0]!;
    expect(late.top + late.height).toBe(24 * HOUR_PX);
  });

  it('turns where a task is dropped into a time, to the quarter hour, inside the day', () => {
    expect(timeAt(17 * HOUR_PX)).toBe('17:00');
    expect(timeAt(9.4 * HOUR_PX)).toBe('09:30');
    expect(timeAt(9.1 * HOUR_PX)).toBe('09:00');
    expect(timeAt(-20)).toBe('00:00');
    expect(timeAt(30 * HOUR_PX)).toBe('23:45');
  });

  it('draws the week with an "All day" row and the timed tasks as blocks at their hours, in both languages', () => {
    const items = [task({ title: 'Meeting with Mohammed', due: '2026-12-02', time: '17:00', duration: 60 }), task({ title: 'Pay the bill', due: TODAY })];
    for (const lang of ['en', 'ar'] as const) {
      setLocale(lang);
      resetTasksUi({ items, loaded: true, today: TODAY, open: true, view: 'schedule', schedule: { mode: 'week', anchor: TODAY } });
      const out = renderToStaticMarkup(h(TasksPage, { bridge: fakeBridge().bridge, kit: KIT }));
      expect(out).toContain(lang === 'ar' ? 'طوال اليوم' : 'All day');
      expect(out).toContain(`top:${17 * HOUR_PX}px;height:${HOUR_PX}px`);
      expect(out).toContain(lang === 'ar' ? '<bdi class="lb-tasks-blocktime">5:00 م · 1 س</bdi>' : '<bdi class="lb-tasks-blocktime">5:00 PM · 1 h</bdi>');
      expect(out).toMatch(/class="lb-tasks-wkallday"[^>]*>.*Pay the bill/);
      expect(out).not.toMatch(/[٠-٩]/);
    }
  });

  it('shows the time before the title in the month', () => {
    resetTasksUi({ items: [task({ title: 'Meeting', due: '2026-12-02', time: '17:00' })], loaded: true, today: TODAY, open: true, view: 'schedule', schedule: { mode: 'month', anchor: TODAY } });
    expect(renderToStaticMarkup(h(TasksPage, { bridge: fakeBridge().bridge, kit: KIT }))).toContain('<bdi class="lb-tasks-chiptime">5:00 PM</bdi><span dir="auto">Meeting</span>');
  });
});

describe('the pickers (finding #69)', () => {
  it('the date and time panel: a month grid from Sunday, the day picked, a list of times with All day, and lengths once timed', () => {
    const out = renderToStaticMarkup(h(DateTimePanel, { due: '2026-12-02', time: '17:00', duration: 60, today: TODAY, onChange: () => {}, onDone: () => {} }));
    expect(out).toContain('role="grid"');
    expect(out).toContain('December 2026');
    expect(out).toMatch(/data-day="2026-12-02"[^>]*tabindex="0" aria-selected="true"/);
    expect(out).toContain('data-today=""');
    expect(out).toContain('role="listbox"');
    expect(out).toMatch(/aria-selected="true"[^>]*data-time="17:00"/);
    expect(out).toContain('>All day</button>');
    expect(out).toContain('aria-label="Length"');
    expect(out).toMatch(/role="radio" aria-checked="true"[^>]*data-id="60"[^>]*>.*?>1 h<\/span>/);
    expect(out).not.toContain('type="date"');
    // with no time, no lengths
    expect(renderToStaticMarkup(h(DateTimePanel, { due: '2026-12-02', today: TODAY, onChange: () => {}, onDone: () => {} }))).not.toContain('aria-label="Length"');
  });

  it('reads right to left in Arabic, with Latin digits, and opens toward the reading side', () => {
    setLocale('ar');
    const out = renderToStaticMarkup(h(DateTimePanel, { due: '2026-12-02', time: '17:00', today: TODAY, onChange: () => {}, onDone: () => {} }));
    expect(out).toContain('dir="rtl"');
    expect(out).toContain('ديسمبر 2026');
    expect(out).toContain('<bdi>5:00 م</bdi>');
    expect(out).toContain('طوال اليوم');
    expect(out).not.toMatch(/[٠-٩]/);
    popovers.length = 0;
    renderToStaticMarkup(h(DueField, { task: { due: '2026-12-02', time: '17:00', status: 'todo' }, today: TODAY, kit: KIT, onChange: () => {} }));
    expect(popovers.at(-1)).toEqual({ align: 'end', label: 'الاستحقاق' });
    setLocale('en');
    renderToStaticMarkup(h(DueField, { task: { due: '2026-12-02', status: 'todo' }, today: TODAY, kit: KIT, onChange: () => {} }));
    expect(popovers.at(-1)!.align).toBe('start');
  });

  it('moves with the keys: a day, a week, a month, the week\'s ends, with the arrows following Arabic\'s direction', () => {
    expect(moveDay('2026-12-02', 'ArrowRight', false)).toBe('2026-12-03');
    expect(moveDay('2026-12-02', 'ArrowRight', true)).toBe('2026-12-01');
    expect(moveDay('2026-12-02', 'ArrowLeft', true)).toBe('2026-12-03');
    expect(moveDay('2026-12-02', 'ArrowDown', false)).toBe('2026-12-09');
    expect(moveDay('2026-12-02', 'ArrowUp', true)).toBe('2026-11-25');
    expect(moveDay('2026-12-02', 'Home', false)).toBe('2026-11-29');
    expect(moveDay('2026-12-02', 'End', false)).toBe('2026-12-05');
    expect(moveDay('2026-01-31', 'PageDown', false)).toBe('2026-02-28');
    expect(moveDay('2026-12-02', 'PageUp', false)).toBe('2026-11-02');
    expect(moveDay('2026-12-02', 'a', false)).toBeNull();
    expect(timeChoices()).toHaveLength(48);
    expect(timeChoices('17:20').indexOf('17:20')).toBe(timeChoices('17:20').indexOf('17:00') + 1);
  });

  it('the priority menu lists the four with their flags\' colours, the current one marked, opening toward the reading side', () => {
    const out = renderToStaticMarkup(h(PriorityMenu, { priority: 'high', kit: KIT, onPick: () => {} }));
    for (const p of ['urgent', 'high', 'normal', 'low']) expect(out).toContain(`data-priority="${p}"`);
    expect(out).toMatch(/role="menuitem" data-current="">.*High/);
    expect(out).toContain('data-menu-align="start"');
    expect(out).not.toContain('<select');
    setLocale('ar');
    const ar = renderToStaticMarkup(h(PriorityMenu, { priority: 'urgent', kit: KIT, onPick: () => {} }));
    expect(ar).toContain('data-menu-align="end"');
    expect(ar).toContain('عاجلة');
  });

  it('the page has no native date input or select left', () => {
    resetTasksUi({ items: sample(), loaded: true, today: TODAY, open: true, layout: 'list' });
    const out = renderToStaticMarkup(h(TasksPage, { bridge: fakeBridge().bridge, kit: KIT }));
    expect(out).not.toContain('type="date"');
    expect(out).not.toContain('<select');
    expect(out).toContain('aria-haspopup="menu"');
    expect(out).toContain('aria-haspopup="dialog"');
  });
});

describe('calendar sync in the page (finding #67)', () => {
  it('shows the switch only to the person, off by default, and on to the calendar they pick', async () => {
    resetTasksUi({ items: [], loaded: true, today: TODAY, open: true });
    expect(renderToStaticMarkup(h(SyncButton, { bridge: fakeBridge().bridge, kit: KIT }))).toBe('');
    resetTasksUi({ sync: { app: null, apps: [{ slug: 'googlecalendar', name: 'Google Calendar' }] } });
    expect(renderToStaticMarkup(h(SyncButton, { bridge: fakeBridge().bridge, kit: KIT }))).toContain('Calendar sync: off');
    const { bridge, calls } = fakeBridge({ 'tasks.sync.set': (p) => ({ app: (p as { app: string }).app, apps: [{ slug: 'googlecalendar', name: 'Google Calendar' }] }) });
    await setTaskSync(bridge, 'googlecalendar', 'x');
    expect(calls).toEqual([['tasks.sync.set', { app: 'googlecalendar' }]]);
    expect(renderToStaticMarkup(h(SyncButton, { bridge, kit: KIT }))).toContain('Synced to Google Calendar');
    setLocale('ar');
    expect(renderToStaticMarkup(h(SyncButton, { bridge, kit: KIT }))).toContain('متزامنة مع Google Calendar');
  });

  it('a refused switch says so and changes nothing', async () => {
    resetTasksUi({ sync: { app: null, apps: [] } });
    const { bridge, toasts } = fakeBridge();
    await setTaskSync(bridge, 'googlecalendar', 'Calendar sync didn’t change');
    expect(toasts).toEqual(['Calendar sync didn’t change']);
    expect(tasksUi().sync).toEqual({ app: null, apps: [] });
  });
});

describe('the tabs\' icons (finding #70)', () => {
  it('take the app\'s icon colour: no purple, no pink (the tabs are the app\'s one bar, Segmented)', () => {
    const css = readFileSync(join(__dirname, '../src/segmented/segmented.css'), 'utf8');
    expect(css).not.toMatch(/#a855f7|#ec4899/i);
    // the icon sets no colour of its own: it takes the entry's, muted until chosen
    expect(css).not.toMatch(/\.lb-seg-icon[^{]*\{[^}]*color:/);
    expect(css).toMatch(/\.lb-seg-item \{[^}]*color: var\(--ab-muted\)/);
    const out = renderToStaticMarkup(h(TasksPage, { bridge: fakeBridge().bridge, kit: KIT }));
    expect(out).toMatch(/role="tablist"[^>]*class="lb-seg"/);
  });

  it('puts the Board | List switch on a line of its own when both bars don\'t fit (the agent panel open in a 1040-px window)', () => {
    const css = readFileSync(join(__dirname, '../src/tasks/tasks.css'), 'utf8');
    expect(css).toMatch(/\.lb-tasks-tabs \{[^}]*flex-wrap: wrap/);
    // whole bars wrap; neither squeezes down into scrolling
    expect(css).toMatch(/\.lb-tasks-tabs > \.lb-seg \{ flex-shrink: 0; \}/);
  });
});

describe('In progress: the board, the drop, the status menu and the keys', () => {
  /** a kit whose menus keep their items by the trigger's label, so a test picks from one as a person would */
  function pickingKit() {
    const menus = new Map<string, TasksMenuItem[]>();
    const kit: TasksKit = {
      ...KIT,
      Menu: ({ trigger, items }) => {
        const el = trigger({ onClick: () => {}, 'aria-expanded': false, 'aria-haspopup': 'menu' }) as { props: { 'aria-label'?: string } };
        menus.set(el.props['aria-label'] ?? '', items);
        return h('span', null, el as unknown as ReactNode);
      },
    };
    return { kit, menus };
  }
  const updated = (calls: [string, unknown][]) => calls.filter(([m]) => m === 'tasks.update').map(([, p]) => p);
  const answerUpdate = (items: () => Task[]) => ({ 'tasks.update': (p: unknown) => { const { id, patch } = p as { id: string; patch: Partial<Task> }; return { ...items().find((x) => x.id === id)!, ...patch }; } });

  it('puts each task in its state\'s column, To do, In progress and Done from the start side, subtasks with their parent named', () => {
    const items = sample();
    const cols = boardColumns(items);
    expect(cols.todo.map((x) => x.title)).toEqual(['Landing page', 'Pay the electricity bill', 'Renew the Istimara', 'Book flights']);
    expect(cols.in_progress.map((x) => x.title)).toEqual(['Competitor benchmarking', 'Brand positioning', 'Market research']);
    expect(cols.done.map((x) => x.title)).toEqual(['Website assets']);
    for (const lang of ['en', 'ar'] as const) {
      setLocale(lang);
      resetTasksUi({ items, loaded: true, today: TODAY, open: true, layout: 'board' });
      const out = renderToStaticMarkup(h(TasksPage, { bridge: fakeBridge().bridge, kit: KIT }));
      // the columns are in reading order (the grid puts the first at the start side)
      expect([...out.matchAll(/class="lb-tasks-col" data-status="(\w+)"/g)].map((m) => m[1])).toEqual(['todo', 'in_progress', 'done']);
      expect(out).toMatch(/role="radio" aria-checked="true"[^>]*data-id="board"/);
      expect(out.match(/class="lb-tasks-card"/g)).toHaveLength(items.length);
      expect(out.match(/draggable="true"/g)).toHaveLength(items.length);
      expect(out).toContain(lang === 'ar' ? 'ضمن «Website assets»' : 'Under “Website assets”');
      expect(out).toContain(lang === 'ar' ? 'Brand positioning، قيد التنفيذ' : 'Brand positioning, In progress');
      for (const w of lang === 'ar' ? ['لوحة', 'قائمة', 'للتنفيذ', 'قيد التنفيذ', 'منجزة', 'اسحب البطاقة'] : ['Board', 'List', 'To do', 'In progress', 'Done', 'Drag a card']) expect(out, w).toContain(w);
      expect(out).not.toMatch(/[٠-٩]/);
    }
    const css = readFileSync(join(__dirname, '../src/tasks/tasks.css'), 'utf8');
    expect(css).toMatch(/\.lb-tasks-board \{[^}]*display: grid; grid-template-columns: repeat\(3/);
    expect(css).not.toMatch(/\.lb-tasks-(?:board|col) \{[^}]*(?<!-)direction:/);
  });

  it('a card dropped on In progress moves there at once and is kept by the computer; a refusal puts it back and says so', async () => {
    const items = sample();
    const bill = items.find((x) => x.title === 'Pay the electricity bill')!;
    resetTasksUi({ items, loaded: true, today: TODAY });
    const { bridge, calls } = fakeBridge(answerUpdate(() => items));
    const data = { getData: (type: string) => (type === TASK_DRAG_TYPE ? bill.id : '') };
    const moving = dropTask(bridge, data, 'in_progress', 'That didn’t save');
    expect(tasksUi().items.find((x) => x.id === bill.id)!.status).toBe('in_progress');
    expect(await moving).toBe(true);
    expect(updated(calls)).toEqual([{ id: bill.id, patch: { status: 'in_progress' } }]);
    // dropped on its own column, or something that isn't a card: nothing is sent
    expect(await dropTask(bridge, data, 'in_progress', 'x')).toBe(false);
    expect(await dropTask(bridge, { getData: () => '' }, 'done', 'x')).toBe(false);
    expect(updated(calls)).toHaveLength(1);

    const refusing = fakeBridge();
    expect(await dropTask(refusing.bridge, data, 'done', 'That didn’t save')).toBe(false);
    expect(tasksUi().items.find((x) => x.id === bill.id)!.status).toBe('in_progress');
    expect(refusing.toasts).toEqual(['That didn’t save']);
  });

  it('in the list, every task row can be dragged and every status group takes the drop (owner feedback, 2026-12-19 #1)', () => {
    const items = sample();
    resetTasksUi({ items, loaded: true, today: TODAY, open: true, layout: 'list' });
    const out = renderToStaticMarkup(h(TaskList, { bridge: fakeBridge().bridge, kit: KIT }));
    expect(out.match(/role="row" class="lb-tasks-row" data-task-id="[^"]+"[^>]*draggable="true"/g)).toHaveLength(items.length);
    expect([...out.matchAll(/class="lb-tasks-group" data-status="(\w+)"/g)].map((m) => m[1])).toEqual(['todo', 'in_progress', 'done']);
    expect(out).toContain('class="lb-tasks-sr" aria-live="polite"');
    const css = readFileSync(join(__dirname, '../src/tasks/tasks.css'), 'utf8');
    expect(css).toMatch(/\.lb-tasks-group\[data-over\] \{/);
  });

  it('the status menu on a card and on a list row sets the state, the current one marked', async () => {
    const items = sample();
    const late = items.find((x) => x.title === 'Renew the Istimara')!;
    for (const layout of ['board', 'list'] as const) {
      resetTasksUi({ items, loaded: true, today: TODAY, open: true, layout });
      const { bridge, calls } = fakeBridge(answerUpdate(() => items));
      const { kit, menus } = pickingKit();
      renderToStaticMarkup(h(layout === 'board' ? TaskBoard : TaskList, { bridge, kit }));
      const menu = menus.get('Status of “Renew the Istimara”: To do. Change it')!;
      expect(menu.map((x) => x.label), layout).toEqual(['To do', 'In progress', 'Done']);
      expect(menu.map((x) => !!x.current)).toEqual([true, false, false]);
      menu[0]!.onSelect();
      menu[1]!.onSelect();
      await vi.waitFor(() => expect(updated(calls)).toEqual([{ id: late.id, patch: { status: 'in_progress' } }]));
      expect(tasksUi().items.find((x) => x.id === late.id)!.status).toBe('in_progress');
    }
    setLocale('ar');
    resetTasksUi({ items: [late], loaded: true, today: TODAY });
    const { kit, menus } = pickingKit();
    renderToStaticMarkup(h(StatusMenu, { task: { ...late, status: 'in_progress' }, kit, onPick: () => {} }));
    expect([...menus.keys()]).toEqual(['حالة «Renew the Istimara»: قيد التنفيذ. غيّرها']);
    expect(menus.values().next().value!.map((x) => x.label)).toEqual(['للتنفيذ', 'قيد التنفيذ', 'منجزة']);
  });

  it('the arrow keys move a card to the next or previous column in the reading direction; Home and End to the ends', () => {
    expect(statusByKey('todo', 'ArrowRight', false)).toBe('in_progress');
    expect(statusByKey('in_progress', 'ArrowLeft', false)).toBe('todo');
    expect(statusByKey('todo', 'ArrowLeft', false)).toBeNull();
    expect(statusByKey('done', 'ArrowRight', false)).toBeNull();
    // in Arabic To do is on the right: ← goes on to In progress
    expect(statusByKey('todo', 'ArrowLeft', true)).toBe('in_progress');
    expect(statusByKey('in_progress', 'ArrowRight', true)).toBe('todo');
    expect(statusByKey('todo', 'End', true)).toBe('done');
    expect(statusByKey('done', 'Home', false)).toBe('todo');
    expect(statusByKey('todo', 'Enter', false)).toBeNull();
  });

  it('moveTask leaves a task already in that state alone', async () => {
    const items = sample();
    resetTasksUi({ items, loaded: true });
    const { bridge, calls } = fakeBridge(answerUpdate(() => items));
    expect(await moveTask(bridge, items[0]!.id, 'done', 'x')).toBe(false);
    expect(await moveTask(bridge, 'nope', 'done', 'x')).toBe(false);
    expect(calls).toEqual([]);
  });

  it('remembers List or Board in this window, and opens on the list when nothing is kept (or storage is refused)', () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } });
    try {
      resetTasksUi();
      expect(tasksUi().layout).toBe('list');
      resetTasksUi({ items: sample(), loaded: true, today: TODAY, open: true });
      expect(renderToStaticMarkup(h(TasksPage, { bridge: fakeBridge().bridge, kit: KIT }))).toContain('role="columnheader"');
      setTasksLayout('board');
      expect(kept.get(LAYOUT_KEY)).toBe('board');
      resetTasksUi();
      expect(tasksUi().layout).toBe('board');
      vi.stubGlobal('localStorage', { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } });
      resetTasksUi();
      expect(tasksUi().layout).toBe('list');
      setTasksLayout('board');
      expect(tasksUi().layout).toBe('board');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('a task in progress says so on the Schedule too: a clock before its title and its state in the tooltip', () => {
    for (const lang of ['en', 'ar'] as const) {
      setLocale(lang);
      const started = task({ title: 'Write the brief', status: 'in_progress', due: TODAY });
      const timed = task({ title: 'Stand-up', status: 'in_progress', due: TODAY, time: '09:00', duration: 30 });
      const open = task({ title: 'Call the bank', due: TODAY });
      for (const mode of ['month', 'week'] as const) {
        resetTasksUi({ items: [started, timed, open], loaded: true, today: TODAY, open: true, view: 'schedule', schedule: { mode, anchor: TODAY } });
        const out = renderToStaticMarkup(h(TasksPage, { bridge: fakeBridge().bridge, kit: KIT }));
        const word = lang === 'ar' ? 'قيد التنفيذ' : 'In progress';
        expect(out).toContain(`title="${word} · Write the brief"`);
        expect(out).toContain('title="Call the bank"');
        expect(out).toMatch(new RegExp(`data-status="in_progress" role="img" aria-label="${word}"`));
        if (mode === 'week') expect(out).toMatch(/class="lb-tasks-block"[^>]*data-status="in_progress"[^>]*title="[^"]*Stand-up"/);
      }
    }
  });
});

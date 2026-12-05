/**
 * My tasks show at once on a computer that takes a while to answer (the owner's comment, item 49 comment 5: Tasks and
 * Schedule were slow on the cloud computer): the list the window last saw there shows straight away with a quiet
 * "Updating…", the Schedule's month shows before any list is here, the calendar-sync answer (which waits on the
 * person's connected apps) never holds the list back, and an answer from a computer no longer on screen is dropped.
 */
import { createElement as h, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import type { MethodName, Task, TaskSyncState } from '@appubot/protocol';
import { installTranslations } from '../src/i18n';
import { RETRY_MS, TasksPage, readKeptTasks, reloadTasks, resetTasksUi, setTasksUi, showComputerTasks, tasksUi, type KeptTasks, type TasksBridge, type TasksKit } from '../src/tasks';

beforeAll(async () => {
  installTranslations();
  addTranslations(TRANSLATIONS);
  setLocale('ar');
  await vi.waitFor(() => expect(t('labib.tasks.title')).toBe('مهامي'));
  setLocale('en');
});
afterEach(() => { resetTasksUi(); setLocale('en'); });

let n = 0;
const task = (title: string, o: Partial<Task> = {}): Task => ({
  id: `t${++n}`, title, notes: '', status: 'todo', priority: 'normal', assignee: { kind: 'person' }, shared: false, blockedBy: [],
  source: { kind: 'person' }, suggested: [], createdAt: n, updatedAt: n, ...o,
});
const SYNC: TaskSyncState = { app: null, apps: [{ slug: 'googlecalendar', name: 'Google Calendar' }] };
const KIT: TasksKit = {
  Tooltip: ({ children }: { children: ReactNode }) => h('span', null, children),
  Popover: ({ open, children }) => (open ? h('div', null, children) : null),
  Menu: ({ trigger }) => h('span', null, trigger({ onClick: () => {}, 'aria-expanded': false, 'aria-haspopup': 'menu' })),
};

/** a promise settled from outside */
function later<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}

/** a bridge over computers by name: each call goes to the one on screen and waits for the test to answer it */
function computers(kept: Record<string, KeptTasks | null> = {}) {
  let on = 'local';
  const pending: { where: string; method: MethodName; answer: ReturnType<typeof later<unknown>> }[] = [];
  const keeps: { where: string; k: KeptTasks }[] = [];
  const bridge: TasksBridge = {
    call: ((method: MethodName) => { const answer = later<unknown>(); pending.push({ where: on, method, answer }); return answer.promise; }) as TasksBridge['call'],
    useBots: () => [], useTeamName: () => undefined, openChat: () => {}, toast: () => {}, confirm: () => {},
    where: () => on,
    kept: () => kept[on] ?? null,
    keep: (k) => { keeps.push({ where: on, k }); kept[on] = k; },
  };
  const answer = (where: string, method: MethodName, value: unknown) => {
    const i = pending.findIndex((p) => p.where === where && p.method === method);
    if (i < 0) throw new Error(`no ${method} pending on ${where}`);
    const [p] = pending.splice(i, 1);
    p!.answer.resolve(value);
  };
  return { bridge, keeps, pending, answer, go: (where: string) => { on = where; } };
}
const settle = () => new Promise((r) => setTimeout(r, 0));
const page = (bridge: TasksBridge) => renderToStaticMarkup(h(TasksPage, { bridge, kit: KIT }));

describe('My tasks on a computer that takes a while to answer', () => {
  it('shows the list kept from the last visit at once, says it is updating, and swaps in the computer’s own', async () => {
    const before = [task('Renew the Istimara'), task('Book flights')];
    const c = computers({ cloud: { items: before, sync: SYNC } });
    c.go('cloud');
    showComputerTasks(c.bridge);
    expect(tasksUi()).toMatchObject({ items: before, loaded: true, stale: true, sync: SYNC });
    setTasksUi({ open: true });
    const shown = page(c.bridge);
    expect(shown).toContain('Renew the Istimara');
    expect(shown).toContain('Updating…');
    expect(shown).not.toContain('Loading your tasks…');

    const now = [task('Renew the Istimara'), task('Pay the electricity bill')];
    void reloadTasks(c.bridge);
    c.answer('cloud', 'tasks.list', { items: now });
    await settle();
    expect(tasksUi()).toMatchObject({ items: now, loaded: true, stale: false });
    expect(page(c.bridge)).not.toContain('Updating…');
    // kept for next time, with the sync state it had
    expect(c.keeps.at(-1)).toEqual({ where: 'cloud', k: { items: now, sync: SYNC } });
  });

  it('with nothing kept: the Tasks tab says it is loading, the Schedule shows its month with a quiet word', () => {
    const c = computers();
    c.go('cloud');
    showComputerTasks(c.bridge);
    setTasksUi({ open: true });
    expect(page(c.bridge)).toContain('Loading your tasks…');
    setTasksUi({ view: 'schedule', schedule: { mode: 'month', anchor: '2026-12-06' } });
    const schedule = page(c.bridge);
    expect(schedule).toContain('role="grid"');
    expect(schedule).toContain('Loading your tasks…');
    setLocale('ar');
    expect(page(c.bridge)).toContain('يجري تحميل مهامك…');
  });

  it('says it is updating in Arabic too', () => {
    const c = computers({ cloud: { items: [task('تجديد الاستمارة')], sync: null } });
    c.go('cloud');
    showComputerTasks(c.bridge);
    setTasksUi({ open: true });
    setLocale('ar');
    const out = page(c.bridge);
    expect(out).toContain('يجري التحديث…');
    expect(out).toContain('هذه قائمتك كما كانت آخر مرة');
  });

  it('a slow calendar-sync answer never holds the list back, nor a second read of it', async () => {
    const c = computers();
    c.go('cloud');
    showComputerTasks(c.bridge);
    const first = reloadTasks(c.bridge);
    c.answer('cloud', 'tasks.list', { items: [task('One')] });
    await first;
    expect(tasksUi().items.map((x) => x.title)).toEqual(['One']);
    expect(tasksUi().sync).toBeNull();
    // `tasks.changed` while the sync answer is still out: the list is read again at once
    const second = reloadTasks(c.bridge);
    expect(c.pending.filter((p) => p.method === 'tasks.list')).toHaveLength(1);
    c.answer('cloud', 'tasks.list', { items: [task('One'), task('Two')] });
    await second;
    expect(tasksUi().items.map((x) => x.title)).toEqual(['One', 'Two']);
    // the sync answer comes when it comes, and is kept with the list
    c.answer('cloud', 'tasks.sync.get', SYNC);
    await settle();
    expect(tasksUi().sync).toEqual(SYNC);
    expect(c.keeps.at(-1)?.k.sync).toEqual(SYNC);
  });

  it('a switch shows the other computer’s kept list, never the one before, and drops the late answer', async () => {
    const mac = [task('On this Mac')];
    const cloud = [task('On the cloud')];
    const c = computers({ cloud: { items: cloud, sync: null } });
    showComputerTasks(c.bridge);
    void reloadTasks(c.bridge);
    c.answer('local', 'tasks.list', { items: mac });
    await settle();
    expect(tasksUi().items).toEqual(mac);

    // to the cloud: its kept list at once; a read of it is under way
    c.go('cloud');
    showComputerTasks(c.bridge);
    expect(tasksUi()).toMatchObject({ items: cloud, stale: true });
    void reloadTasks(c.bridge);

    // back to the Mac before the cloud answers: the Mac's kept list; the cloud's late answer is let go
    c.go('local');
    showComputerTasks(c.bridge);
    void reloadTasks(c.bridge);
    expect(tasksUi().items).toEqual(mac);
    c.answer('cloud', 'tasks.list', { items: [task('Late from the cloud')] });
    await settle();
    expect(tasksUi().items).toEqual(mac);
    expect(c.keeps.some((x) => x.where === 'local' && x.k.items.some((t) => t.title === 'Late from the cloud'))).toBe(false);
    c.answer('local', 'tasks.list', { items: mac });
    await settle();
    expect(tasksUi()).toMatchObject({ items: mac, stale: false });
  });

  it('a computer that can’t be reached yet keeps the kept list on screen', async () => {
    const kept = [task('Kept')];
    const c = computers({ cloud: { items: kept, sync: null } });
    c.go('cloud');
    showComputerTasks(c.bridge);
    void reloadTasks(c.bridge);
    const i = c.pending.findIndex((p) => p.method === 'tasks.list');
    c.pending.splice(i, 1)[0]!.answer.reject(Object.assign(new Error('gone'), { code: 'not_connected' }));
    await settle();
    expect(tasksUi()).toMatchObject({ items: kept, loaded: true, stale: true });
  });

  it('a read that fails before the link is quite up is tried again, and fills the page when it answers', async () => {
    vi.useFakeTimers();
    try {
      const c = computers();
      c.go('cloud');
      showComputerTasks(c.bridge);
      void reloadTasks(c.bridge);
      const fail = (method: MethodName) => {
        const i = c.pending.findIndex((p) => p.method === method);
        c.pending.splice(i, 1)[0]!.answer.reject(Object.assign(new Error('gone'), { code: 'not_connected' }));
      };
      fail('tasks.list');
      fail('tasks.sync.get');
      await vi.advanceTimersByTimeAsync(0);
      // nothing kept: still "Loading", never an empty list
      expect(tasksUi()).toMatchObject({ loaded: false, stale: true });
      expect(c.pending).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(RETRY_MS);
      expect(c.pending.map((p) => p.method).sort()).toEqual(['tasks.list', 'tasks.sync.get']);
      c.answer('cloud', 'tasks.list', { items: [task('Here now')] });
      c.answer('cloud', 'tasks.sync.get', SYNC);
      await vi.advanceTimersByTimeAsync(0);
      expect(tasksUi()).toMatchObject({ loaded: true, stale: false, sync: SYNC });
      expect(tasksUi().items.map((x) => x.title)).toEqual(['Here now']);
      // answered: no more tries
      await vi.advanceTimersByTimeAsync(RETRY_MS * 20);
      expect(c.pending).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives up trying after a few, and a switch stops the tries for the computer left', async () => {
    vi.useFakeTimers();
    try {
      const c = computers();
      c.go('cloud');
      showComputerTasks(c.bridge);
      void reloadTasks(c.bridge);
      let tries = 0;
      for (let i = 0; i < 12; i++) {
        for (const p of c.pending.splice(0)) { if (p.method === 'tasks.list') tries++; p.answer.reject(Object.assign(new Error('gone'), { code: 'not_connected' })); }
        await vi.advanceTimersByTimeAsync(RETRY_MS * 10);
      }
      expect(tries).toBe(6); // the first read and five more
      // to another computer: a try already scheduled for the cloud never goes
      c.go('cloud');
      showComputerTasks(c.bridge);
      void reloadTasks(c.bridge);
      for (const p of c.pending.splice(0)) p.answer.reject(Object.assign(new Error('gone'), { code: 'not_connected' }));
      await vi.advanceTimersByTimeAsync(0);
      c.go('local');
      showComputerTasks(c.bridge);
      await vi.advanceTimersByTimeAsync(RETRY_MS * 10);
      expect(c.pending).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reads back only what is a kept list', () => {
    expect(readKeptTasks(null)).toBeNull();
    expect(readKeptTasks({ items: 'no' })).toBeNull();
    const good = task('Good');
    expect(readKeptTasks({ items: [good, { title: 'half a task' }], sync: { app: null, apps: [] } })).toEqual({ items: [good], sync: { app: null, apps: [] } });
    expect(readKeptTasks({ items: [], sync: 'off' })).toEqual({ items: [], sync: null });
  });
});

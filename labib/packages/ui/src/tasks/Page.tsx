/**
 * The My tasks page («مهامي»), in the main area where the chat usually is: its title, the view tabs Tasks · Notes ·
 * Calendar («التقويم», once Schedule) (Gantt comes in the next round: the owner's decision 5), and the view. The one ✕
 * closes it (and Escape); it sits away from the window's own buttons (the inline start on Windows and Linux), never under them.
 * Notes (the owner's gonote, with its CodeMirror editor) is loaded the first time its tab opens, never before.
 * Tasks is a board (a column per state, cards dragged between them) or the list, by the Board | List switch beside the
 * tabs; the window remembers the one picked. Both rows are the app's one bar (../segmented).
 * A computer's list as this window last saw it shows at once, with a quiet "Updating…" until the computer answers
 * (`stale`, host.ts `showComputerTasks`); the Schedule's month shows before any list is here, saying it is loading.
 */
import { t } from '@appubot/chat-core';
import { lazy, Suspense, useEffect } from 'react';
import type { NotesBridge } from '../notes/host';
import type { MeetingsBridge } from '../meetings/host';
import { CloseButton } from '../CloseButton';
import { heading } from '../kashida';
import { closeTasks, setTasksLayout, setTasksUi, useTasksUi, type TasksBridge, type TasksKit, type TasksLayout, type TasksView } from './host';
import { BoardIcon, CalendarIcon, ListChecks, ListIcon, MeetingsIcon, NotesIcon } from './icons';
import { TaskBoard } from './Board';
import { TaskList } from './List';
import { SyncButton } from './Pickers';
import { Schedule } from './Schedule';
import { Segmented } from '../segmented';
import './tasks.css';

// Tasks, Notes, Calendar, Meetings. The calendar's id stays `schedule`: only its name changed.
const VIEWS: { id: TasksView; icon: typeof ListChecks }[] = [
  { id: 'tasks', icon: ListChecks },
  { id: 'notes', icon: NotesIcon },
  { id: 'schedule', icon: CalendarIcon },
  { id: 'meetings', icon: MeetingsIcon },
];

const LAYOUTS: { id: TasksLayout; icon: typeof ListChecks }[] = [
  { id: 'list', icon: ListIcon },
  { id: 'board', icon: BoardIcon },
];

const NotesView = lazy(() => import('../notes/View'));
const MeetingsView = lazy(() => import('../meetings/View'));

export function TasksPage({ bridge, kit, notes, meetings }: { bridge: TasksBridge; kit: TasksKit; notes?: NotesBridge; meetings?: MeetingsBridge }) {
  const view = useTasksUi((s) => s.view);
  const layout = useTasksUi((s) => s.layout);
  const loaded = useTasksUi((s) => s.loaded);
  const unavailable = useTasksUi((s) => s.unavailable);
  const stale = useTasksUi((s) => s.stale);
  // a quiet word while the computer's own list is on its way: over the list kept from the last visit, or over the
  // Schedule's month before any list is here (the Tasks tab says "Loading" in its body instead)
  const waiting = view === 'notes' || view === 'meetings' || unavailable ? null : loaded ? (stale ? 'updating' : null) : view === 'schedule' ? 'loading' : null;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return; // a note being written keeps its Escape
      closeTasks();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="lb-tasks">
      <header className="lb-tasks-head">
        <div className="lb-tasks-headrow2">
          {/* the page reaches the window's top edge: its ✕ sits away from the window's own buttons (CloseButton.tsx) */}
          <CloseButton place="away" onClose={closeTasks} label={t('labib.tasks.close')} />
          <h1 className="lb-tasks-h1 lb-title" aria-label={t('labib.tasks.title')}><span className="lb-tasks-logo"><ListChecks size={15} /></span>{heading(t('labib.tasks.title')).children}</h1>
        </div>
        <div className="lb-tasks-tabs">
          {/* the views and the Board | List switch in the app's one bar (Segmented, wave 4), the open one a filled block */}
          <Segmented kind="tabs" label={t('labib.tasks.views')} controls="lb-tasks-panel" value={view} onChange={(id) => setTasksUi({ view: id })}
            items={VIEWS.filter((v) => (v.id !== 'notes' || notes) && (v.id !== 'meetings' || meetings)).map(({ id, icon: Icon }) => ({ id, label: t(`labib.tasks.view.${id}`), icon: <Icon size={15} /> }))} />
          {waiting ? (
            <span className="lb-tasks-waiting" role="status" {...(waiting === 'updating' ? { title: t('labib.tasks.updatingHint') } : {})}>
              <span className="lb-tasks-waitdot" aria-hidden />{t(waiting === 'updating' ? 'labib.tasks.updating' : 'labib.tasks.loading')}
            </span>
          ) : null}
          {view === 'tasks' ? (
            <Segmented className="lb-tasks-layout" size="sm" label={t('labib.tasks.layout')} value={layout} onChange={setTasksLayout}
              items={LAYOUTS.map(({ id, icon: Icon }) => ({ id, label: t(`labib.tasks.layout.${id}`), icon: <Icon size={14} /> }))} />
          ) : null}
          {view !== 'notes' && view !== 'meetings' ? <SyncButton bridge={bridge} kit={kit} /> : null}
        </div>
      </header>
      <div className="lb-tasks-body" id="lb-tasks-panel" role="tabpanel" aria-label={t(`labib.tasks.view.${view}`)} {...(view === 'notes' || view === 'meetings' ? { 'data-view': view } : {})}>
        {view === 'notes' && notes ? <Suspense fallback={<p className="lb-tasks-empty">{t('labib.notes.loading')}</p>}><NotesView bridge={notes} kit={kit} /></Suspense>
          : view === 'meetings' && meetings ? <Suspense fallback={<p className="lb-tasks-empty">{t('labib.meetings.loading')}</p>}><MeetingsView bridge={meetings} kit={kit} /></Suspense>
          : unavailable ? <p className="lb-tasks-empty">{t('labib.tasks.unavailable')}</p>
          : view === 'schedule' ? <Schedule bridge={bridge} />
          : !loaded ? <p className="lb-tasks-empty" role="status">{t('labib.tasks.loading')}</p>
          : layout === 'board' ? <TaskBoard bridge={bridge} kit={kit} />
          : <TaskList bridge={bridge} kit={kit} />}
      </div>
    </div>
  );
}

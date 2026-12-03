/**
 * The My tasks page («مهامي»), in the main area where the chat usually is: its title, the view tabs Tasks · Schedule ·
 * Notes (Gantt comes in the next round: the owner's decision 5), and the view. The one ✕ closes it (and Escape).
 * Notes (the owner's gonote, with its CodeMirror editor) is loaded the first time its tab opens, never before.
 * Tasks is a board (a column per state, cards dragged between them) or the list, by the Board | List switch beside the
 * tabs; the window remembers the one picked.
 */
import { t } from '@appubot/chat-core';
import { lazy, Suspense, useEffect } from 'react';
import type { NotesBridge } from '../notes/host';
import { CloseButton } from '../CloseButton';
import { closeTasks, setTasksLayout, setTasksUi, useTasksUi, type TasksBridge, type TasksKit, type TasksLayout, type TasksView } from './host';
import { BoardIcon, CalendarIcon, ListChecks, ListIcon, NotesIcon } from './icons';
import { TaskBoard } from './Board';
import { TaskList } from './List';
import { SyncButton } from './Pickers';
import { Schedule } from './Schedule';
import './tasks.css';

const VIEWS: { id: TasksView; icon: typeof ListChecks }[] = [
  { id: 'tasks', icon: ListChecks },
  { id: 'schedule', icon: CalendarIcon },
  { id: 'notes', icon: NotesIcon },
];

const LAYOUTS: { id: TasksLayout; icon: typeof ListChecks }[] = [
  { id: 'board', icon: BoardIcon },
  { id: 'list', icon: ListIcon },
];

const NotesView = lazy(() => import('../notes/View'));

export function TasksPage({ bridge, kit, notes }: { bridge: TasksBridge; kit: TasksKit; notes?: NotesBridge }) {
  const view = useTasksUi((s) => s.view);
  const layout = useTasksUi((s) => s.layout);
  const loaded = useTasksUi((s) => s.loaded);
  const unavailable = useTasksUi((s) => s.unavailable);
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
          <h1 className="lb-tasks-h1"><span className="lb-tasks-logo"><ListChecks size={15} /></span>{t('labib.tasks.title')}</h1>
          <CloseButton onClose={closeTasks} label={t('labib.tasks.close')} />
        </div>
        <div className="lb-tasks-tabs" role="tablist" aria-label={t('labib.tasks.views')}>
          {VIEWS.filter((v) => v.id !== 'notes' || notes).map(({ id, icon: Icon }) => (
            <button key={id} type="button" role="tab" aria-selected={view === id} data-view={id} className="lb-tasks-tab" onClick={() => setTasksUi({ view: id })}>
              <Icon size={15} />{t(`labib.tasks.view.${id}`)}
            </button>
          ))}
          {view === 'tasks' ? (
            <div className="lb-tasks-seg lb-tasks-layout" role="group" aria-label={t('labib.tasks.layout')}>
              {LAYOUTS.map(({ id, icon: Icon }) => (
                <button key={id} type="button" aria-pressed={layout === id} data-layout={id} onClick={() => setTasksLayout(id)}><Icon size={14} />{t(`labib.tasks.layout.${id}`)}</button>
              ))}
            </div>
          ) : null}
          {view !== 'notes' ? <SyncButton bridge={bridge} kit={kit} /> : null}
        </div>
      </header>
      <div className="lb-tasks-body" role="tabpanel" {...(view === 'notes' ? { 'data-view': 'notes' } : {})}>
        {view === 'notes' && notes ? <Suspense fallback={<p className="lb-tasks-empty">{t('labib.notes.loading')}</p>}><NotesView bridge={notes} kit={kit} /></Suspense>
          : unavailable ? <p className="lb-tasks-empty">{t('labib.tasks.unavailable')}</p>
          : !loaded ? <p className="lb-tasks-empty">{t('labib.tasks.loading')}</p>
          : view === 'schedule' ? <Schedule bridge={bridge} />
          : layout === 'board' ? <TaskBoard bridge={bridge} kit={kit} />
          : <TaskList bridge={bridge} kit={kit} />}
      </div>
    </div>
  );
}

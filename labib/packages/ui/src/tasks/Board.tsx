/**
 * My tasks › Tasks as a board: a column for each state, To do, In progress and Done, from the start side (in Arabic To
 * do is on the right). A card is dragged to another column to change its state (the browser's own drag and drop, as
 * the Schedule's chips, so no library is loaded). Without a mouse: each card's status menu, or, with the card
 * focused, the arrow keys (following the reading direction; Home and End go to the first and last column), and ↑ ↓
 * move between the cards of a column. Each move is said aloud for a screen reader.
 *
 * The computer decides who may move a task (on a team's computer, a person's task only by the person it is assigned to,
 * or an admin): what it refuses goes back to its column and says so. The order within a column is the list's.
 */
import { t, tn } from '@appubot/chat-core';
import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import type { Bot, Task, TaskStatus } from '@appubot/protocol';
import { BotAvatar } from '../BotAvatar';
import { useLang } from '../lang';
import { Assignee, StatusPill } from './List';
import { StatusMenu, PriorityFlag } from './Pickers';
import { TASK_DRAG_TYPE, addTask, changeTask, dropTask, moveTask, setTasksUi, tasksUi, useTasksUi, type TasksBridge, type TasksKit } from './host';
import { Blocked, Chat, NotesIcon, Plus, Subtasks, Users } from './icons';
import { STATUSES, boardColumns, clockStyle, dueLabel, openBlockers, statusByKey } from './model';

const failed = () => t('labib.tasks.failed');
const dueWordsOf = () => ({ today: t('labib.tasks.today'), tomorrow: t('labib.tasks.tomorrow'), yesterday: t('labib.tasks.yesterday') });

function Card({ task, items, bots, bridge, kit, today, dragging, onDragStart, onDragEnd, onMove, onKey }: {
  task: Task; items: readonly Task[]; bots: readonly Bot[]; bridge: TasksBridge; kit: TasksKit; today: string; dragging: boolean;
  onDragStart: (e: DragEvent, id: string) => void; onDragEnd: () => void; onMove: (task: Task, status: TaskStatus) => void;
  onKey: (e: KeyboardEvent<HTMLElement>, task: Task) => void;
}) {
  const lang = useLang();
  const blockers = openBlockers(task, items);
  const subs = items.filter((x) => x.parentId === task.id).length;
  const parent = task.parentId ? items.find((x) => x.id === task.parentId) : undefined;
  const captor = task.source.kind === 'bot' ? bots.find((b) => b.id === task.source.id) : undefined;
  const captorName = captor?.name ?? (task.source.kind === 'bot' ? t('labib.tasks.nobody') : '');
  const due = task.due ? dueLabel(task, today, lang, dueWordsOf(), clockStyle()) : '';
  const overdue = task.status !== 'done' && !!task.due && task.due < today;
  const change = (patch: Parameters<typeof changeTask>[2]) => void changeTask(bridge, task.id, patch, failed()).catch(() => undefined);
  // opened from a note's In Tasks: brought into view and lit for a moment, as the list's row is
  const flash = useTasksUi((s) => s.flash === task.id);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!flash) return;
    ref.current?.scrollIntoView?.({ block: 'center' });
    const id = setTimeout(() => { if (tasksUi().flash === task.id) setTasksUi({ flash: null }); }, 2400);
    return () => clearTimeout(id);
  }, [flash, task.id]);

  return (
    <li className="lb-tasks-cardslot">
      <div
        ref={ref} role="group" className="lb-tasks-card" tabIndex={0} draggable data-task-id={task.id} data-status={task.status} data-priority={task.priority}
        data-dragging={dragging ? '' : undefined} data-flash={flash ? '' : undefined} data-pending={task.review === 'pending' ? '' : undefined}
        aria-label={t('labib.tasks.cardLabel', { title: task.title, status: t(`labib.tasks.status.${task.status}`) })}
        onDragStart={(e) => onDragStart(e, task.id)} onDragEnd={onDragEnd}
        onKeyDown={(e) => { if (e.target === e.currentTarget) onKey(e, task); }}
      >
        <div className="lb-tasks-cardtop">
          <StatusMenu task={task} kit={kit} onPick={(st) => onMove(task, st)} />
          <span className="lb-tasks-cardtitle" dir="auto">{task.title}</span>
          <span className="lb-tasks-cardwho"><Assignee task={task} bots={bots} team={bridge.useTeam?.() ?? null} /></span>
        </div>
        {parent ? <div className="lb-tasks-cardparent"><Subtasks size={12} /><span dir="auto">{t('labib.tasks.subtaskOf', { title: parent.title })}</span></div> : null}
        <div className="lb-tasks-cardmeta">
          <PriorityFlag priority={task.priority} />
          {due ? <bdi className="lb-tasks-carddue" data-overdue={overdue ? '' : undefined}>{due}</bdi> : null}
          {subs ? <span className="lb-tasks-meta" role="img" aria-label={tn('labib.tasks.subtasks', subs)} title={tn('labib.tasks.subtasks', subs)}><Subtasks size={13} /><span aria-hidden>{subs}</span></span> : null}
          {blockers.length ? (
            <span className="lb-tasks-blocked" role="img" aria-label={`${tn('labib.tasks.blocked', blockers.length)}: ${blockers.map((b) => b.title).join(', ')}`} title={blockers.map((b) => b.title).join('\n')}>
              <Blocked size={13} /><span aria-hidden>{blockers.length}</span>
            </span>
          ) : null}
          {task.shared ? <span className="lb-tasks-meta" title={t('labib.tasks.shared')} role="img" aria-label={t('labib.tasks.shared')}><Users size={13} /></span> : null}
        </div>
        {task.source.kind === 'bot' ? (
          <div className="lb-tasks-captured">
            {captor ? <BotAvatar bot={captor} size={14} still /> : null}
            <span>{t('labib.tasks.capturedBy', { bot: captorName })}</span>
            {task.source.threadId ? (
              <button type="button" className="lb-tasks-link" onClick={() => bridge.openChat(task.source.threadId!)}><Chat size={12} />{t('labib.tasks.openChat')}</button>
            ) : null}
            {task.review === 'pending' ? (
              <span className="lb-tasks-review">
                <button type="button" className="lb-tasks-keep" onClick={() => change({ review: 'kept' })}>{t('labib.tasks.keep')}</button>
                <button type="button" className="lb-tasks-dismiss" onClick={() => change({ review: 'dismissed' })}>{t('labib.tasks.dismiss')}</button>
              </span>
            ) : null}
          </div>
        ) : null}
        {task.note && bridge.openNote ? (
          <div className="lb-tasks-captured">
            <button type="button" className="lb-tasks-link" onClick={() => bridge.openNote!(task.note!)}><NotesIcon size={12} />{t('labib.tasks.openNote')}</button>
          </div>
        ) : null}
      </div>
    </li>
  );
}

/** a column's "Add task": a button that turns into an input; Enter adds a task in this state and stays for the next */
function AddCard({ status, bridge }: { status: TaskStatus; bridge: TasksBridge }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const close = () => { setOpen(false); setDraft(''); };
  return open ? (
    <input
      autoFocus dir="auto" className="lb-tasks-input lb-tasks-cardinput" aria-label={t('labib.tasks.add')} placeholder={t('labib.tasks.addPlaceholder')} value={draft} maxLength={300}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { if (!draft.trim()) close(); }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') close();
        if (e.key === 'Enter' && draft.trim()) { const v = draft.trim(); setDraft(''); void addTask(bridge, { title: v, status }, failed()); }
      }}
    />
  ) : (
    <button type="button" className="lb-tasks-add lb-tasks-cardadd" onClick={() => setOpen(true)}><Plus size={14} />{t('labib.tasks.add')}</button>
  );
}

export function TaskBoard({ bridge, kit }: { bridge: TasksBridge; kit: TasksKit }) {
  const lang = useLang();
  const items = useTasksUi((s) => s.items);
  const today = useTasksUi((s) => s.today);
  const bots = bridge.useBots();
  const columns = useMemo(() => boardColumns(items), [items]);
  const [over, setOver] = useState<TaskStatus | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const board = useRef<HTMLDivElement>(null);
  // a card moved by the keyboard keeps the focus in its new column
  const refocus = useRef<string | null>(null);
  useEffect(() => {
    const id = refocus.current;
    if (!id) return;
    refocus.current = null;
    board.current?.querySelector<HTMLElement>(`[data-task-id="${CSS.escape(id)}"]`)?.focus();
  }, [items]);

  const move = (task: Task, status: TaskStatus) => {
    if (task.status === status) return;
    setSaid(t('labib.tasks.movedTo', { title: task.title, status: t(`labib.tasks.status.${status}`) }));
    void moveTask(bridge, task.id, status, failed()).catch(() => undefined);
  };
  const onKey = (e: KeyboardEvent<HTMLElement>, task: Task) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const cards = [...(e.currentTarget.closest('ul')?.querySelectorAll<HTMLElement>('.lb-tasks-card') ?? [])];
      const next = cards[cards.indexOf(e.currentTarget) + (e.key === 'ArrowUp' ? -1 : 1)];
      if (next) { e.preventDefault(); next.focus(); }
      return;
    }
    const to = statusByKey(task.status, e.key, lang === 'ar');
    if (!to) return;
    e.preventDefault();
    refocus.current = task.id;
    move(task, to);
  };
  const onDragStart = (e: DragEvent, id: string) => {
    e.dataTransfer.setData(TASK_DRAG_TYPE, id);
    e.dataTransfer.setData('text/plain', id);
    e.dataTransfer.effectAllowed = 'move';
    setDragging(id);
  };
  const dropOn = (status: TaskStatus) => ({
    onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes(TASK_DRAG_TYPE)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOver(status); } },
    onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((o) => (o === status ? null : o)); },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setOver(null);
      setDragging(null);
      const task = items.find((x) => x.id === e.dataTransfer.getData(TASK_DRAG_TYPE));
      if (task && task.status !== status) setSaid(t('labib.tasks.movedTo', { title: task.title, status: t(`labib.tasks.status.${status}`) }));
      void dropTask(bridge, e.dataTransfer, status, failed());
    },
  });

  return (
    <div className="lb-tasks-boardwrap">
      <p className="lb-tasks-hint lb-tasks-boardhint">{t('labib.tasks.boardHint')}</p>
      {!items.length ? <p className="lb-tasks-empty">{t('labib.tasks.empty')}</p> : null}
      <div ref={board} className="lb-tasks-board">
        {STATUSES.map((status) => {
          const cards = columns[status];
          const label = t(`labib.tasks.status.${status}`);
          return (
            <section key={status} className="lb-tasks-col" data-status={status} data-over={over === status ? '' : undefined} aria-label={label} {...dropOn(status)}>
              <header className="lb-tasks-colhead">
                <StatusPill status={status} />
                <span className="lb-tasks-count">{cards.length}</span>
              </header>
              <ul className="lb-tasks-cards" aria-label={label}>
                {cards.map((x) => (
                  <Card
                    key={x.id} task={x} items={items} bots={bots} bridge={bridge} kit={kit} today={today} dragging={dragging === x.id}
                    onDragStart={onDragStart} onDragEnd={() => { setDragging(null); setOver(null); }} onMove={move} onKey={onKey}
                  />
                ))}
              </ul>
              {!cards.length ? <p className="lb-tasks-colempty">{t('labib.tasks.dropHere')}</p> : null}
              <AddCard status={status} bridge={bridge} />
            </section>
          );
        })}
      </div>
      <p className="lb-tasks-sr" aria-live="polite">{said}</p>
    </div>
  );
}

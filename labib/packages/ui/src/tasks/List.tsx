/**
 * My tasks › Tasks: the reference's list (builds/features/shots/my-tasks-reference.png). Three groups, To do, In
 * progress and Done, that fold and show their counts; columns Name, Assignee, Priority, Due and Team; subtasks under
 * their task with a count beside its name; a red mark on a task that waits on another; an "Add task" row in each group;
 * editing in place; a status menu on each row (To do, In progress, Done) beside its tick; and, on a task a bot
 * captured, the line naming it with a link back to the conversation and Keep or Dismiss until the person decides.
 */
import { t, tn } from '@appubot/chat-core';
import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import type { Bot, Task, TaskStatus } from '@appubot/protocol';
import { BotAvatar } from '../BotAvatar';
import { TASK_DRAG_TYPE, addTask, changeTask, dropTask, moveTask, removeTask, setTasksUi, tasksUi, useTasksUi, type TasksBridge, type TasksKit } from './host';
import { Blocked, Chat, Check, ChevronDown, ChevronEnd, CircleCheck, CircleDashed, Clock, NotesIcon, Plus, Sparkles, Subtasks, Trash, User, Users } from './icons';
import { AssigneeMenu, DueField, PriorityMenu, StatusMenu } from './Pickers';
import { personName, type TaskTeam } from './people';
import { STATUSES, countNodes, groupTasks, openBlockers, type TaskNode } from './model';

const failed = () => t('labib.tasks.failed');

/** a text edited in place: shown as itself, an input while editing; Enter keeps it, Escape leaves it */
function InlineText({ value, label, onSave, className, placeholder }: { value: string; label: string; onSave: (v: string) => void; className?: string; placeholder?: string }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  if (!editing) {
    return (
      <button type="button" className={`lb-tasks-inline ${className ?? ''}`} aria-label={`${label}: ${value || placeholder || ''}`} onClick={() => { setDraft(value); setEditing(true); }}>
        <span dir="auto">{value || <span className="lb-tasks-muted">{placeholder}</span>}</span>
      </button>
    );
  }
  const done = (keep: boolean) => {
    setEditing(false);
    const v = draft.trim();
    if (keep && v !== value.trim()) onSave(v);
  };
  return (
    <input
      autoFocus dir="auto" aria-label={label} className={`lb-tasks-input ${className ?? ''}`} value={draft} maxLength={300}
      onChange={(e) => setDraft(e.target.value)} onBlur={() => done(true)}
      onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); }}
    />
  );
}

/** the person's own mark (no picture of them here): a round face in the accent */
function PersonFace({ member, team }: { member?: string | undefined; team?: TaskTeam }) {
  const name = personName(member, team ?? null);
  // on a team's computer a colleague is a name, not a face like everyone's
  const other = !!member && !!team && member !== team.me;
  return (
    <span className="lb-tasks-person" title={name} {...(other ? { 'data-other': '' } : {})}>
      {other ? <span aria-hidden dir="ltr" className="lb-tasks-initials">{name.slice(0, 2).toUpperCase()}</span> : <User size={13} />}
    </span>
  );
}

export function Assignee({ task, bots, team }: { task: Task; bots: readonly Bot[]; team?: TaskTeam }) {
  if (task.assignee.kind === 'bot') {
    const bot = bots.find((b) => b.id === task.assignee.id);
    return bot ? <span className="lb-tasks-face" title={bot.name}><BotAvatar bot={bot} size={24} still /></span> : <span className="lb-tasks-face lb-tasks-muted">?</span>;
  }
  return <PersonFace member={task.assignee.id} {...(team ? { team } : {})} />;
}

export function StatusPill({ status, count }: { status: TaskStatus; count?: number }) {
  const Icon = status === 'done' ? CircleCheck : status === 'in_progress' ? Clock : CircleDashed;
  return (
    <span className="lb-tasks-pill" data-status={status}>
      <Icon size={14} />
      {t(`labib.tasks.status.${status}`)}
    </span>
  );
}

/** a row is dragged onto another group to change its status, as the board's cards are (the browser's own drag and drop) */
type RowDrag = { dragging: string | null; start: (e: DragEvent, id: string) => void; end: () => void };

function Row({ node, depth, bridge, kit, bots, teamName, today, onAddSub, drag }: {
  node: TaskNode; depth: number; bridge: TasksBridge; kit: TasksKit; bots: readonly Bot[]; teamName: string; today: string; onAddSub: (parent: Task) => void;
  drag: RowDrag;
}) {
  const task = node.task;
  const items = useTasksUi((s) => s.items);
  const collapsed = useTasksUi((s) => s.collapsed.includes(task.id));
  const blockers = openBlockers(task, items);
  const subCount = countNodes(node.children);
  const captor = task.source.kind === 'bot' ? bots.find((b) => b.id === task.source.id) : undefined;
  const captorName = captor?.name ?? (task.source.kind === 'bot' ? t('labib.tasks.nobody') : '');
  const done = task.status === 'done';
  const change = (patch: Parameters<typeof changeTask>[2]) => void changeTask(bridge, task.id, patch, failed()).catch(() => undefined);
  const toggleSubs = () => setTasksUi({ collapsed: collapsed ? tasksUi().collapsed.filter((x) => x !== task.id) : [...tasksUi().collapsed, task.id] });
  const team = task.team ?? teamName;
  const people = bridge.useTeam?.() ?? null;
  // who wrote or owns a colleague's shared task, said by name
  const from = people && task.owner && task.owner !== people.me && task.assignee.id !== task.owner ? personName(task.owner, people) : '';
  // opened from a note's In Tasks: brought into view and lit for a moment
  const flash = useTasksUi((s) => s.flash === task.id);
  const rowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!flash) return;
    rowRef.current?.scrollIntoView?.({ block: 'center' });
    const id = setTimeout(() => { if (tasksUi().flash === task.id) setTasksUi({ flash: null }); }, 2400);
    return () => clearTimeout(id);
  }, [flash, task.id]);

  return (
    <>
      <div
        ref={rowRef} role="row" className="lb-tasks-row" data-task-id={task.id} data-flash={flash ? '' : undefined} data-done={done ? '' : undefined}
        data-pending={task.review === 'pending' ? '' : undefined} data-dragging={drag.dragging === task.id ? '' : undefined} style={{ ['--depth' as string]: depth }}
        draggable onDragStart={(e) => drag.start(e, task.id)} onDragEnd={drag.end}
      >
        <div role="cell" className="lb-tasks-cell lb-tasks-name">
          {subCount ? (
            <button type="button" className="lb-tasks-twist" aria-expanded={!collapsed} aria-label={collapsed ? t('labib.tasks.showSubtasks') : t('labib.tasks.hideSubtasks')} onClick={toggleSubs}>
              {collapsed ? <ChevronEnd size={14} /> : <ChevronDown size={14} />}
            </button>
          ) : <span className="lb-tasks-twist" aria-hidden />}
          <button
            type="button" className="lb-tasks-check" data-status={task.status} aria-pressed={done}
            aria-label={done ? t('labib.tasks.markOpen', { title: task.title }) : t('labib.tasks.markDone', { title: task.title })}
            onClick={() => change({ status: done ? 'todo' : 'done' })}
          >
            {done ? <Check size={11} /> : task.status === 'in_progress' ? <Clock size={16} /> : <CircleDashed size={16} />}
          </button>
          <div className="lb-tasks-titlebox">
            <div className="lb-tasks-titleline">
              <InlineText value={task.title} label={t('labib.tasks.rename')} onSave={(title) => { if (title) change({ title }); }} className="lb-tasks-title" />
              {subCount ? (
                <button type="button" className="lb-tasks-meta" onClick={toggleSubs} aria-label={tn('labib.tasks.subtasks', subCount)} title={tn('labib.tasks.subtasks', subCount)}>
                  <Subtasks size={13} /><span>{subCount}</span>
                </button>
              ) : null}
              {blockers.length ? (
                <span className="lb-tasks-blocked" role="img" aria-label={`${tn('labib.tasks.blocked', blockers.length)}: ${blockers.map((b) => b.title).join(', ')}`} title={blockers.map((b) => b.title).join('\n')}>
                  <Blocked size={13} /><span aria-hidden>{blockers.length}</span>
                </span>
              ) : null}
              {task.shared ? <span className="lb-tasks-meta" title={t('labib.tasks.shared')} role="img" aria-label={t('labib.tasks.shared')}><Users size={13} />{from ? <bdi>{from}</bdi> : null}</span> : null}
            </div>
            {task.source.kind === 'bot' ? (
              <div className="lb-tasks-captured">
                {captor ? <BotAvatar bot={captor} size={14} still /> : null}
                <span>{t('labib.tasks.capturedBy', { bot: captorName })}</span>
                {task.source.threadId ? (
                  <button type="button" className="lb-tasks-link" onClick={() => bridge.openChat(task.source.threadId!)}>
                    <Chat size={12} />{t('labib.tasks.openChat')}
                  </button>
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
                <button type="button" className="lb-tasks-link" onClick={() => bridge.openNote!(task.note!)}>
                  <NotesIcon size={12} />{t('labib.tasks.openNote')}
                </button>
              </div>
            ) : null}
          </div>
          <span className="lb-tasks-rowacts">
            {/* the state without the check's tick: To do, In progress or Done */}
            <kit.Tooltip label={t('labib.tasks.col.status')}>
              <span className="lb-tasks-actwrap"><StatusMenu task={task} kit={kit} className="lb-tasks-act" onPick={(status) => void moveTask(bridge, task.id, status, failed()).catch(() => undefined)} /></span>
            </kit.Tooltip>
            <kit.Tooltip label={t('labib.tasks.addSubtask')}>
              <button type="button" className="lb-tasks-act" aria-label={t('labib.tasks.addSubtask')} onClick={() => onAddSub(task)}><Plus size={14} /></button>
            </kit.Tooltip>
            {people && (!task.owner || task.owner === people.me) ? (
              <kit.Tooltip label={t(task.shared ? 'labib.tasks.unshare' : 'labib.tasks.share')}>
                <button type="button" className="lb-tasks-act" aria-pressed={task.shared} aria-label={t(task.shared ? 'labib.tasks.unshare' : 'labib.tasks.share')} onClick={() => change({ shared: !task.shared })}><Users size={14} /></button>
              </kit.Tooltip>
            ) : null}
            <kit.Tooltip label={t('labib.tasks.remove')}>
              <button
                type="button" className="lb-tasks-act" aria-label={t('labib.tasks.remove')}
                onClick={() => bridge.confirm({ title: t('labib.tasks.removeConfirm', { title: task.title }), body: t('labib.tasks.removeBody'), confirmLabel: t('labib.tasks.remove'), danger: true, onConfirm: () => removeTask(bridge, task.id, failed()) })}
              ><Trash size={14} /></button>
            </kit.Tooltip>
          </span>
        </div>
        <div role="cell" className="lb-tasks-cell">
          <AssigneeMenu task={task} bots={bots} kit={kit} team={people} onPick={(assignee) => change({ assignee })}>
            <Assignee task={task} bots={bots} team={people} />
          </AssigneeMenu>
        </div>
        <div role="cell" className="lb-tasks-cell">
          <PriorityMenu priority={task.priority} kit={kit} onPick={(priority) => change({ priority })}>
            {task.suggested.includes('priority') ? <span className="lb-tasks-ai" title={t('labib.tasks.suggested', { bot: captorName })}><Sparkles size={11} /></span> : null}
          </PriorityMenu>
        </div>
        <div role="cell" className="lb-tasks-cell">
          <DueField
            task={task} today={today} kit={kit} onChange={(p) => change(p)}
            suggestedBy={task.suggested.includes('due') ? <span className="lb-tasks-ai" title={t('labib.tasks.suggested', { bot: captorName })}><Sparkles size={11} /></span> : null}
          />
        </div>
        <div role="cell" className="lb-tasks-cell">
          <InlineText value={task.team ?? ''} placeholder={team} label={t('labib.tasks.col.team')} onSave={(v) => change({ team: v || null })} className="lb-tasks-team" />
        </div>
      </div>
      {!collapsed ? node.children.map((c) => <Row key={c.task.id} node={c} depth={depth + 1} bridge={bridge} kit={kit} bots={bots} teamName={teamName} today={today} onAddSub={onAddSub} drag={drag} />) : null}
    </>
  );
}

/** the "Add task" row: a button that turns into an input; Enter adds and stays for the next one */
function AddRow({ label, onAdd, depth = 0, startOpen = false, onClose }: { label: string; onAdd: (title: string) => Promise<unknown>; depth?: number; startOpen?: boolean; onClose?: () => void }) {
  const [open, setOpen] = useState(startOpen);
  const [draft, setDraft] = useState('');
  const close = () => { setOpen(false); setDraft(''); onClose?.(); };
  return (
    <div role="row" className="lb-tasks-row lb-tasks-addrow" style={{ ['--depth' as string]: depth }}>
      <div role="cell" className="lb-tasks-cell lb-tasks-name">
        <span className="lb-tasks-twist" aria-hidden />
        {open ? (
          <input
            autoFocus dir="auto" className="lb-tasks-input" aria-label={label} placeholder={t('labib.tasks.addPlaceholder')} value={draft} maxLength={300}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => { if (!draft.trim()) close(); }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') close();
              if (e.key === 'Enter' && draft.trim()) { const v = draft.trim(); setDraft(''); void onAdd(v); }
            }}
          />
        ) : (
          <button type="button" className="lb-tasks-add" onClick={() => setOpen(true)}>
            <Plus size={14} />{label}
          </button>
        )}
      </div>
    </div>
  );
}

export function TaskList({ bridge, kit }: { bridge: TasksBridge; kit: TasksKit }) {
  const items = useTasksUi((s) => s.items);
  const folded = useTasksUi((s) => s.folded);
  const today = useTasksUi((s) => s.today);
  const bots = bridge.useBots();
  const teamName = bridge.useTeamName() ?? t('labib.tasks.personal');
  const groups = useMemo(() => groupTasks(items), [items]);
  const [addingUnder, setAddingUnder] = useState<string | null>(null);
  const [over, setOver] = useState<TaskStatus | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const dragStatus = dragging ? items.find((x) => x.id === dragging)?.status : undefined;
  const drag: RowDrag = {
    dragging,
    start: (e, id) => {
      if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable="true"]')) {
        e.preventDefault();
        return;
      }
      e.stopPropagation(); // a subtask's row is dragged alone, not with its parent's
      e.dataTransfer.setData(TASK_DRAG_TYPE, id);
      e.dataTransfer.setData('text/plain', id);
      e.dataTransfer.effectAllowed = 'move';
      setDragging(id);
    },
    end: () => { setDragging(null); setOver(null); },
  };
  const dropOn = (status: TaskStatus) => ({
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(TASK_DRAG_TYPE)) return;
      if (dragStatus === status) { setOver((o) => (o === status ? null : o)); return; }
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      setOver(status);
    },
    onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((o) => (o === status ? null : o)); },
    onDrop: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(TASK_DRAG_TYPE)) return;
      e.preventDefault();
      setOver(null);
      setDragging(null);
      const task = items.find((x) => x.id === e.dataTransfer.getData(TASK_DRAG_TYPE));
      if (!task || task.status === status) return;
      setSaid(t('labib.tasks.movedTo', { title: task.title, status: t(`labib.tasks.status.${status}`) }));
      void dropTask(bridge, e.dataTransfer, status, failed());
    },
  });

  const rows = (nodes: TaskNode[], depth: number): ReactNode => nodes.map((n) => (
    <div key={n.task.id} role="rowgroup">
      <Row node={n} depth={depth} bridge={bridge} kit={kit} bots={bots} teamName={teamName} today={today} onAddSub={(p) => setAddingUnder(p.id)} drag={drag} />
      {addingUnder && (addingUnder === n.task.id || descends(n, addingUnder)) ? (
        <AddRow
          key={`sub-${addingUnder}`} startOpen depth={depth + 1 + depthOf(n, addingUnder)} label={t('labib.tasks.addSubtask')}
          onAdd={(title) => addTask(bridge, { title, parentId: addingUnder }, t('labib.tasks.failed'))}
          onClose={() => setAddingUnder(null)}
        />
      ) : null}
    </div>
  ));

  return (
    <div className="lb-tasks-table" role="table" aria-label={t('labib.tasks.title')}>
      <div role="row" className="lb-tasks-row lb-tasks-headrow">
        {(['name', 'assignee', 'priority', 'due', 'team'] as const).map((c) => <div key={c} role="columnheader" className="lb-tasks-cell">{t(`labib.tasks.col.${c}`)}</div>)}
      </div>
      {!items.length ? <p className="lb-tasks-empty">{t('labib.tasks.empty')}</p> : null}
      {STATUSES.map((status) => {
        const isFolded = folded.includes(status);
        const label = t(`labib.tasks.status.${status}`);
        return (
          <section key={status} className="lb-tasks-group" data-status={status} data-over={over === status ? '' : undefined} aria-label={label} {...dropOn(status)}>
            <div className="lb-tasks-grouphead">
              <button
                type="button" className="lb-tasks-twist" aria-expanded={!isFolded}
                aria-label={isFolded ? t('labib.tasks.unfold', { group: label }) : t('labib.tasks.fold', { group: label })}
                onClick={() => setTasksUi({ folded: isFolded ? folded.filter((x) => x !== status) : [...folded, status] })}
              >
                {isFolded ? <ChevronEnd size={14} /> : <ChevronDown size={14} />}
              </button>
              <StatusPill status={status} />
              <span className="lb-tasks-count">{countNodes(groups[status])}</span>
            </div>
            {!isFolded ? (
              <>
                {rows(groups[status], 0)}
                <AddRow label={t('labib.tasks.add')} onAdd={(title) => addTask(bridge, { title, status }, t('labib.tasks.failed'))} />
              </>
            ) : null}
          </section>
        );
      })}
      <p className="lb-tasks-sr" aria-live="polite">{said}</p>
    </div>
  );
}

const descends = (n: TaskNode, id: string): boolean => n.children.some((c) => c.task.id === id || descends(c, id));
const depthOf = (n: TaskNode, id: string): number => {
  if (n.task.id === id) return 0;
  for (const c of n.children) { const d = depthOf(c, id); if (d >= 0) return d + 1; }
  return -1;
};

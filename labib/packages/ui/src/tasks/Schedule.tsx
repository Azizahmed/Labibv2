/**
 * My tasks › Schedule: a month or a week of the tasks by their due day, the week from Sunday.
 *
 * - The month shows each day's tasks, the all-day ones first, then the timed ones in order with their time before the
 *   title. Dragging a task onto another day moves it there and keeps its time.
 * - The week has an "All day" row for the tasks with a day alone, under it the day's hours, where a timed task is a
 *   block from its time for its length (half an hour when it has none); tasks at the same time share the width. Dragging
 *   a task onto an hour gives it that day and time (to the quarter hour); onto "All day", the day alone.
 * - Dragging a task onto "No date" clears its date.
 *
 * A task in progress carries a clock before its title, and its state in the tooltip.
 *
 * The grid follows the reading direction, so in Arabic Sunday is on the right and the arrows point the other way.
 */
import { t, tn } from '@appubot/chat-core';
import { useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import type { Task, TaskPatch } from '@appubot/protocol';
import { heading } from '../kashida';
import { useLang } from '../lang';
import { TASK_DRAG_TYPE, changeTask, setTasksUi, useTasksUi, type TasksBridge } from './host';
import { ChevronEnd, ChevronStart, Clock } from './icons';
import { Segmented } from '../segmented';
import {
  HOUR_PX, clockStyle, dayNumber, durationWords, layoutDay, longDay, minutesOf, monthGrid, monthTitle, shiftAnchor, tasksByDay, timeAt, timeWords,
  weekDays, weekdayNames,
} from './model';

const DRAG_TYPE = TASK_DRAG_TYPE;
/** how many chips a month's day shows before "+n more" */
const MONTH_CHIPS = 3;
/** the hour the week opens scrolled to when nothing is earlier */
const WEEK_FROM_HOUR = 7;
/** where in the block the pointer took it, so a drop puts the block's top where the block's top is (px) */
let grabOffset = 0;

/** a task in progress says so on its chip or block: a clock before its title, and its state in the tooltip */
const started = (task: Task): boolean => task.status === 'in_progress';
const stateTip = (task: Task, text: string): string => (started(task) ? `${t('labib.tasks.status.in_progress')} · ${text}` : text);

function Chip({ task, onDragStart, withTime }: { task: Task; onDragStart: (e: DragEvent, id: string) => void; withTime?: boolean }) {
  const lang = useLang();
  const at = withTime && task.time ? timeWords(task.time, lang, clockStyle()) : '';
  return (
    <div
      className="lb-tasks-chip" draggable data-priority={task.priority} data-status={task.status} data-done={task.status === 'done' ? '' : undefined}
      data-pending={task.review === 'pending' ? '' : undefined} title={stateTip(task, at ? `${at} ${task.title}` : task.title)} onDragStart={(e) => onDragStart(e, task.id)}
    >
      {started(task) ? <span className="lb-tasks-stateicon" data-status="in_progress" role="img" aria-label={t('labib.tasks.status.in_progress')}><Clock size={11} /></span> : null}
      {at ? <bdi className="lb-tasks-chiptime">{at}</bdi> : null}
      <span dir="auto">{task.title}</span>
    </div>
  );
}

/** a timed task in the week's hours */
function Block({ task, top, height, lane, lanes, onDragStart }: { task: Task; top: number; height: number; lane: number; lanes: number; onDragStart: (e: DragEvent, id: string) => void }) {
  const lang = useLang();
  const clock = clockStyle();
  const from = timeWords(task.time!, lang, clock);
  const span = task.duration ? `${from} · ${durationWords(task.duration, lang)}` : from;
  // a short block has room for its title and when it starts, on one line
  const short = height < 34;
  return (
    <div
      className="lb-tasks-block" draggable data-priority={task.priority} data-status={task.status} data-done={task.status === 'done' ? '' : undefined}
      data-pending={task.review === 'pending' ? '' : undefined} data-short={short ? '' : undefined} title={stateTip(task, `${span} ${task.title}`)}
      style={{ top, height, insetInlineStart: `calc(${(lane / lanes) * 100}% + 2px)`, width: `calc(${100 / lanes}% - 4px)` }}
      onDragStart={(e) => { grabOffset = e.clientY - e.currentTarget.getBoundingClientRect().top; onDragStart(e, task.id); }}
    >
      <span className="lb-tasks-blockline">
        {started(task) ? <span className="lb-tasks-stateicon" data-status="in_progress" role="img" aria-label={t('labib.tasks.status.in_progress')}><Clock size={11} /></span> : null}
        <span dir="auto" className="lb-tasks-blocktitle">{task.title}</span>
      </span>
      <bdi className="lb-tasks-blocktime">{short ? from : span}</bdi>
    </div>
  );
}

export function Schedule({ bridge }: { bridge: TasksBridge }) {
  const lang = useLang();
  const items = useTasksUi((s) => s.items);
  const today = useTasksUi((s) => s.today);
  const { mode, anchor } = useTasksUi((s) => s.schedule);
  const [over, setOver] = useState<string | null>(null);
  const byDay = useMemo(() => tasksByDay(items), [items]);
  const undated = useMemo(() => items.filter((x) => !x.due && x.status !== 'done'), [items]);
  const weeks = mode === 'month' ? monthGrid(anchor) : [weekDays(anchor)];
  const month = anchor.slice(0, 7);
  const go = (patch: Partial<{ mode: 'month' | 'week'; anchor: string }>) => setTasksUi({ schedule: { mode, anchor, ...patch } });

  const onDragStart = (e: DragEvent, id: string) => {
    e.dataTransfer.setData(DRAG_TYPE, id);
    e.dataTransfer.setData('text/plain', id);
    e.dataTransfer.effectAllowed = 'move';
  };
  const move = (id: string, patch: TaskPatch) => {
    const task = items.find((x) => x.id === id);
    if (!task) return;
    const same = (Object.keys(patch) as (keyof TaskPatch)[]).every((k) => (patch[k] ?? undefined) === (task[k as keyof Task] ?? undefined));
    if (!same) void changeTask(bridge, id, patch, t('labib.tasks.failed')).catch(() => undefined);
  };
  /** a drop target; `patch` makes the change from where the task was let go */
  const dropOn = (key: string, patch: (e: DragEvent) => TaskPatch) => ({
    onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes(DRAG_TYPE)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOver(key); } },
    onDragLeave: () => setOver((o) => (o === key ? null : o)),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setOver(null);
      const id = e.dataTransfer.getData(DRAG_TYPE);
      if (id) move(id, patch(e));
      grabOffset = 0;
    },
  });

  return (
    <div className="lb-tasks-schedule">
      <div className="lb-tasks-caltool">
        <Segmented size="sm" label={t('labib.tasks.view.schedule')} value={mode} onChange={(m) => go({ mode: m })}
          items={(['month', 'week'] as const).map((m) => ({ id: m, label: t(`labib.tasks.${m}`) }))} />
        <button type="button" className="lb-tasks-calnav" aria-label={t('labib.tasks.prev')} onClick={() => go({ anchor: shiftAnchor(anchor, mode, -1) })}><ChevronStart size={16} /></button>
        <button type="button" className="lb-tasks-calnav" aria-label={t('labib.tasks.next')} onClick={() => go({ anchor: shiftAnchor(anchor, mode, 1) })}><ChevronEnd size={16} /></button>
        <button type="button" className="lb-tasks-today" onClick={() => go({ anchor: today })}>{t('labib.tasks.goToday')}</button>
        <h2 className="lb-tasks-caltitle lb-title" {...heading(monthTitle(mode === 'month' ? anchor : weeks[0]![3]!, lang))} />
        <span className="lb-tasks-hint">{mode === 'week' ? t('labib.tasks.dragHintWeek') : t('labib.tasks.dragHint')}</span>
      </div>
      {mode === 'week' ? (
        <WeekView days={weeks[0]!} byDay={byDay} today={today} over={over} dropOn={dropOn} onDragStart={onDragStart} />
      ) : (
        <div className="lb-tasks-cal" data-mode={mode} role="grid" aria-label={monthTitle(anchor, lang)}>
          <div className="lb-tasks-calhead" role="row">
            {weekdayNames(lang).map((d) => <div key={d} role="columnheader">{d}</div>)}
          </div>
          {weeks.map((week) => (
            <div key={week[0]} className="lb-tasks-week" role="row">
              {week.map((day) => {
                const list = byDay.get(day) ?? [];
                const shown = list.slice(0, MONTH_CHIPS);
                return (
                  <div
                    key={day} role="gridcell" className="lb-tasks-day" data-today={day === today ? '' : undefined}
                    data-outside={day.slice(0, 7) !== month ? '' : undefined} data-over={over === day ? '' : undefined}
                    aria-label={tn('labib.tasks.dayTasks', list.length, { date: longDay(day, lang) })} {...dropOn(day, () => ({ due: day }))}
                  >
                    <span className="lb-tasks-daynum">{dayNumber(day)}</span>
                    {shown.map((x) => <Chip key={x.id} task={x} onDragStart={onDragStart} withTime />)}
                    {list.length > shown.length ? (
                      <button type="button" className="lb-tasks-moreday" onClick={() => go({ mode: 'week', anchor: day })}>{t('labib.tasks.moreOnDay', { count: list.length - shown.length })}</button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
      <div className="lb-tasks-undated" data-over={over === 'none' ? '' : undefined} {...dropOn('none', () => ({ due: null }))} aria-label={t('labib.tasks.undated')}>
        <h3 className="lb-title" {...heading(t('labib.tasks.undated'))} />
        {undated.length ? (
          <div className="lb-tasks-undatedlist">{undated.map((x) => <Chip key={x.id} task={x} onDragStart={onDragStart} />)}</div>
        ) : <p className="lb-tasks-muted">{t('labib.tasks.undatedHint')}</p>}
      </div>
    </div>
  );
}

type DropOn = (key: string, patch: (e: DragEvent) => TaskPatch) => Record<string, unknown>;

/** the week: the days' heads, the "All day" row, and the hours with the timed tasks at theirs */
function WeekView({ days, byDay, today, over, dropOn, onDragStart }: {
  days: string[]; byDay: Map<string, Task[]>; today: string; over: string | null; dropOn: DropOn; onDragStart: (e: DragEvent, id: string) => void;
}) {
  const lang = useLang();
  const clock = clockStyle();
  const scroller = useRef<HTMLDivElement>(null);
  const names = weekdayNames(lang);
  const hours = Array.from({ length: 24 }, (_, h) => h);
  // the week opens on its earliest task, or on the working morning
  const first = Math.min(WEEK_FROM_HOUR, ...days.flatMap((d) => (byDay.get(d) ?? []).filter((x) => x.time).map((x) => Math.floor(minutesOf(x.time!) / 60))));
  useLayoutEffect(() => { if (scroller.current) scroller.current.scrollTop = Math.max(0, first * HOUR_PX - 8); }, [days[0]]);
  const now = new Date();
  const nowTop = ((now.getHours() * 60 + now.getMinutes()) / 60) * HOUR_PX;

  return (
    <div className="lb-tasks-wk" role="grid" aria-label={monthTitle(days[3]!, lang)}>
      <div ref={scroller} className="lb-tasks-wkscroll">
      {/* the heads and the all-day row stay on top while the hours scroll, in the same columns */}
      <div className="lb-tasks-wksticky">
      <div className="lb-tasks-wkhead" role="row">
        <span className="lb-tasks-wkgutter" aria-hidden />
        {days.map((day, i) => (
          <div key={day} role="columnheader" className="lb-tasks-wkday" data-today={day === today ? '' : undefined} aria-label={longDay(day, lang)}>
            <span className="lb-tasks-wkname">{names[i]}</span>
            <span className="lb-tasks-daynum">{dayNumber(day)}</span>
          </div>
        ))}
      </div>
      <div className="lb-tasks-wkall" role="row">
        <span className="lb-tasks-wkgutter lb-tasks-wkalllabel">{t('labib.tasks.allDay')}</span>
        {days.map((day) => {
          const list = (byDay.get(day) ?? []).filter((x) => !x.time);
          const key = `all:${day}`;
          return (
            <div key={day} role="gridcell" className="lb-tasks-wkallday" data-over={over === key ? '' : undefined} aria-label={`${longDay(day, lang)}, ${t('labib.tasks.allDay')}`} {...dropOn(key, () => ({ due: day, time: null }))}>
              {list.map((x) => <Chip key={x.id} task={x} onDragStart={onDragStart} />)}
            </div>
          );
        })}
      </div>
      </div>
        <div className="lb-tasks-wkgrid" style={{ height: 24 * HOUR_PX }}>
          <div className="lb-tasks-wkgutter lb-tasks-wkhours" aria-hidden>
            {hours.slice(1).map((h) => <span key={h} style={{ top: h * HOUR_PX }}><bdi>{timeWords(`${String(h).padStart(2, '0')}:00`, lang, clock)}</bdi></span>)}
          </div>
          {days.map((day) => {
            const placed = layoutDay(byDay.get(day) ?? []);
            const key = `hours:${day}`;
            return (
              <div
                key={day} role="gridcell" className="lb-tasks-wkcol" data-today={day === today ? '' : undefined} data-over={over === key ? '' : undefined}
                aria-label={tn('labib.tasks.dayTasks', placed.length, { date: longDay(day, lang) })}
                {...dropOn(key, (e) => {
                  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                  return { due: day, time: timeAt(e.clientY - r.top - grabOffset) };
                })}
              >
                {hours.map((h) => <span key={h} className="lb-tasks-wkline" style={{ top: h * HOUR_PX }} aria-hidden />)}
                {day === today ? <span className="lb-tasks-wknow" style={{ top: nowTop }} aria-hidden /> : null}
                {placed.map((p) => <Block key={p.task.id} {...p} onDragStart={onDragStart} />)}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

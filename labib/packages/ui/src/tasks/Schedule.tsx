/**
 * My tasks › Schedule: a month or a week of the tasks by their due day, the week from Sunday. Dragging a task onto
 * another day gives it that date; dragging one onto "No date" clears it. The grid follows the reading direction, so in
 * Arabic Sunday is on the right and the arrows point the other way.
 */
import { t, tn } from '@appubot/chat-core';
import { useMemo, useState, type DragEvent } from 'react';
import type { Task } from '@appubot/protocol';
import { useLang } from '../lang';
import { changeTask, setTasksUi, useTasksUi, type TasksBridge } from './host';
import { ChevronEnd, ChevronStart } from './icons';
import { dayNumber, longDay, monthGrid, monthTitle, shiftAnchor, tasksByDay, weekDays, weekdayNames } from './model';

const DRAG_TYPE = 'application/x-labib-task';
/** how many chips a month's day shows before "+n more" */
const MONTH_CHIPS = 3;

function Chip({ task, onDragStart }: { task: Task; onDragStart: (e: DragEvent, id: string) => void }) {
  return (
    <div
      className="lb-tasks-chip" draggable data-priority={task.priority} data-done={task.status === 'done' ? '' : undefined}
      data-pending={task.review === 'pending' ? '' : undefined} title={task.title} onDragStart={(e) => onDragStart(e, task.id)}
    >
      <span dir="auto">{task.title}</span>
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
  const dropOn = (due: string | null) => ({
    onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes(DRAG_TYPE)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOver(due ?? 'none'); } },
    onDragLeave: () => setOver((o) => (o === (due ?? 'none') ? null : o)),
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setOver(null);
      const id = e.dataTransfer.getData(DRAG_TYPE);
      const task = items.find((x) => x.id === id);
      if (task && task.due !== (due ?? undefined)) void changeTask(bridge, id, { due }, t('labib.tasks.failed')).catch(() => undefined);
    },
  });

  return (
    <div className="lb-tasks-schedule">
      <div className="lb-tasks-caltool">
        <div className="lb-tasks-seg" role="group" aria-label={t('labib.tasks.view.schedule')}>
          {(['month', 'week'] as const).map((m) => (
            <button key={m} type="button" aria-pressed={mode === m} onClick={() => go({ mode: m })}>{t(`labib.tasks.${m}`)}</button>
          ))}
        </div>
        <button type="button" className="lb-tasks-calnav" aria-label={t('labib.tasks.prev')} onClick={() => go({ anchor: shiftAnchor(anchor, mode, -1) })}><ChevronStart size={16} /></button>
        <button type="button" className="lb-tasks-calnav" aria-label={t('labib.tasks.next')} onClick={() => go({ anchor: shiftAnchor(anchor, mode, 1) })}><ChevronEnd size={16} /></button>
        <button type="button" className="lb-tasks-today" onClick={() => go({ anchor: today })}>{t('labib.tasks.goToday')}</button>
        <h2 className="lb-tasks-caltitle">{monthTitle(mode === 'month' ? anchor : weeks[0]![3]!, lang)}</h2>
        <span className="lb-tasks-hint">{t('labib.tasks.dragHint')}</span>
      </div>
      <div className="lb-tasks-cal" data-mode={mode} role="grid" aria-label={monthTitle(anchor, lang)}>
        <div className="lb-tasks-calhead" role="row">
          {weekdayNames(lang).map((d) => <div key={d} role="columnheader">{d}</div>)}
        </div>
        {weeks.map((week) => (
          <div key={week[0]} className="lb-tasks-week" role="row">
            {week.map((day) => {
              const list = byDay.get(day) ?? [];
              const shown = mode === 'month' ? list.slice(0, MONTH_CHIPS) : list;
              return (
                <div
                  key={day} role="gridcell" className="lb-tasks-day" data-today={day === today ? '' : undefined}
                  data-outside={mode === 'month' && day.slice(0, 7) !== month ? '' : undefined} data-over={over === day ? '' : undefined}
                  aria-label={tn('labib.tasks.dayTasks', list.length, { date: longDay(day, lang) })} {...dropOn(day)}
                >
                  <span className="lb-tasks-daynum">{dayNumber(day)}</span>
                  {shown.map((x) => <Chip key={x.id} task={x} onDragStart={onDragStart} />)}
                  {list.length > shown.length ? (
                    <button type="button" className="lb-tasks-moreday" onClick={() => go({ mode: 'week', anchor: day })}>{t('labib.tasks.moreOnDay', { count: list.length - shown.length })}</button>
                  ) : null}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div className="lb-tasks-undated" data-over={over === 'none' ? '' : undefined} {...dropOn(null)} aria-label={t('labib.tasks.undated')}>
        <h3>{t('labib.tasks.undated')}</h3>
        {undated.length ? (
          <div className="lb-tasks-undatedlist">{undated.map((x) => <Chip key={x.id} task={x} onDragStart={onDragStart} />)}</div>
        ) : <p className="lb-tasks-muted">{t('labib.tasks.undatedHint')}</p>}
      </div>
    </div>
  );
}

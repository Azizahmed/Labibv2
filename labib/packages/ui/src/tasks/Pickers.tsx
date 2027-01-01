/**
 * My tasks' pickers, in Labib's own look (the owner's finding #69): the due day and time (a month grid beside a list of
 * times, and a meeting's length), the priority (a menu with the flags' colours), the assignee, and calendar sync. Drawn
 * with the app's popover and menu (`TasksKit`), so the fonts, colours, corners and shadows are every other picker's, in
 * light and dark. In Arabic they open toward the reading side, the grid runs from the right, and the arrow keys follow.
 */
import { personName, type TaskTeam } from './people';
import { t } from '@appubot/chat-core';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Bot, Task, TaskPriority, TaskStatus } from '@appubot/protocol';
import { BotAvatar } from '../BotAvatar';
import { useLang } from '../lang';
import { setTaskSync, useTasksUi, type TasksBridge, type TasksKit } from './host';
import { CalendarIcon, Check, ChevronEnd, ChevronStart, CircleCheck, CircleDashed, Clock, Flag, RefreshCw, User } from './icons';
import { Segmented } from '../segmented';
import {
  DURATIONS, PRIORITIES, STATUSES, clockStyle, dayNumber, dueLabel, durationWords, longDay, monthGrid, monthTitle, moveDay, shiftAnchor, timeChoices,
  timeWords, weekdayNames,
} from './model';

/** the side the pickers open toward: the reading side (the app's popover counts `start` as the trigger's left edge) */
const alignFor = (lang: 'en' | 'ar'): 'start' | 'end' => (lang === 'ar' ? 'end' : 'start');

const dueWordsOf = () => ({ today: t('labib.tasks.today'), tomorrow: t('labib.tasks.tomorrow'), yesterday: t('labib.tasks.yesterday') });

/** what the date and time picker changes */
export type DuePatch = { due?: string | null; time?: string | null; duration?: number | null };

/**
 * The date and time panel: the month's grid (Sunday first, as in Saudi Arabia), a list of times with "All day" first,
 * and a meeting's lengths once it has a time. Each pick is kept at once. Keys: arrows move a day or a week (following
 * the reading direction), Page Up and Page Down a month, Home and End the week's ends, Enter or Space picks.
 */
export function DateTimePanel({ due, time, duration, today, onChange, onDone }: {
  due?: string | undefined; time?: string | undefined; duration?: number | undefined; today: string; onChange: (p: DuePatch) => void; onDone: () => void;
}) {
  const lang = useLang();
  const rtl = lang === 'ar';
  const clock = clockStyle();
  const [focus, setFocus] = useState(due ?? today);
  const [anchor, setAnchor] = useState(due ?? today);
  const grid = useRef<HTMLDivElement>(null);
  const times = useRef<HTMLDivElement>(null);
  const month = anchor.slice(0, 7);
  const weeks = useMemo(() => monthGrid(anchor), [anchor]);
  const keyFocus = useRef(false);

  // the focused day takes the keyboard focus after a key moved it (not on a click, not on opening)
  useEffect(() => {
    if (!keyFocus.current) return;
    keyFocus.current = false;
    grid.current?.querySelector<HTMLElement>(`[data-day="${focus}"]`)?.focus();
  }, [focus, anchor]);
  // the list opens on the task's time, or on the working morning
  useLayoutEffect(() => {
    const el = times.current?.querySelector<HTMLElement>(`[data-time="${time ?? '09:00'}"]`);
    if (el && times.current) times.current.scrollTop = el.offsetTop - times.current.clientHeight / 2 + el.clientHeight / 2;
  }, []);

  const onGridKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onChange({ due: focus }); return; }
    const to = moveDay(focus, e.key, rtl);
    if (!to) return;
    e.preventDefault();
    keyFocus.current = true;
    setFocus(to);
    if (to.slice(0, 7) !== month) setAnchor(to);
  };
  const onTimesKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const list = Array.from(times.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? []);
    const at = list.indexOf(document.activeElement as HTMLElement);
    const to = e.key === 'ArrowDown' ? at + 1 : e.key === 'ArrowUp' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    list[Math.min(Math.max(to, 0), list.length - 1)]?.focus();
  };
  const pickTime = (v: string | null) => onChange(v === null ? { time: null } : { time: v, ...(due ? {} : { due: focus }) });

  return (
    <div className="lb-dtp" dir={rtl ? 'rtl' : 'ltr'}>
      <div className="lb-dtp-main">
        <div className="lb-dtp-cal">
          <div className="lb-dtp-head">
            <span className="lb-dtp-title" aria-live="polite">{monthTitle(anchor, lang)}</span>
            <button type="button" className="lb-dtp-nav" aria-label={t('labib.tasks.prevMonth')} onClick={() => setAnchor(shiftAnchor(anchor, 'month', -1))}><ChevronStart size={16} /></button>
            <button type="button" className="lb-dtp-nav" aria-label={t('labib.tasks.nextMonth')} onClick={() => setAnchor(shiftAnchor(anchor, 'month', 1))}><ChevronEnd size={16} /></button>
          </div>
          <div ref={grid} role="grid" aria-label={monthTitle(anchor, lang)} className="lb-dtp-grid" onKeyDown={onGridKey}>
            <div role="row" className="lb-dtp-row">
              {weekdayNames(lang, rtl ? 'narrow' : 'short').map((d, i) => <span key={i} role="columnheader" className="lb-dtp-wd">{d}</span>)}
            </div>
            {weeks.map((week) => (
              <div key={week[0]} role="row" className="lb-dtp-row">
                {week.map((day) => (
                  <button
                    key={day} type="button" role="gridcell" data-day={day} className="lb-dtp-day"
                    tabIndex={day === focus ? 0 : -1} aria-selected={day === due} aria-label={longDay(day, lang)}
                    data-today={day === today ? '' : undefined} data-outside={day.slice(0, 7) !== month ? '' : undefined}
                    onClick={() => { setFocus(day); onChange({ due: day }); }}
                  >
                    {dayNumber(day)}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
        <div className="lb-dtp-side">
          <span className="lb-dtp-label" id="lb-dtp-times">{t('labib.tasks.time')}</span>
          <div ref={times} role="listbox" aria-labelledby="lb-dtp-times" className="lb-dtp-times" onKeyDown={onTimesKey}>
            <button type="button" role="option" aria-selected={!time} tabIndex={time ? -1 : 0} data-time="" className="lb-dtp-time" onClick={() => pickTime(null)}>
              {t('labib.tasks.allDay')}
            </button>
            {timeChoices(time).map((v) => (
              <button key={v} type="button" role="option" aria-selected={v === time} tabIndex={v === time ? 0 : -1} data-time={v} className="lb-dtp-time" onClick={() => pickTime(v)}>
                <bdi>{timeWords(v, lang, clock)}</bdi>
              </button>
            ))}
          </div>
        </div>
      </div>
      {time ? (
        <div className="lb-dtp-len">
          <span className="lb-dtp-label" aria-hidden>{t('labib.tasks.length')}</span>
          {/* the lengths in the app's one bar (../segmented, wave 4) */}
          <Segmented size="sm" label={t('labib.tasks.length')} value={duration ? String(duration) : 'none'} onChange={(id) => onChange({ duration: id === 'none' ? null : Number(id) })}
            items={[{ id: 'none', label: t('labib.tasks.noLength') }, ...DURATIONS.map((m) => ({ id: String(m), label: durationWords(m, lang) }))]} />
        </div>
      ) : null}
      <div className="lb-dtp-foot">
        <button type="button" className="lb-dtp-link" onClick={() => onChange({ due: null })} disabled={!due}>{t('labib.tasks.clearDue')}</button>
        <button type="button" className="lb-dtp-link" onClick={() => { setFocus(today); setAnchor(today); onChange({ due: today }); }}>{t('labib.tasks.today')}</button>
        <button type="button" className="lb-dtp-done" onClick={onDone}>{t('labib.tasks.done')}</button>
      </div>
    </div>
  );
}

/** the Due cell: the day and time in words, opening the date and time panel */
export function DueField({ task, today, kit, onChange, suggestedBy }: {
  task: Pick<Task, 'due' | 'time' | 'duration' | 'status'>; today: string; kit: TasksKit; onChange: (p: DuePatch) => void; suggestedBy?: ReactNode;
}) {
  const lang = useLang();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const label = task.due ? dueLabel(task, today, lang, dueWordsOf(), clockStyle()) : '';
  const overdue = task.status !== 'done' && !!task.due && task.due < today;
  return (
    <span ref={anchor} className="lb-tasks-picker">
      <button
        type="button" className="lb-tasks-due" data-overdue={overdue ? '' : undefined} aria-haspopup="dialog" aria-expanded={open}
        aria-label={`${t('labib.tasks.col.due')}: ${label || t('labib.tasks.noDue')}`} onClick={() => setOpen((o) => !o)}
      >
        {label ? <bdi>{label}</bdi> : <span className="lb-tasks-muted">{t('labib.tasks.noDue')}</span>}
        {suggestedBy}
      </button>
      <kit.Popover open={open} onClose={() => setOpen(false)} anchor={anchor} align={alignFor(lang)} label={t('labib.tasks.col.due')} className="lb-dtp-pop">
        <DateTimePanel due={task.due} time={task.time} duration={task.duration} today={today} onChange={onChange} onDone={() => setOpen(false)} />
      </kit.Popover>
    </span>
  );
}

/** a state's own mark: a dashed ring (To do), a clock (In progress), a ticked ring (Done), in the state's colour */
export function StatusIcon({ status, size = 15 }: { status: TaskStatus; size?: number }) {
  const Icon = status === 'done' ? CircleCheck : status === 'in_progress' ? Clock : CircleDashed;
  return <span className="lb-tasks-stateicon" data-status={status}><Icon size={size} /></span>;
}

/**
 * The status menu: To do, In progress or Done, the current one marked. The way to move a task without dragging it (a
 * keyboard, a screen reader): the app's menu opens with Enter or Space and the arrow keys pick.
 */
export function StatusMenu({ task, kit, onPick, children, className }: { task: Task; kit: TasksKit; onPick: (s: TaskStatus) => void; children?: ReactNode; className?: string }) {
  const lang = useLang();
  return (
    <kit.Menu
      align={alignFor(lang)} className="lb-tasks-menu" anchorClassName="lb-tasks-menuanchor"
      trigger={(props) => (
        <button
          type="button" className={`lb-tasks-pickbtn lb-tasks-statusbtn ${className ?? ''}`} data-status={task.status}
          aria-label={t('labib.tasks.setStatus', { title: task.title, status: t(`labib.tasks.status.${task.status}`) })} {...props}
        >
          {children ?? <StatusIcon status={task.status} />}
        </button>
      )}
      items={STATUSES.map((st) => ({
        label: t(`labib.tasks.status.${st}`),
        leading: <StatusIcon status={st} />,
        current: st === task.status,
        hint: st === task.status ? <Check size={14} /> : undefined,
        onSelect: () => { if (st !== task.status) onPick(st); },
      }))}
    />
  );
}

export function PriorityFlag({ priority }: { priority: TaskPriority }) {
  return (
    <span className="lb-tasks-priority" data-priority={priority}>
      <Flag size={14} />
      <span>{t(`labib.tasks.priority.${priority}`)}</span>
    </span>
  );
}

/** the Priority cell: the flag, opening a menu of the four with their colours, the current one ticked */
export function PriorityMenu({ priority, kit, onPick, children }: { priority: TaskPriority; kit: TasksKit; onPick: (p: TaskPriority) => void; children?: ReactNode }) {
  const lang = useLang();
  return (
    <kit.Menu
      align={alignFor(lang)} className="lb-tasks-menu" anchorClassName="lb-tasks-menuanchor"
      trigger={(props) => (
        <button type="button" className="lb-tasks-picker lb-tasks-pickbtn" aria-label={`${t('labib.tasks.col.priority')}: ${t(`labib.tasks.priority.${priority}`)}`} {...props}>
          <PriorityFlag priority={priority} />{children}
        </button>
      )}
      items={PRIORITIES.map((p) => ({
        label: t(`labib.tasks.priority.${p}`),
        leading: <span className="lb-tasks-priority" data-priority={p}><Flag size={15} /></span>,
        current: p === priority,
        hint: p === priority ? <Check size={14} /> : undefined,
        onSelect: () => { if (p !== priority) onPick(p); },
      }))}
    />
  );
}

/** the Assignee cell: who it is for, opening a menu of the person and the bots */
export function AssigneeMenu({ task, bots, kit, team = null, onPick, children }: { task: Task; bots: readonly Bot[]; kit: TasksKit; team?: TaskTeam; onPick: (who: Task['assignee']) => void; children: ReactNode }) {
  const lang = useLang();
  const person = task.assignee.kind === 'person' ? task.assignee : { kind: 'person' as const };
  const mine = task.assignee.kind === 'person';
  // on a team's computer, everyone on the team by name, the person at this window first
  const people = team ? [...team.people].sort((a, b) => Number(b.id === team.me) - Number(a.id === team.me)) : [];
  return (
    <kit.Menu
      align={alignFor(lang)} className="lb-tasks-menu" anchorClassName="lb-tasks-menuanchor"
      trigger={(props) => (
        <button type="button" className="lb-tasks-picker lb-tasks-pickbtn" aria-label={t('labib.tasks.col.assignee')} {...props}>{children}</button>
      )}
      items={[
        ...people.map((p) => {
          const on = mine && task.assignee.id === p.id;
          return {
            label: personName(p.id, team),
            leading: <span className="lb-tasks-person lb-tasks-person-sm"><User size={12} /></span>,
            current: on,
            hint: on ? <Check size={14} /> : undefined,
            onSelect: () => { if (!on) onPick({ kind: 'person', id: p.id }); },
          };
        }),
        ...(people.length ? [] : [{
          label: person.id ? t('labib.tasks.member') : t('labib.tasks.me'),
          leading: <span className="lb-tasks-person lb-tasks-person-sm"><User size={12} /></span>,
          current: mine,
          hint: mine ? <Check size={14} /> : undefined,
          onSelect: () => { if (!mine) onPick({ kind: 'person', ...(person.id ? { id: person.id } : {}) }); },
        }]),
        ...bots.map((b) => {
          const on = task.assignee.kind === 'bot' && task.assignee.id === b.id;
          return {
            label: b.name,
            leading: <BotAvatar bot={b} size={20} still />,
            current: on,
            hint: on ? <Check size={14} /> : undefined,
            onSelect: () => { if (!on) onPick({ kind: 'bot', id: b.id }); },
          };
        }),
      ]}
    />
  );
}

/**
 * Calendar sync, beside the view tabs (only the person sees it): off, or on to one of the calendars they connected in
 * Apps. With none connected it says where to connect one.
 */
export function SyncButton({ bridge, kit }: { bridge: TasksBridge; kit: TasksKit }) {
  const lang = useLang();
  const sync = useTasksUi((s) => s.sync);
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  if (!sync) return null;
  const on = sync.apps.find((a) => a.slug === sync.app);
  const failed = t('labib.tasks.sync.failed');
  return (
    <span ref={anchor} className="lb-tasks-syncanchor">
      <button type="button" className="lb-tasks-sync" data-on={on ? '' : undefined} data-error={sync.error ? '' : undefined} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <RefreshCw size={14} />
        <span>{on ? t('labib.tasks.sync.onTo', { app: on.name }) : t('labib.tasks.sync.off')}</span>
      </button>
      <kit.Popover open={open} onClose={() => setOpen(false)} anchor={anchor} align={lang === 'ar' ? 'start' : 'end'} label={t('labib.tasks.sync.title')} className="lb-sync-pop">
        <div className="lb-sync" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
          <div className="lb-sync-title"><CalendarIcon size={15} />{t('labib.tasks.sync.title')}</div>
          <p className="lb-sync-text">{t('labib.tasks.sync.explain')}</p>
          {sync.apps.length ? (
            <div className="lb-sync-apps" role="radiogroup" aria-label={t('labib.tasks.sync.title')}>
              <button type="button" role="radio" aria-checked={!sync.app} className="lb-sync-app" onClick={() => void setTaskSync(bridge, null, failed)}>
                <span className="lb-sync-dot" aria-hidden />{t('labib.tasks.sync.offChoice')}
              </button>
              {sync.apps.map((a) => (
                <button key={a.slug} type="button" role="radio" aria-checked={sync.app === a.slug} className="lb-sync-app" onClick={() => void setTaskSync(bridge, a.slug, failed)}>
                  <span className="lb-sync-dot" aria-hidden /><bdi>{a.name}</bdi>
                </button>
              ))}
            </div>
          ) : (
            <div className="lb-sync-none">
              <p className="lb-sync-text">{t('labib.tasks.sync.none')}</p>
              {bridge.openApps ? <button type="button" className="lb-dtp-done" onClick={() => { setOpen(false); bridge.openApps!(); }}>{t('labib.tasks.sync.openApps')}</button> : null}
            </div>
          )}
          {sync.app && sync.error ? <p className="lb-sync-error" role="alert">{t('labib.tasks.sync.error')}</p> : null}
          <p className="lb-sync-note">{t('labib.tasks.sync.oneWay')}</p>
        </div>
      </kit.Popover>
    </span>
  );
}

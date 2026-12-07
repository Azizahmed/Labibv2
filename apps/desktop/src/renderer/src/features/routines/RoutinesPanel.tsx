import { useEffect, useMemo, useState } from 'react';
import type { Routine } from '@appubot/protocol';
import { Bell, CalendarClock, MessageSquare, MoreHorizontal, Pencil, Play, Plus, Trash2 } from '../../components/ui/icons';
import { Button, EmptyState, Icon, Menu, Spinner, Switch, cn } from '../../components/ui';
import { PanelHeader, ROW_HOVER } from '../../components/layout/PanelChrome';
import { call, confirm, openThread } from '../../lib/actions';
import { optimisticCall } from '../../lib/optimistic';
// LABIB: the tab in the interface's language (labib.ft.rt.*): the schedule, the row's line and the empty state
import { t } from '../../lib/i18n';
import { cronWords, routineExamples, routineLineWords } from './routineWords';
import { useNow } from '../../lib/hooks';
import { byId, pushToast, selectSelectedBot, setState, ui, upsertBy, useStore } from '../../lib/store';
import { activeComputer } from '../../lib/gateway';
import { remember } from '../../lib/remembered';

// LABIB: the examples are routineWords' `routineExamples()`, in the interface's language

export async function runRoutineNow(r: Routine): Promise<void> {
  // LABIB: in the interface's language
  const thread = await call('routines.runNow', { id: r.id }, { errorTitle: t('labib.ft.rt.runFailed') });
  if (!thread) return;
  setState((s) => ({ threads: upsertBy(s.threads, thread, byId) }));
  pushToast({ title: t('labib.ft.rt.running', { name: r.name }), level: 'info', threadId: thread.id }); // LABIB: Labib's words through t()/lo(), in Arabic too
  await openThread(thread.id);
}

// LABIB: exported for the Routines page in the main area (wave 3 #5)
export function RoutineRow({ r, now }: { r: Routine; now: number }) {
  const toggle = (enabled: boolean) => {
    void optimisticCall('routines.update', { id: r.id, patch: { enabled } }, [{ kind: 'patch', coll: 'routines', id: r.id, fields: { enabled } }], {
      errorTitle: t('labib.ft.rt.updateFailed') /* LABIB: Arabic */, answered: (x) => ({ coll: 'routines', entity: x }),
    });
  };

  // LABIB: in the interface's language
  const remove = () =>
    confirm({
      title: t('labib.ft.rt.deleteTitle', { name: r.name }),
      body: t('labib.ft.rt.deleteBody'),
      confirmLabel: t('labib.ft.rt.deleteConfirm'),
      danger: true,
      onConfirm: () => {
        // LABIB: Labib's words through t()/lo(), in Arabic too
        void optimisticCall('routines.delete', { id: r.id }, [{ kind: 'remove', coll: 'routines', id: r.id }], { errorTitle: t('labib.ft.rt.deleteFailed') });
      },
    });

  // LABIB: the row's line ("Next in 5m · Last 2h ago · Notifies you") is routineWords' `routineLineWords`

  return (
    <div className={cn('group/row flex items-start gap-2.5 rounded-row px-2 py-2', ROW_HOVER)}>
      <button
        type="button"
        onClick={() => ui.openModal({ kind: 'routine', routineId: r.id })}
        /* LABIB: the row reads from the start side */
        className="flex min-w-0 flex-1 items-start gap-2.5 rounded-row text-start outline-none focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]"
      >
        <span className={cn('ab-pill mt-px flex size-7 shrink-0 items-center justify-center rounded-[8px]', r.enabled ? 'bg-surface-2 text-fg-2' : 'bg-surface-2 text-muted')}>
          <Icon icon={r.deliverTo === 'notify' ? Bell : CalendarClock} size={15} />
        </span>
        <span className={cn('min-w-0 flex-1', !r.enabled && 'opacity-60')}>
          {/* LABIB: the name starts where the row reads (Chromium reads match-parent only with its prefix; wave 3, #5) */}
          <span dir="auto" className="block truncate text-copy font-medium text-fg [text-align:-webkit-match-parent]">{r.name}</span>
          {/* LABIB: the schedule and the line in the interface's language, logical alignment */}
          <span className="block truncate text-note text-fg-2">{cronWords(r.schedule)}</span>
          <span className="mt-0.5 block truncate text-note text-muted">
            {routineLineWords(r, now)}
          </span>
        </span>
      </button>
      <div className="flex shrink-0 items-center gap-0.5 pt-0.5">
        {/* LABIB: Arabic labels, logical margin */}
        <Switch checked={r.enabled} onChange={(v) => toggle(v)} label={t(r.enabled ? 'labib.ft.rt.pause' : 'labib.ft.rt.resume', { name: r.name })} />
        <Menu
          trigger={(p) => (
            <Button
              /* LABIB: Labib's words through t()/lo(), in Arabic too */
              variant="ghost" size="icon-xs" icon={MoreHorizontal} aria-label={t('labib.ft.rt.options', { name: r.name })} aria-haspopup="menu"
              aria-expanded={p['aria-expanded']} onClick={p.onClick} className="ms-1"
            />
          )}
          items={[
            { label: t('labib.ft.rt.runNow'), icon: Play, onSelect: () => void runRoutineNow(r) },
            { label: t('labib.ft.rt.edit'), icon: Pencil, onSelect: () => ui.openModal({ kind: 'routine', routineId: r.id }) },
            ...(r.lastThreadId ? [{ label: t('labib.ft.rt.openInChat'), icon: MessageSquare, onSelect: () => void openThread(r.lastThreadId!) }] : []),
            // LABIB: Labib's words through t()/lo(), in Arabic too
            'separator',
            { label: t('labib.ft.rt.delete'), icon: Trash2, danger: true, onSelect: remove },
          ]}
        />
      </div>
    </div>
  );
}

/**
 * LABIB: reads every routine on the computer on screen into the store (the panel and the Routines page, wave 3 #5);
 * `busy` follows the read. Returns the cleanup that drops a late answer.
 */
export function readRoutines(busy: (on: boolean) => void): () => void {
  let alive = true;
  busy(true);
  const from = activeComputer();
  void call('routines.list', {}, { errorTitle: t('labib.ft.rt.loadFailed') /* LABIB: Arabic */ }).then((list) => {
    if (!alive) return;
    busy(false);
    if (list) { setState({ routines: list }); remember('loaded:routines', true, from); }
  });
  return () => { alive = false; };
}

/** Scheduled prompts for the selected bot. */
export function RoutinesPanel() {
  const bot = useStore(selectSelectedBot);
  const all = useStore((s) => s.routines);
  const [loading, setLoading] = useState(false);
  const now = useNow(30_000);
  // read on this computer before: the kept list shows at once, and an empty one says so rather than spinning
  const readBefore = useStore((s) => !!s.remembered['loaded:routines']);

  useEffect(() => readRoutines(setLoading), []); // LABIB: shared with the Routines page

  const routines = useMemo(
    () => all.filter((r) => r.botId === bot?.id).sort((a, b) => Number(b.enabled) - Number(a.enabled) || (a.nextRunAt ?? Infinity) - (b.nextRunAt ?? Infinity)),
    [all, bot?.id],
  );

  if (!bot) {
    return (
      <div className="flex h-full flex-col">
        {/* LABIB: Arabic */}
        <EmptyState icon={CalendarClock} title={t('labib.ft.rt.noBot')} body={t('labib.ft.rt.noBotBody')} className="flex-1" />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <PanelHeader
        actions={routines.length > 0 ? <Button variant="secondary" size="sm" icon={Plus} onClick={() => ui.openModal({ kind: 'routine' })}>{t('labib.ft.rt.new') /* LABIB: Arabic */}</Button> : null}
      />
      <div className="flex-1 overflow-y-auto px-2.5 pb-4">
        {routines.length === 0 ? (
          loading && !readBefore ? (
            <div className="flex justify-center py-10 text-muted"><Spinner size={18} /></div>
          ) : (
            // LABIB: the empty state in the interface's language, logical alignment
            <EmptyState
              icon={CalendarClock}
              title={t('labib.ft.rt.none')}
              body={
                <div className="flex flex-col gap-3">
                  {/* LABIB: Labib's words through t()/lo(), in Arabic too */}
                  <span>{t('labib.ft.rt.noneBody')}</span>
                  <ul className="flex flex-col gap-1 text-start">
                    {routineExamples().map((ex) => (
                      <li key={ex} className="rounded-card px-3 py-2 text-note text-fg-2 shadow-[inset_0_0_0_.5px_var(--ab-hairline)]">{ex}</li>
                    ))}
                  </ul>
                </div>
              }
              action={<Button size="sm" variant="primary" icon={Plus} onClick={() => ui.openModal({ kind: 'routine' })}>{t('labib.ft.rt.newRoutine') /* LABIB: Arabic */}</Button>}
            />
          )
        ) : (
          <ul className="flex flex-col gap-px">
            {routines.map((r) => (
              <li key={r.id}><RoutineRow r={r} now={now} /></li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

// LABIB: the whole file is Labib's (wave 3, #5). The Routines page in the main area, opened from its own entry on the
// rail: every agent's routines on the computer on screen, under each agent's name, with its own New routine; the same
// rows as an agent's Routines tab (RoutinesPanel's `RoutineRow`). A strip at the top drags the window, ✕ goes back to
// the chat.
import { useEffect, useMemo, useState } from 'react';
import { CloseButton } from '@labib/ui/CloseButton';
import { CalendarClock, Plus } from '../../components/ui/icons';
import { BotAvatar, Button, EmptyState, Menu, Spinner } from '../../components/ui';
import { useNow } from '../../lib/hooks';
import { t, useT } from '../../lib/i18n';
import { ui, useStore } from '../../lib/store';
import { SettingsZap } from '../settings/settingsIcons';
import { RoutineRow, readRoutines } from './RoutinesPanel';
import { routineExamples } from './routineWords';
import { closeRoutines } from './routinesPage';

/** the agents with their routines, in the roster's order; an agent with none is left out */
export function routinesByAgent<B extends { id: string }, R extends { botId: string; enabled: boolean; nextRunAt?: number | null }>(bots: readonly B[], routines: readonly R[]): { bot: B; routines: R[] }[] {
  return bots
    .map((bot) => ({
      bot,
      routines: routines.filter((r) => r.botId === bot.id).sort((a, b) => Number(b.enabled) - Number(a.enabled) || (a.nextRunAt ?? Infinity) - (b.nextRunAt ?? Infinity)),
    }))
    .filter((x) => x.routines.length > 0);
}

export function RoutinesPage() {
  useT(); // drawn again when the language changes
  const bots = useStore((s) => s.bots);
  const all = useStore((s) => s.routines);
  const selected = useStore((s) => s.selectedBotId);
  const readBefore = useStore((s) => !!s.remembered['loaded:routines']);
  const [loading, setLoading] = useState(false);
  const now = useNow(30_000);
  useEffect(() => readRoutines(setLoading), []);
  const groups = useMemo(() => routinesByAgent(bots, all), [bots, all]);
  // a first routine goes to the agent on screen, else the first one
  const first = bots.find((b) => b.id === selected) ?? bots[0];

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-routines-page>
      <header className="drag flex shrink-0 items-center gap-3 border-b border-[var(--ab-border-subtle,var(--ab-border))] px-6 pt-[18px] pb-4 pe-[calc(24px+var(--wco-end))]">
        <CloseButton place="away" onClose={closeRoutines} />
        {/* the title keeps its width and the line beside it gives way first, with its ellipsis (wave 3 follow-up: with the
            agent panel open both shrank together and the title came down to its first letter) */}
        <h1 className="flex shrink-0 items-center gap-2.5 text-[19px] leading-6 font-semibold text-fg">
          <span className="ab-pill flex size-7 shrink-0 items-center justify-center rounded-[9px] bg-accent-soft text-accent"><SettingsZap size={15} /></span>
          <span className="whitespace-nowrap">{t('labib.rail.routines')}</span>
        </h1>
        <p className="hidden min-w-0 flex-1 truncate text-start text-note text-muted md:block">{t('labib.routines.desc')}</p>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[760px] flex-col gap-6 px-6 pt-6 pb-12">
          {groups.length === 0 ? (
            loading && !readBefore ? (
              <div className="flex justify-center py-16 text-muted"><Spinner size={18} /></div>
            ) : !first ? (
              <EmptyState icon={CalendarClock} title={t('labib.ft.rt.noBot')} body={t('labib.ft.rt.noBotBody')} className="py-16" />
            ) : (
              <EmptyState
                icon={CalendarClock}
                title={t('labib.ft.rt.none')}
                className="py-16"
                body={
                  <div className="flex flex-col gap-3">
                    <span>{t('labib.ft.rt.noneBody')}</span>
                    <ul className="flex flex-col gap-1 text-start">
                      {routineExamples().map((ex) => (
                        <li key={ex} className="rounded-card px-3 py-2 text-note text-fg-2 shadow-[inset_0_0_0_.5px_var(--ab-hairline)]">{ex}</li>
                      ))}
                    </ul>
                  </div>
                }
                action={<Button size="sm" variant="primary" icon={Plus} onClick={() => ui.openModal({ kind: 'routine', botId: first.id })}>{t('labib.ft.rt.newRoutine')}</Button>}
              />
            )
          ) : groups.map(({ bot, routines }) => (
            <section key={bot.id} aria-labelledby={`routines-of-${bot.id}`} className="flex flex-col gap-1">
              <div className="flex items-center gap-2.5 px-2 pb-1">
                <BotAvatar bot={bot} size={22} />
                <h2 id={`routines-of-${bot.id}`} className="min-w-0 flex-1 truncate text-start text-copy font-medium text-fg"><bdi>{bot.name}</bdi></h2>
                <Button size="sm" variant="ghost" icon={Plus} aria-label={t('labib.routines.newFor', { name: bot.name })} onClick={() => ui.openModal({ kind: 'routine', botId: bot.id })}>
                  {t('labib.ft.rt.new')}
                </Button>
              </div>
              <ul className="flex flex-col gap-px rounded-card p-1 shadow-[inset_0_0_0_.5px_var(--ab-hairline)]">
                {routines.map((r) => <li key={r.id}><RoutineRow r={r} now={now} /></li>)}
              </ul>
            </section>
          ))}
          {/* a routine for any agent, those without one yet included */}
          {groups.length > 0 ? (
            <div className="flex justify-start px-1">
              <Menu
                align="start"
                items={bots.map((b) => ({ label: b.name, onSelect: () => ui.openModal({ kind: 'routine', botId: b.id }) }))}
                trigger={(p) => <Button {...p} size="sm" variant="secondary" icon={Plus}>{t('labib.ft.rt.newRoutine')}</Button>}
              />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

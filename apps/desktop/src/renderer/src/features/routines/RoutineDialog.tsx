import { useEffect, useState, type FormEvent } from 'react';
import type { Routine } from '@appubot/protocol';
import { Button, CardRow, Dialog, FIELD_HINT, FIELD_LABEL, Field, Input, Select, SettingsCard, Switch, Textarea, TimePicker, cn } from '../../components/ui';
import { call } from '../../lib/actions';
import { cronToSpec, parseTimeValue, specToCron, timeValue, type ScheduleSpec } from '@appubot/chat-core';
import { byId, getState, setState, upsertBy, useStore } from '../../lib/store';
import { computerPhrase, useThisComputer } from '../cloud/thisComputer';
// LABIB: the dialog in the interface's language (labib.ft.rt.*), the schedule in words from routineWords
import { t } from '../../lib/i18n';
import { cronWords } from './routineWords';
import { iso } from '@labib/ui/appWords';

type Freq = ScheduleSpec['kind'];
// LABIB: each label is `labib.ft.rt.freq.<id>`
const FREQS: { id: Freq }[] = [{ id: 'hourly' }, { id: 'daily' }, { id: 'weekdays' }, { id: 'days' }, { id: 'monthly' }, { id: 'custom' }];

/** Loose shape check for a 5/6-field cron expression. */
function looksLikeCron(expr: string): boolean {
  const f = expr.trim().split(/\s+/);
  return (f.length === 5 || f.length === 6) && f.every((x) => /^[\d*/,\-A-Za-z?LW#]+$/.test(x));
}

/** The editor's schedule fields, all kept as the user switches between frequencies. */
interface SchedState { freq: Freq; time: string; minute: number; days: number[]; day: number; cron: string }
const DEFAULT_SCHED: SchedState = { freq: 'weekdays', time: '09:00', minute: 0, days: [1, 3, 5], day: 1, cron: '0 9 * * 0-4' }; // LABIB: weekdays are Sunday to Thursday

function schedFrom(cron: string): SchedState {
  const s = cronToSpec(cron);
  const base = { ...DEFAULT_SCHED, cron: cron.trim() };
  switch (s.kind) {
    case 'hourly': return { ...base, freq: 'hourly', minute: s.minute };
    case 'daily': case 'weekdays': return { ...base, freq: s.kind, time: timeValue(s.hour, s.minute) };
    case 'days': return { ...base, freq: 'days', days: s.days, time: timeValue(s.hour, s.minute) };
    case 'monthly': return { ...base, freq: 'monthly', day: s.day, time: timeValue(s.hour, s.minute) };
    case 'custom': return { ...base, freq: 'custom' };
  }
}

/** The cron for what's picked, or null while it isn't complete (no time, no day chosen). */
function cronOf(st: SchedState): string | null {
  if (st.freq === 'custom') return looksLikeCron(st.cron) ? st.cron.trim() : null;
  if (st.freq === 'hourly') return specToCron({ kind: 'hourly', minute: st.minute });
  const t = parseTimeValue(st.time);
  if (!t) return null;
  if (st.freq === 'days') return st.days.length ? specToCron({ kind: 'days', days: st.days, ...t }) : null;
  if (st.freq === 'monthly') return specToCron({ kind: 'monthly', day: Math.min(31, Math.max(1, st.day)), ...t });
  return specToCron({ kind: st.freq, ...t });
}

/** Create or edit a routine for the selected bot. */
// LABIB: `botId`, a new routine for that agent rather than the selected one (the Routines page, wave 3 #5)
export function RoutineDialog({ open, onClose, routineId, botId: forBot }: { open: boolean; onClose: () => void; routineId?: string; botId?: string }) {
  const computer = useThisComputer();
  const routine = useStore((s) => (routineId ? s.routines.find((r) => r.id === routineId) : undefined));
  const botName = useStore((s) => {
    const id = routine?.botId ?? forBot ?? s.selectedBotId; // LABIB: or the agent the page named
    return s.bots.find((b) => b.id === id)?.name;
  });
  const isNew = !routineId;

  const [name, setName] = useState('');
  const [prompt, setPrompt] = useState('');
  const [sched, setSched] = useState<SchedState>(DEFAULT_SCHED);
  const patchSched = (p: Partial<SchedState>) => setSched((s) => ({ ...s, ...p }));
  const [deliverTo, setDeliverTo] = useState<Routine['deliverTo']>('notify');
  const [enabled, setEnabled] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const r = routineId ? getState().routines.find((x) => x.id === routineId) : undefined;
    setName(r?.name ?? '');
    setPrompt(r?.prompt ?? '');
    setSched(r ? schedFrom(r.schedule) : DEFAULT_SCHED);
    setDeliverTo(r?.deliverTo ?? 'notify');
    setEnabled(r?.enabled ?? true);
    setSaving(false);
  }, [open, routineId]);

  const schedule = cronOf(sched) ?? '';
  const cronOk = !!schedule;
  const human = cronOk ? cronWords(schedule) : ''; // LABIB: in the interface's language
  const valid = name.trim().length > 0 && prompt.trim().length > 0 && cronOk && (!isNew || !!(forBot ?? getState().selectedBotId)); // LABIB: the agent the page named

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    const fields = { name: name.trim(), prompt: prompt.trim(), schedule, deliverTo, enabled };
    let res: Routine | undefined;
    if (isNew) {
      const botId = forBot ?? getState().selectedBotId; // LABIB: the agent the page named
      if (!botId) { setSaving(false); return; }
      // LABIB: in the interface's language
      res = await call('routines.create', { botId, ...fields }, { errorTitle: t('labib.ft.rt.createFailed'), success: t('labib.ft.rt.created') });
    } else {
      res = await call('routines.update', { id: routineId, patch: fields }, { errorTitle: t('labib.ft.rt.saveFailed'), success: t('labib.ft.rt.saved') });
    }
    setSaving(false);
    if (!res) return;
    const saved = res;
    setState((s) => ({ routines: upsertBy(s.routines, saved, byId) }));
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="md"
      // LABIB: in the interface's language
      title={t(isNew ? 'labib.ft.rt.newRoutine' : 'labib.ft.rt.editTitle')}
      description={botName ? t('labib.ft.rt.willRun', { bot: botName }) : undefined}
      footer={
        <>
          {/* LABIB: Labib's words through t()/lo(), in Arabic too */}
          <Button variant="ghost" onClick={onClose}>{t('labib.ft.rt.cancel')}</Button>
          <Button variant="primary" loading={saving} disabled={!valid} onClick={() => void submit()}>
            {t(isNew ? 'labib.ft.rt.create' : 'labib.ft.rt.save')}
          </Button>
        </>
      }
    >
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
        {/* LABIB: the fields in the interface's language; what is typed reads in its own direction */}
        <Field label={t('labib.ft.rt.name')}>
          <Input autoFocus data-autofocus dir="auto" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('labib.ft.rt.namePlaceholder')} maxLength={80} />
        </Field>
        {/* LABIB: Labib's words through t()/lo(), in Arabic too; the prompt takes its own direction */}
        <Field label={t('labib.ft.rt.prompt')} hint={t('labib.ft.rt.promptHint')}>
          <Textarea
            dir="auto"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            minRows={4}
            maxHeight={220}
            /* LABIB: Labib's words through t()/lo(), in Arabic too */
            placeholder={t('labib.ft.rt.promptPlaceholder')}
          />
        </Field>

        <div className="flex flex-col gap-2.5">
          {/* LABIB: the schedule's words in the interface's language */}
          <span className={FIELD_LABEL}>{t('labib.ft.rt.schedule')}</span>
          <div className="flex flex-wrap items-center gap-2">
            <Select aria-label={t('labib.ft.rt.howOften')} className="w-44" value={sched.freq} onChange={(e) => {
              const freq = e.target.value as Freq;
              // switching to Advanced starts from what was picked, so it's a small edit rather than a blank field
              patchSched(freq === 'custom' ? { freq, cron: schedule || sched.cron } : { freq });
            }}>
              {/* LABIB: Labib's words through t()/lo(), in Arabic too */}
              {FREQS.map((f) => <option key={f.id} value={f.id}>{t(`labib.ft.rt.freq.${f.id}`)}</option>)}
            </Select>
            {sched.freq === 'hourly' ? (
              <label className="flex items-center gap-2 text-copy text-fg-2">
                {t('labib.ft.rt.atMinute') /* LABIB: Arabic */}
                <Select aria-label={t('labib.ft.rt.minutePast')} className="w-24" value={String(sched.minute)} onChange={(e) => patchSched({ minute: Number(e.target.value) })}>
                  {[0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55].map((m) => <option key={m} value={m}>{iso(`:${String(m).padStart(2, '0')}`) /* LABIB: kept whole right to left */}</option>)}
                </Select>
              </label>
            ) : sched.freq !== 'custom' ? (
              <label className="flex items-center gap-2 text-copy text-fg-2">
                {t('labib.ft.rt.at') /* LABIB: Arabic */}
                <TimePicker aria-label={t('labib.ft.rt.time')} value={sched.time} onChange={(time) => patchSched({ time })} />
              </label>
            ) : null}
            {sched.freq === 'monthly' ? (
              <label className="flex items-center gap-2 text-copy text-fg-2">
                {t('labib.ft.rt.onDay') /* LABIB: Arabic */}
                <Input type="number" min={1} max={31} aria-label={t('labib.ft.rt.dayOfMonth')} value={sched.day} onChange={(e) => patchSched({ day: Number(e.target.value) || 1 })} className="w-20 tabular-nums" />
              </label>
            ) : null}
          </div>
          {sched.freq === 'days' ? (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('labib.ft.rt.days') /* LABIB: Arabic */}>
              {/* Monday first, as a week reads */}
              {[1, 2, 3, 4, 5, 6, 0].map((d) => {
                const on = sched.days.includes(d);
                return (
                  <Button
                    key={d}
                    type="button"
                    size="sm"
                    variant={on ? 'primary' : 'secondary'}
                    aria-pressed={on}
                    onClick={() => patchSched({ days: on ? sched.days.filter((x) => x !== d) : [...sched.days, d] })}
                    className="min-w-12"
                  >
                    {t(`labib.ft.dayShort.${d}`) /* LABIB: the day in the interface's language */}
                  </Button>
                );
              })}
            </div>
          ) : null}
          {sched.freq === 'custom' ? (
            <Input
              value={sched.cron}
              onChange={(e) => patchSched({ cron: e.target.value })}
              placeholder="0 18 * * 5"
              spellCheck={false}
              aria-label={t('labib.ft.rt.cronLabel') /* LABIB: Arabic; the expression reads left to right */}
              dir="ltr"
              aria-invalid={!cronOk}
              className="font-mono text-copy"
            />
          ) : null}
          <span className={cn(FIELD_HINT, !cronOk && 'text-danger')}>
            {/* LABIB: in the interface's language */}
            {cronOk
              ? t('labib.ft.rt.inTime', { when: human, computer: computerPhrase(computer) })
              : sched.freq === 'days' ? t('labib.ft.rt.pickDay')
                : sched.freq === 'custom' ? t('labib.ft.rt.cronHint')
                  : t('labib.ft.rt.pickTime')}
          </span>
        </div>

        <SettingsCard>
          {/* LABIB: in the interface's language; no line under it, the name says it all */}
          <CardRow title={t('labib.ft.rt.deliver')}>
            <Select fit aria-label={t('labib.ft.rt.deliver')} value={deliverTo} onChange={(e) => setDeliverTo(e.target.value === 'thread' ? 'thread' : 'notify')}>
              <option value="notify">{t('labib.ft.rt.deliverNotify')}</option>
              <option value="thread">{t('labib.ft.rt.deliverThread')}</option>
            </Select>
          </CardRow>
          {/* LABIB: Labib's words through t()/lo(), in Arabic too */}
          <CardRow title={t('labib.ft.rt.enabled')} description={t('labib.ft.rt.enabledHint')}>
            <Switch checked={enabled} onChange={setEnabled} label={t('labib.ft.rt.enabled')} />
          </CardRow>
        </SettingsCard>
        <button type="submit" hidden aria-hidden tabIndex={-1} />
      </form>
    </Dialog>
  );
}

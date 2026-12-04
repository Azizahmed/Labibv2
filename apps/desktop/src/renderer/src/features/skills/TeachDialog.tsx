import { useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, ListChecks, MousePointerClick, PenLine, Sparkles } from '../../components/ui/icons';
import { Button, Dialog, Field, Icon, Input, SETTINGS_CARD, Select, Textarea, cn } from '../../components/ui';
import { call } from '../../lib/actions';
import { rpc } from '../../lib/gateway';
import { IS_MAC } from '../../lib/platform';
import { activeComputer } from '../../lib/gateway';
import { openCloudDesktop } from '../cloud/DesktopView';
import { useCloudLink } from '../cloud/cloudClient';
import { setState, ui, useStore } from '../../lib/store';
import { PERMISSIONS_TITLE, settingAnchorId } from '../settings/nav';
import { t } from '../../lib/i18n'; // LABIB: the dialog in the interface's language (labib.app.teach.*)

/** the three steps, worded for the bot being taught (`Who`: its name at the start of a sentence) */
// LABIB: in the interface's language
const steps = (who: string, Who: string) => [
  { icon: PenLine, title: t('labib.app.teach.s.name'), body: t('labib.app.teach.s.nameBody') },
  { icon: MousePointerClick, title: t('labib.app.teach.s.once'), body: t('labib.app.teach.s.onceBody', { who }) },
  { icon: Sparkles, title: t('labib.app.teach.s.writes', { Who }), body: t('labib.app.teach.s.writesBody') },
];

/** your AppuBot computer: it records what you do on its screen, shown here */
const screenSteps = (who: string, Who: string) => [
  { icon: PenLine, title: t('labib.app.teach.s.name'), body: t('labib.app.teach.s.nameBody') }, // LABIB: Arabic
  { icon: MousePointerClick, title: t('labib.app.teach.s.screen'), body: t('labib.app.teach.s.screenBody', { who }) },
  steps(who, Who)[2]!,
];

/** where nothing can record (a Wayland session, the hooks missing): the skill comes from the description alone */
const manualSteps = (who: string, Who: string) => [
  { icon: PenLine, title: t('labib.app.teach.s.name'), body: t('labib.app.teach.s.nameForBody') }, // LABIB: Arabic
  { icon: ListChecks, title: t('labib.app.teach.s.describe'), body: t('labib.app.teach.s.describeBody') },
  steps(who, Who)[2]!,
];

/**
 * Start a teach-by-demonstration session. macOS records with the helper (and needs its permissions); Windows and Linux
 * ask the core first (`teach.support`): where it can't record, the dialog asks for the steps in writing instead.
 */
export function TeachDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const bots = useStore((s) => s.bots);
  const selectedBotId = useStore((s) => s.selectedBotId);
  const perms = useStore((s) => s.computer?.permissions);
  const [botId, setBotId] = useState('');
  const [name, setName] = useState('');
  const [goal, setGoal] = useState('');
  const [busy, setBusy] = useState(false);
  /** Windows/Linux: why recording can't run here (null: it can, or not asked yet) */
  const [noRecording, setNoRecording] = useState<string | null>(null);
  /** your AppuBot computer: it records through its screen (the desktop view opens in teach mode) */
  const [throughScreen, setThroughScreen] = useState(false);
  const onCloud = activeComputer() === 'cloud';

  useEffect(() => {
    if (!open) return;
    setBotId(selectedBotId ?? bots[0]?.id ?? '');
    setName('');
    setGoal('');
    setBusy(false);
    // Only reset on open; bot list changes shouldn't wipe what the user typed.
  }, [open]);

  useEffect(() => {
    // a Mac records with its helper; any other computer (a PC, your AppuBot computer) says how it records
    if (!open || (IS_MAC && !onCloud)) { setThroughScreen(false); return; }
    let live = true;
    rpc('teach.support').then(
      (s) => { if (live) { setNoRecording(s.recording ? null : (s.reason ?? t('labib.app.teach.noRecording') /* LABIB: Arabic */)); setThroughScreen(s.recording && s.how === 'live'); } },
      () => { if (live) setNoRecording(null); },
    );
    return () => { live = false; };
  }, [open, onCloud]);

  const manual = noRecording !== null;
  // the bot picked below: the dialog speaks of it, not of the default bot
  const picked = bots.find((b) => b.id === botId)?.name;
  const who = picked ?? t('labib.app.teach.theBot'); // LABIB: Arabic
  const Who = picked ?? t('labib.app.teach.TheBot');
  const missingPerms = IS_MAC && !onCloud && (!perms || !perms.accessibility || !perms.screenRecording);
  const valid = botId.length > 0 && name.trim().length > 0 && (!manual || goal.trim().length > 0);

  const start = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    const session = await call('teach.start', { botId, name: name.trim(), goal: goal.trim() }, { errorTitle: t(manual ? 'labib.app.teach.startFailed' : 'labib.app.teach.recordFailed') /* LABIB: Arabic */ });
    setBusy(false);
    if (!session) return;
    setState({ teach: session });
    onClose();
    // the demo is given on your AppuBot computer's screen: it opens here, taken over, mirroring what you do
    if (throughScreen) openCloudDesktop(useCloudLink.getState().team, { teach: true });
  };

  const openPermissions = () => {
    onClose();
    ui.openSettings('permissions', settingAnchorId(PERMISSIONS_TITLE));
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="md"
      // LABIB: in the interface's language
      title={t('labib.app.teach.title')}
      description={t(manual ? 'labib.app.teach.descManual' : throughScreen ? 'labib.app.teach.descScreen' : 'labib.app.teach.desc', { who })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('labib.app.teach.cancel')}</Button>
          <Button variant="primary" loading={busy} disabled={!valid} onClick={() => void start()}>{t(manual ? 'labib.app.teach.write' : 'labib.app.teach.record')}</Button>
        </>
      }
    >
      <form onSubmit={(e) => void start(e)} className="flex flex-col gap-4">
        <ol className="grid grid-cols-3 gap-2">
          {(manual ? manualSteps(who, Who) : throughScreen ? screenSteps(who, Who) : steps(who, Who)).map((s, i) => (
            <li key={s.title} className={cn(SETTINGS_CARD, 'flex flex-col gap-2 px-3 py-2.5')}>
              <div className="flex items-center gap-2">
                <span className={cn('flex size-6 items-center justify-center rounded-full', i === 2 ? 'bg-accent-soft text-accent-strong' : 'bg-surface-2 text-fg-2')}>
                  <Icon icon={s.icon} size={14} />
                </span>
                <span className="text-[11px] font-medium text-muted">{t('labib.app.teach.step', { n: i + 1 }) /* LABIB: Arabic */}</span>
              </div>
              <div>
                <div className="text-copy font-medium leading-tight text-fg">{s.title}</div>
                <div className="mt-0.5 text-note leading-snug text-muted">{s.body}</div>
              </div>
            </li>
          ))}
        </ol>

        {missingPerms ? (
          // LABIB: in the interface's language, on logical sides
          <div className="flex items-center gap-3 rounded-card bg-warning-soft py-2 pe-2 ps-3.5 text-warning">
            <Icon icon={AlertTriangle} size={16} className="shrink-0" />
            <div className="min-w-0 flex-1 text-note leading-snug">
              {t('labib.app.teach.needsAccess', { Who })}
            </div>
            <Button size="sm" variant="secondary" onClick={openPermissions}>{t('labib.app.teach.setUp')}</Button>
          </div>
        ) : null}

        {manual ? (
          // LABIB: in the interface's language, on logical sides
          <div className="flex items-start gap-3 rounded-card bg-warning-soft py-2 pe-3 ps-3.5 text-warning">
            <Icon icon={AlertTriangle} size={16} className="mt-px shrink-0" />
            <div className="min-w-0 flex-1 text-note leading-snug">
              {noRecording} {t('labib.app.teach.writeBelow', { who })}
            </div>
          </div>
        ) : null}

        {/* LABIB: in the interface's language */}
        <Field label={t('labib.app.teach.bot')}>
          <Select value={botId} onChange={(e) => setBotId(e.target.value)}>
            {bots.length === 0 ? <option value="">{t('labib.app.teach.noBots')}</option> : null}
            {bots.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </Select>
        </Field>
        <Field label={t('labib.app.teach.taskName')} hint={t('labib.app.teach.taskHint')}>
          <Input autoFocus data-autofocus value={name} onChange={(e) => setName(e.target.value)} placeholder={t('labib.app.teach.taskPlaceholder')} maxLength={80} />
        </Field>
        <Field label={t(manual ? 'labib.app.teach.steps' : 'labib.app.teach.goal')} hint={t(manual ? 'labib.app.teach.stepsHint' : 'labib.app.teach.goalHint')}>
          <Textarea
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            minRows={manual ? 4 : 2}
            maxHeight={manual ? 220 : 140}
            placeholder={t(manual ? 'labib.app.teach.stepsPlaceholder' : 'labib.app.teach.goalPlaceholder') /* LABIB: Arabic */}
          />
        </Field>
        <button type="submit" hidden aria-hidden tabIndex={-1} />
      </form>
    </Dialog>
  );
}

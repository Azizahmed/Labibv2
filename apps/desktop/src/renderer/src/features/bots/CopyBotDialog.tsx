/**
 * LABIB: Copy to… (BACKLOG §6), AppuBot's Move dialog in copy mode. The bot's menu opens it (`openCopyBot`), and
 * `MoveBotDialog` shows it in place of the move when `useMoveBot`'s mode is `copy`. It carries the bot the way the
 * move does (the computer it's on packs it with `bots.export`, this window carries the bundle over, the other computer
 * unpacks it with `bots.import`), with what the owner chose for a copy:
 * - the setup, face, memory, skills and files go; routines and chats only when picked (`@labib/ui/copyBot`);
 * - "Remove it from here after copying" makes it a move;
 * - a name taken there becomes "<name> (copy)" (the importer applies `nameIfTaken`, in the window's language);
 * - sign-ins, Vault keys, connected apps and Telegram never go, and the dialog lists them to set up again.
 * Destinations are typed (`CopyDestination`); 6B adds other workspaces on this computer as a kind of their own.
 */
import { useEffect, useState } from 'react';
import { transferLimit, type BotImportResult } from '@appubot/protocol';
import { bytes } from '@appubot/chat-core';
import {
  ALWAYS_GOES, COPY_DEFAULTS, STAYS, computerDestinations, copyImport, copyInclude, destinationId, destinationLabel,
  type CopyChoices, type CopyDestination,
} from '@labib/ui/copyBot';
import { sizeRefusalText } from '../transfer/transferPlan';
import { AlertTriangle, ArrowRight, CircleCheck, Monitor, Users } from '../../components/ui/icons';
import { BotAvatar, Button, Checkbox, Dialog, Icon, ROW_HOVER, ROW_PRESS, Spinner, Switch, cn } from '../../components/ui';
import { errorMessage } from '../../lib/gateway';
import { useT } from '../../lib/i18n';
import { pushToast, setState, ui, useStore } from '../../lib/store';
import { useCloud } from '../cloud/cloudAccount';
import { switchComputer } from '../cloud/cloudClient';
import { LONG_MS, blobFrom, clientFor, moveTargets, openCopyBot, uploadTo, useMoveBot } from './MoveBotDialog';

type Step = 'idle' | 'packing' | 'downloading' | 'uploading' | 'unpacking' | 'removing';

/**
 * dev: `?copy=1` opens the dialog in copy mode for the first bot once the roster is in (the browser mock). Watched from
 * here, not from the dialog, which is mounted only once copy mode is on (a moment later: the mock's switch to the cloud
 * computer settles first, so `from` is the one on screen).
 */
if (import.meta.env.DEV && typeof location !== 'undefined' && new URLSearchParams(location.search).get('copy') === '1') {
  const stop = useStore.subscribe((s) => {
    const first = s.bots[0];
    if (!first) return;
    stop();
    setTimeout(() => { if (!useMoveBot.getState().bot) openCopyBot(first); }, 600);
  });
}

export function CopyBotDialog() {
  const t = useT();
  const bot = useMoveBot((s) => s.bot);
  const from = useMoveBot((s) => s.from);
  const view = useCloud((s) => s.view);
  const destinations: CopyDestination[] = computerDestinations(moveTargets(from, view), view?.teams);
  const [picked, setPicked] = useState<string | null>(null);
  const [choices, setChoices] = useState<CopyChoices>({ ...COPY_DEFAULTS });
  const [step, setStep] = useState<Step>('idle');
  const [result, setResult] = useState<BotImportResult | null>(null);
  const [failed, setFailed] = useState('');
  useEffect(() => { if (bot) { setPicked(destinations[0] ? destinationId(destinations[0]) : null); setChoices({ ...COPY_DEFAULTS }); setStep('idle'); setResult(null); setFailed(''); } }, [bot?.id]);
  const to = destinations.find((d) => destinationId(d) === picked) ?? destinations[0];
  const toLabel = to ? destinationLabel(to, t).label : '';
  const busy = step !== 'idle';
  const close = () => { if (busy) return; useMoveBot.setState({ bot: null }); };
  const choose = (patch: Partial<CopyChoices>) => setChoices((c) => ({ ...c, ...patch }));

  const run = async () => {
    if (!bot || !to) return;
    setFailed('');
    const tooBig = (size: number, limit: number) => new Error(t('labib.copyBot.tooBig', { name: bot.name, size: bytes(size), to: toLabel, limit: bytes(limit) }));
    try {
      setStep('packing');
      const [src, dst] = await Promise.all([clientFor(from), clientFor(to.key)]);
      const { file } = await src.call('bots.export', { id: bot.id, include: copyInclude(choices) }, { timeoutMs: LONG_MS });
      const limit = transferLimit(await dst.call('system.info', {}).then((i) => i.transfer, () => undefined));
      if (file.size > limit) throw tooBig(file.size, limit);
      setStep('downloading');
      const blob = await blobFrom(src, from, file);
      setStep('uploading');
      const up = await uploadTo(dst, blob, file.name).catch((e: unknown) => {
        throw sizeRefusalText(e, { name: bot.name, bytes: file.size, target: toLabel }) ? tooBig(file.size, limit) : e;
      });
      setStep('unpacking');
      const r = await dst.call('bots.import', { fileId: up.id, ...copyImport(choices, bot.name, t) }, { timeoutMs: LONG_MS });
      if (choices.removeAfter) {
        setStep('removing');
        await src.call('bots.delete', { id: bot.id, deleteWorkspace: true });
        // gone from the roster on screen (the computer it was on is the one shown), as AppuBot's move does
        setState((s) => {
          const bots = s.bots.filter((b) => b.id !== bot.id);
          return { bots, threads: s.threads.filter((x) => x.botId !== bot.id), skills: s.skills.filter((k) => k.botId !== bot.id), routines: s.routines.filter((x) => x.botId !== bot.id), selectedBotId: s.selectedBotId === bot.id ? (bots[0]?.id ?? null) : s.selectedBotId };
        });
        ui.syncSelection();
      }
      setResult(r);
      setStep('idle');
    } catch (e) {
      setStep('idle');
      setFailed(errorMessage(e));
    }
  };
  const open = async () => {
    if (!to || !result) return;
    useMoveBot.setState({ bot: null });
    try {
      await switchComputer(to.key === 'local' ? 'local' : 'cloud', to.team?.id);
      ui.selectBot(result.bot.id);
    } catch (e) { pushToast({ title: t('labib.copyBot.openFailed'), body: errorMessage(e), level: 'error' }); }
  };

  const stays = (
    <div className="flex flex-col gap-1">
      <div className="text-note font-medium text-muted">{t('labib.copyBot.stays')}</div>
      <ul className="flex flex-col gap-1">
        {STAYS.map((s) => <li key={s} className="flex gap-2 text-muted"><Icon icon={AlertTriangle} size={14} className="mt-0.5 shrink-0" /><span>{t(`labib.copyBot.stays.${s}`)}</span></li>)}
      </ul>
    </div>
  );
  const name = result?.bot.name ?? bot?.name ?? '';
  return (
    <Dialog
      open={!!bot}
      onClose={close}
      size="md"
      title={result ? t('labib.copyBot.doneTitle', { name, to: toLabel }) : t(choices.removeAfter ? 'labib.copyBot.moveTitle' : 'labib.copyBot.title', { name })}
      description={result ? undefined : t(choices.removeAfter ? 'labib.copyBot.moveDesc' : 'labib.copyBot.desc', { name })}
      footer={result ? (
        <>
          <Button size="sm" variant="ghost" onClick={() => useMoveBot.setState({ bot: null })}>{t('labib.copyBot.done')}</Button>
          <Button size="sm" variant="primary" onClick={() => void open()}>{t('labib.copyBot.open')}<Icon icon={ArrowRight} size={14} className="rtl:-scale-x-100" /></Button>
        </>
      ) : (
        <>
          <Button size="sm" variant="ghost" disabled={busy} onClick={close}>{t('common.cancel')}</Button>
          <Button size="sm" variant="primary" disabled={busy || !to} loading={busy} onClick={() => void run()}>{t(choices.removeAfter ? 'labib.copyBot.move' : 'labib.copyBot.copy')}</Button>
        </>
      )}
    >
      {/* its face, as it arrives there (the copy wears the same one) */}
      {bot ? (
        <div className="mb-4 flex items-center gap-3">
          <BotAvatar bot={result?.bot ?? bot} size={36} still />
          <span className="flex min-w-0 flex-col">
            <bdi className="truncate font-medium text-fg">{name}</bdi>
            {bot.job ? <bdi className="truncate text-note text-muted">{bot.job}</bdi> : null}
          </span>
        </div>
      ) : null}
      {result ? (
        <div className="flex flex-col gap-4 text-copy">
          <div className="flex items-center gap-2 text-fg"><Icon icon={CircleCheck} size={16} className="text-success" />{t(choices.removeAfter ? 'labib.copyBot.doneMove' : 'labib.copyBot.doneCopy', { name: bot?.name ?? '' })}</div>
          {stays}
          {result.notes.length ? (
            <div className="flex flex-col gap-1">
              <div className="text-note font-medium text-muted">{t('labib.copyBot.notes')}</div>
              <ul className="flex flex-col gap-1.5">{result.notes.map((n) => <li key={n} className="flex gap-2 text-muted"><Icon icon={AlertTriangle} size={14} className="mt-0.5 shrink-0" /><span dir="auto">{n}</span></li>)}</ul>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-4 text-copy">
          <div className="flex flex-col gap-1">
            <div className="text-note font-medium text-muted">{t('labib.copyBot.to')}</div>
            {destinations.length === 0 ? <div className="text-muted">{t('labib.copyBot.noCloud')}</div> : destinations.map((d) => {
              const { label, hint } = destinationLabel(d, t);
              return (
                <label key={destinationId(d)} className={cn('flex cursor-pointer items-center gap-2 rounded-control px-2 py-1.5', ROW_HOVER, ROW_PRESS)}>
                  <input type="radio" name="copy-target" checked={!!to && destinationId(to) === destinationId(d)} disabled={busy} onChange={() => setPicked(destinationId(d))} />
                  <Icon icon={d.team ? Users : Monitor} size={14} className="text-muted" />
                  <span className="text-fg">{label}</span>
                  {hint ? <span className="text-note text-muted">{hint}</span> : null}
                </label>
              );
            })}
          </div>
          <div className="flex flex-col gap-1">
            <div className="text-note font-medium text-muted">{t('labib.copyBot.goes')}</div>
            <ul className="flex flex-wrap gap-x-4 gap-y-1">
              {ALWAYS_GOES.map((p) => <li key={p} className="flex items-center gap-1.5 text-fg/90"><Icon icon={CircleCheck} size={14} className="shrink-0 text-success" />{t(`labib.copyBot.part.${p}`)}</li>)}
            </ul>
          </div>
          {/* with nowhere to go, only how to get somewhere */}
          {destinations.length ? (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1">
                <div className="text-note font-medium text-muted">{t('labib.copyBot.also')}</div>
                {(['routines', 'chats'] as const).map((p) => (
                  <label key={p} className="flex cursor-pointer items-start gap-2 py-0.5">
                    <Checkbox checked={choices[p]} disabled={busy} onChange={(e) => choose({ [p]: e.target.checked })} className="mt-0.5" />
                    <span className="flex flex-col">
                      <span className="text-fg">{t(`labib.copyBot.part.${p}`)}</span>
                      {/* a move's routines arrive on (the ones here go with it), so only a copy's need saying */}
                      {p === 'routines' && choices.removeAfter ? null : <span className="text-note text-muted">{t(`labib.copyBot.part.${p}Hint`)}</span>}
                    </span>
                  </label>
                ))}
              </div>
              {stays}
              <div className="flex items-center justify-between gap-3">
                <span className="flex flex-col">
                  <span className="text-fg">{t('labib.copyBot.removeAfter')}</span>
                  <span className="text-note text-muted">{t('labib.copyBot.removeAfterHint')}</span>
                </span>
                <Switch checked={choices.removeAfter} disabled={busy} onChange={(v) => choose({ removeAfter: v })} label={t('labib.copyBot.removeAfter')} />
              </div>
            </div>
          ) : null}
          {busy ? <div className="flex items-center gap-2 text-muted"><Spinner size={14} />{t(`labib.copyBot.step.${step}`)}</div> : null}
          {failed ? <div className="flex gap-2 text-danger"><Icon icon={AlertTriangle} size={14} className="mt-0.5 shrink-0" /><span dir="auto">{failed}</span></div> : null}
        </div>
      )}
    </Dialog>
  );
}

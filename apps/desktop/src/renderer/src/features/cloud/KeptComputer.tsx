/**
 * LABIB: a cloud computer kept after its plan ended (or on hold), on its plan card: "Download agents and files", how far
 * that is, and "Delete now" (docs/HOME-PLAN.md, part 1). The download is the core's (services/cloudTakeout.ts), so it
 * goes on with the window closed; only its progress is here (`view.takeout`).
 */
import { useState } from 'react';
import type { CloudComputer, CloudTakeout } from '@appubot/protocol';
import { t } from '@appubot/chat-core';
import { dateWords } from '@labib/ui/accountPages';
import { serverLineWords } from '@labib/ui/serverWords';
import { Button, Dialog, Input } from '../../components/ui';
import { Download, FolderOpen, Trash2 } from '../../components/ui/icons';
import { native } from '../../lib/native';
import { IS_WEB } from '../../lib/platform';
import { clearTakeout, deleteCloudComputer, startTakeout, useCloud } from './cloudAccount';
import { Meter } from './PlanParts';

/** the one download there is, when it is this computer's (`team` absent: the person's own) */
export const takeoutFor = (takeout: CloudTakeout | undefined, team?: string): CloudTakeout | undefined => (takeout && takeout.team === team ? takeout : undefined);
/** the zip comes to a computer's Downloads, so a browser says where to get it instead */
export const canTakeOut = (): boolean => !IS_WEB;
const running = (x: CloudTakeout | undefined): boolean => !!x && x.step !== 'done' && x.step !== 'failed';

/** `Download agents and files`: for a computer that is kept, and (from a menu) one that works */
export function TakeoutButton({ team }: { team?: string }) {
  const takeout = useCloud((s) => s.view?.takeout);
  const busy = useCloud((s) => s.busy);
  if (!canTakeOut()) return null;
  return (
    <Button size="sm" variant="outline" icon={Download} loading={running(takeoutFor(takeout, team)) || !!busy.takeout} disabled={running(takeout)} onClick={() => void startTakeout(team)}>
      {t('labib.acct.takeout.button')}
    </Button>
  );
}

const FOOT = 'border-t border-[color-mix(in_srgb,var(--ab-fg)_6%,transparent)] px-4 py-3';

/** How far the download is, across the foot of the card; nothing while there is none. `kept`: there is something to download. */
export function TakeoutLine({ team, kept }: { team?: string; kept?: boolean }) {
  const takeout = takeoutFor(useCloud((s) => s.view?.takeout), team);
  if (!canTakeOut()) return kept ? <p className={`${FOOT} text-copy leading-5 text-muted`}>{t('labib.acct.takeout.onComputer')}</p> : null;
  if (!takeout) return null;
  const part = takeout.size ? Math.min(1, (takeout.received ?? 0) / takeout.size) : 0;
  const line = takeout.step === 'failed' ? serverLineWords(takeout.error ?? '', t('labib.acct.takeout.failed')) || t('labib.acct.takeout.failed')
    : t(`labib.acct.takeout.${takeout.step}`, { percent: `${Math.floor(part * 100)}%` });
  return (
    <div className={`flex items-center gap-3 ${FOOT}`} role={takeout.step === 'failed' ? 'alert' : 'status'}>
      <div className="min-w-0 flex-1">
        <p className="text-copy leading-5 text-fg">{line}</p>
        {takeout.step === 'downloading' ? (
          <Meter value={part} accent className="mt-2" />
        ) : null}
      </div>
      {takeout.step === 'done' && takeout.path ? <Button size="sm" variant="outline" icon={FolderOpen} onClick={() => void native().showInFolder(takeout.path!)}>{t('labib.acct.takeout.show')}</Button> : null}
      {takeout.step === 'failed' ? <Button size="sm" variant="outline" onClick={() => void startTakeout(team)}>{t('labib.acct.takeout.again')}</Button> : null}
      <Button size="sm" variant="ghost" onClick={() => void clearTakeout()}>{t(running(takeout) ? 'labib.acct.cancel' : 'labib.acct.takeout.close')}</Button>
    </div>
  );
}

/** Delete now, asked twice: the word typed, since nothing brings it back. */
export function DeleteNow({ computer }: { computer: CloudComputer }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const busy = useCloud((s) => !!s.busy.deleteComputer);
  const copying = useCloud((s) => running(takeoutFor(s.view?.takeout))); // not from under its own download
  const word = t('labib.acct.delete.word');
  const close = (): void => { setOpen(false); setTyped(''); };
  return (
    <>
      <Button size="sm" variant="ghost" icon={Trash2} disabled={copying} onClick={() => setOpen(true)}>{t('labib.acct.delete.button')}</Button>
      <Dialog
        open={open} onClose={close} size="md" title={t('labib.acct.delete.title')}
        description={computer.exportUntil ? t('labib.acct.delete.lineUntil', { date: dateWords(computer.exportUntil) }) : t('labib.acct.delete.line')}
        footer={(
          <>
            <Button variant="ghost" onClick={close}>{t('labib.acct.cancel')}</Button>
            <Button variant="danger" icon={Trash2} loading={busy} disabled={typed.trim().toLowerCase() !== word.toLowerCase()} onClick={() => { void deleteCloudComputer().then((ok) => { if (ok) close(); }); }}>{t('labib.acct.delete.confirm')}</Button>
          </>
        )}
      >
        <label className="flex flex-col gap-2 text-copy leading-5 text-fg">
          {t('labib.acct.delete.type', { word })}
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus />
        </label>
      </Dialog>
    </>
  );
}

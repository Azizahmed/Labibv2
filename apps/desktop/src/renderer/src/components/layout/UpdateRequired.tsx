import { useState } from 'react';
import { Download, RefreshCw } from '../ui/icons';
import { Button, Logo, Spinner } from '../ui';
import { native } from '../../lib/native';
import { macCall, useAppUpdate } from '../../lib/thisMac';
import { t as say } from '../../lib/i18n'; // LABIB: the words in the interface's language (labib.app.c.*)
import { iso } from '@labib/ui/appWords'; // LABIB: names kept whole in Arabic
import { sitePage } from '@labib/ui/chatWordsCore'; // LABIB
import { STOPPED_MESSAGE, getLocale } from '@appubot/chat-core'; // LABIB: the stop's own line, said in Arabic
import { t as lo } from '../../lib/i18n'; // LABIB: in the interface's language (labib.lo.*)

const downloadPage = (): string => sitePage(getLocale(), 'download'); // LABIB: in the interface's language

/**
 * This version was stopped (the version policy in the releases repo): AppuBot refuses everything but updating, so the
 * whole window says so and offers the update. It downloads by itself as soon as the stop arrives; a build that can't
 * update itself sends you to the download page. The stop is this app's own (this Mac's), so it shows whichever
 * computer is on screen: with an AppuBot computer there the window read that computer's status and never said so.
 */
export function UpdateRequired() {
  const update = useAppUpdate();
  const [asking, setAsking] = useState(false);
  if (!update?.required) return null;

  const openDownloads = () => void native().openExternal(downloadPage());
  const checkAgain = async () => {
    setAsking(true);
    await macCall('system.checkForUpdate', {}, { errorTitle: lo('labib.lo.update.checkFailed') });
    setAsking(false);
  };

  let action;
  if (update.state === 'ready') {
    action = (
      <Button variant="primary" icon={RefreshCw} onClick={() => void macCall('system.installUpdate', {}, { errorTitle: say('labib.app.c.installFailed') })}>
        {update.version ? say('labib.app.c.restartToUpdateTo', { version: iso(update.version) }) : say('labib.app.c.restartToUpdate') /* LABIB: Arabic */}
      </Button>
    );
  } else if (update.state === 'downloading') {
    action = (
      <div className="flex w-64 flex-col items-center gap-2">
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
          <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${update.percent ?? 0}%` }} />
        </div>
        <p className="text-note text-muted tabular-nums">{say('labib.app.c.downloading', { version: iso(update.version ?? ''), pct: update.percent ?? 0 }) /* LABIB: Arabic */}</p>
      </div>
    );
  } else if (update.state === 'checking' || asking) {
    action = <p className="flex items-center gap-2 text-copy text-muted"><Spinner size={14} /> {say('labib.app.c.looking') /* LABIB: Arabic */}</p>;
  } else if (update.state === 'unsupported') {
    action = <Button variant="primary" icon={Download} onClick={openDownloads}>{say('labib.app.c.downloadNew') /* LABIB: Arabic */}</Button>;
  } else {
    action = (
      <>
        {update.state === 'error' && update.error ? <p className="text-note text-danger">{say('labib.app.c.updateFailed', { error: update.error }) /* LABIB: Arabic */}</p> : null}
        {update.state === 'up-to-date' ? <p className="text-note text-muted">{say('labib.app.c.noNewer')}</p> : null}
        <Button variant="primary" icon={RefreshCw} onClick={() => void checkAgain()}>{update.state === 'up-to-date' ? say('labib.app.c.checkAgain') : say('labib.app.c.updateNow')}</Button>
        <button type="button" className="text-note text-muted underline underline-offset-4 hover:text-fg" onClick={openDownloads}>{say('labib.app.c.orDownload')}</button>
      </>
    );
  }

  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="update-required-title" className="drag fixed inset-0 z-[75] flex items-center justify-center overflow-hidden bg-[var(--ab-coat)] backdrop-blur-2xl">
      <div className="no-drag relative flex max-w-[420px] flex-col items-center px-6 text-center">
        <Logo size={56} className="mb-5" />
        <h1 id="update-required-title" className="font-display text-[24px] font-medium tracking-display text-fg">{say('labib.app.c.updateRequired') /* LABIB: Arabic */}</h1>
        {/* LABIB: the app's own line in the interface's language; the version policy's own message is one English text, shown as it came in its own direction */}
        <p dir="auto" className="mt-2 text-copy leading-relaxed text-muted">{update.required.message === STOPPED_MESSAGE ? say('labib.ft.update.stopped') : update.required.message}</p>
        <div className="mt-6 flex flex-col items-center gap-3">{action}</div>
      </div>
    </div>
  );
}

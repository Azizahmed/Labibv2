/**
 * LABIB: the one quiet line about where Labib is (docs/HOME-DESIGN.md, "The window"), at the top of the chat card where
 * a cloud computer's own lines already are. One at a time: the cloud out of reach (with the offer to read the daily
 * copy), else a move under way or a question about it, else that this is a copy to read and why. It never blocks.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { create } from 'zustand';
import { AnimatePresence, motion } from 'motion/react';
import type { SyncStatus } from '@appubot/protocol';
import { dateWords } from '@labib/ui/accountPages';
import { iso } from '@labib/ui/appWords';
import { Cloud, Laptop, RotateCw } from '../../components/ui/icons';
import { Button, Icon } from '../../components/ui';
import { CONNECT_QUIET_MS, useHeldFor } from '../../lib/connectionQuiet';
import { errorMessage, localGateway } from '../../lib/gateway';
import { machineParams, t } from '../../lib/i18n';
import { pushToast, ui, useStore } from '../../lib/store';
import { BILLING_PLANS_TITLE, settingAnchorId } from '../settings/nav';
import { switchComputer, useCloudLink } from './cloudClient';
import { useCopyOnly, useHomeInCloud } from './home';
import { cloudOutOfReach, moveLine, type MoveLine } from './homeView';
import { useSync } from './syncStore';

/** a move that has gone on failing this long says so */
const FAILED_SAY_MS = 60_000;
/** the mock's: a failed move says so at once (`&move=failed`) */
const PREVIEW_FAILED = typeof location !== 'undefined' && new URLSearchParams(location.search).get('move') === 'failed';

/** "Not now" to "Make this computer Labib's home?", for as long as the app runs */
export const useHomeAsk = create<{ notNow: boolean }>(() => ({ notNow: false }));

/** `sync.home`: the yes to the question (`here`), or a failed move tried again now */
export async function askHome(here?: true): Promise<void> {
  try {
    useSync.setState({ status: await localGateway().call('sync.home', here ? { here } : {}) });
  } catch (e) {
    pushToast({ level: 'error', title: t('labib.app.home.failedBack'), body: errorMessage(e) });
  }
}

/** Read the daily copy this computer holds, the open chat staying open. */
export function readCopy(): void {
  void switchComputer('local', undefined, { keep: 'place' });
}

/** "Read the copy from 21 Dec", or without a date */
export const readCopyWords = (lastAt: number | undefined): string => (lastAt ? t('labib.app.home.readCopy', { date: dateWords(lastAt) }) : t('labib.app.home.readLast'));

/** The move has failed since a while ago, over its retries (copying, failed, copying…): said only then. */
function useFailedLong(move: SyncStatus['move']): boolean {
  const since = useRef<number | null>(null);
  const [, again] = useState(0);
  if (!move) since.current = null;
  else if (move.step === 'failed') since.current ??= Date.now();
  else if (move.step === 'checking') since.current = null;
  const failing = move?.step === 'failed';
  const long = failing && (PREVIEW_FAILED || Date.now() - since.current! >= FAILED_SAY_MS);
  useEffect(() => {
    if (!failing || long) return;
    const timer = setTimeout(() => again((n) => n + 1), Math.max(0, since.current! + FAILED_SAY_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [failing, long]);
  return long;
}

interface Strip { key: string; icon: typeof Cloud; text: string; more?: string; children?: ReactNode }

export function HomeStrip() {
  const status = useSync((s) => s.status);
  const link = useCloudLink();
  const homeCloud = useHomeInCloud();
  const copy = useCopyOnly();
  const notNow = useHomeAsk((s) => s.notNow);
  // with the side panel shut (and on full pages) the card meets the window's edge, under Windows' and Linux's buttons
  const atEdge = useStore((s) => !s.rightOpen || s.settingsSection !== null || s.appsOpen || s.sideView !== null);
  const own = link.computer === 'cloud' && !link.team;
  // with nothing to show yet, the cloud's own pane says it and offers the copy (CloudPane)
  const shows = own && homeCloud && (link.ready || link.cached);
  const refused = link.conn === 'unauthorized' || link.conn === 'incompatible';
  const late = useHeldFor(shows && cloudOutOfReach(link), CONNECT_QUIET_MS);
  const move = moveLine(status, { failedLong: useFailedLong(status?.move), notNow });
  const mac = machineParams();

  const actions = (line: MoveLine): ReactNode => {
    switch (line.action) {
      case 'retry': return <Button size="sm" variant="ghost" icon={RotateCw} onClick={() => void askHome()}>{t('labib.cloudPane.tryAgain')}</Button>;
      case 'plans': return <Button size="sm" variant="ghost" onClick={() => ui.openSettings('billing', settingAnchorId(BILLING_PLANS_TITLE))}>{t('labib.app.home.plans')}</Button>;
      case 'ask': return (
        <span className="flex shrink-0 items-center gap-1">
          <Button size="xs" variant="primary" onClick={() => void askHome(true)}>{t('labib.app.home.askYes')}</Button>
          <Button size="sm" variant="ghost" onClick={() => useHomeAsk.setState({ notNow: true })}>{t('labib.app.home.askNo')}</Button>
        </span>
      );
      default: return null;
    }
  };

  const strip = ((): Strip | null => {
    if (shows && (late || refused)) return {
      key: 'reach', icon: Cloud, text: t('labib.app.home.unreachable'),
      children: (
        <>
          <Button size="sm" variant="secondary" onClick={readCopy}>{readCopyWords(status?.lastAt)}</Button>
          <Button size="sm" variant="ghost" icon={RotateCw} onClick={() => void switchComputer('cloud')}>{t('labib.cloudPane.tryAgain')}</Button>
        </>
      ),
    };
    if (move) return { key: 'move', icon: status?.move?.to === 'computer' ? Laptop : Cloud, text: move.text, ...(move.more ? { more: move.more } : {}), children: actions(move) };
    // on the way over, nothing to say yet
    if (!copy || link.switching) return null;
    const date = status?.lastAt ? dateWords(status.lastAt) : '';
    const home = status!.home!;
    if (home.where === 'computer') {
      const name = home.name ? iso(home.name) : '';
      const text = !name ? t('labib.app.home.copyElsewhere') : date ? t('labib.app.home.copyOther', { name, date }) : t('labib.app.home.copyOtherNoDate', { name });
      return { key: 'copy', icon: Laptop, text };
    }
    // the home is the cloud: it can't be reached, or (the plan over) everything is on its way back
    if (!homeCloud) return { key: 'copy', icon: Laptop, text: t('labib.app.home.copyBack', mac) };
    return {
      key: 'copy', icon: Laptop, text: date ? t('labib.app.home.copy', { date }) : t('labib.app.home.copyNoDate'),
      children: <Button size="sm" variant="ghost" icon={RotateCw} onClick={() => void switchComputer('cloud', undefined, { keep: 'place' })}>{t('labib.cloudPane.tryAgain')}</Button>,
    };
  })();

  return (
    <AnimatePresence initial={false}>
      {strip ? (
        <motion.div
          key="home"
          initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.25, ease: [0.25, 1, 0.5, 1] }}
          className="shrink-0 overflow-hidden"
        >
          {/* it wraps on a narrow window: the line, then its buttons */}
          <div role="status" data-home-strip={strip.key} style={atEdge ? { paddingInlineEnd: 'calc(16px + var(--wco-end))' } : undefined} className="hairline-b flex min-h-8 flex-wrap items-center justify-center gap-x-2 gap-y-1 bg-surface-2/60 px-4 py-1 text-center text-note text-fg-2">
            <span className="flex min-w-0 items-center gap-2">
              <Icon icon={strip.icon} size={13} className="shrink-0 text-muted" />
            <span className="min-w-0">{strip.text}{strip.more ? <span className="text-muted"> {strip.more}</span> : null}</span>
            </span>
            {strip.children}
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

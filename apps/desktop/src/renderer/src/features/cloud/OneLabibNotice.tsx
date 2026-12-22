/**
 * LABIB: the moment this computer and the person's cloud computer became one Labib (docs/SYNC-PLAN.md, Phase 5): a window
 * on the cloud computer comes back to this one, which has the same agents now, and a card says what became of the agents
 * that were here. It stays until read (`sync.seen`), also over a restart. Draws nothing itself.
 */
import { useEffect, useRef } from 'react';
import type { SyncStatus } from '@appubot/protocol';
import { t, machineParams } from '../../lib/i18n';
import { localGateway } from '../../lib/gateway';
import { dismissToast, pushToast, ui } from '../../lib/store';
import { ACCOUNT_BEFORE_TITLE, settingAnchorId } from '../settings/nav';
import { switchComputer, useCloudLink } from './cloudClient';
import { sameAsHereNow, useSync } from './oneLabib';

const ID = 'one-labib';

/** What the card says, or null when there is nothing (more) to tell. */
export function mergeNotice(status: SyncStatus | null): { title: string; body: string; backup: boolean } | null {
  const m = status?.one ? status.merged : undefined;
  if (!m || m.seen || m.kept === 'both') return null;
  const mac = machineParams();
  const body = m.kept === 'computer' ? t('labib.acct.oneNotice.computer', mac)
    : [t('labib.acct.oneNotice.cloud', mac), m.backup ? t('labib.acct.oneNotice.backup') : ''].filter(Boolean).join(' ');
  return { title: t('labib.acct.oneNotice.title'), body, backup: !!m.backup };
}

export function OneLabibNotice() {
  const status = useSync((s) => s.status);
  const was = useRef<boolean | null>(null);
  useEffect(() => {
    if (!status) return;
    const became = was.current === false && status.one;
    was.current = status.one;
    const link = useCloudLink.getState();
    if (became && sameAsHereNow() && link.computer === 'cloud' && !link.team) void switchComputer('local');
  }, [status]);

  const at = status?.merged?.at;
  const notice = mergeNotice(status);
  useEffect(() => {
    if (!notice) return;
    const seen = () => { dismissToast(ID); void localGateway().call('sync.seen', {}).catch(() => undefined); };
    pushToast({
      id: ID, source: ID, level: 'info', sticky: true, title: notice.title, body: notice.body, onClose: seen,
      actions: [
        ...(notice.backup ? [{ label: t('labib.acct.oneNotice.see'), onClick: () => { seen(); ui.openSettings('account', settingAnchorId(ACCOUNT_BEFORE_TITLE)); } }] : []),
        { label: t('labib.acct.oneNotice.ok'), primary: true, onClick: seen },
      ],
    });
  }, [at, !!notice]);
  return null;
}

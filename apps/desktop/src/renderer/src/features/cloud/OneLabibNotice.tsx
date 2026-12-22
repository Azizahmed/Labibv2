/**
 * LABIB: the moment this computer and the person's cloud computer became one Labib (docs/SYNC-PLAN.md, Phase 5): a window
 * on the cloud computer comes back to this one, which has the same agents now, and a card says what became of the agents
 * that were here. It stays until read (`sync.seen`), also over a restart. Draws nothing itself.
 */
import { useEffect, useRef } from 'react';
import type { SyncStatus } from '@appubot/protocol';
import { iso } from '@labib/ui/appWords';
import { t, machineParams } from '../../lib/i18n';
import { localGateway } from '../../lib/gateway';
import { dismissToast, pushToast, ui } from '../../lib/store';
import { ACCOUNT_BEFORE_TITLE, settingAnchorId } from '../settings/nav';
import { switchComputer, useCloudLink } from './cloudClient';
import { sameAsHereNow, useSync } from './oneLabib';
import { homeInCloud } from './homeView';
import { useCloud } from './cloudAccount';

const ID = 'one-labib';

/** how many names a line of the card holds before it counts the rest */
const NAMED = 3;
function listed(names: string[]): string {
  const list = names.slice(0, NAMED).join(t('labib.app.list.comma'));
  return names.length > NAMED ? t('labib.acct.oneNotice.more', { list, count: names.length - NAMED }) : list;
}

/** Both places' agents stayed: what the person may notice, a line for each kind there is. */
function changedLines(changed: NonNullable<NonNullable<SyncStatus['merged']>['changed']>): string[] {
  const pairs = (all: { from: string; to: string }[] | undefined) => (all ?? []).map((p) => t('labib.acct.oneNotice.pair', { from: iso(p.from), to: iso(p.to) }));
  const line = (key: string, names: string[]) => (names.length ? [t(key, { list: listed(names) })] : []);
  return [
    ...line('labib.acct.oneNotice.renamed', pairs(changed.agents)),
    ...line('labib.acct.oneNotice.routines', (changed.routines ?? []).map((n) => iso(n))),
    ...line('labib.acct.oneNotice.keys', pairs(changed.keys)),
  ];
}

/** What the card says, or null when there is nothing (more) to tell. */
export function mergeNotice(status: SyncStatus | null): { title: string; body: string; backup: boolean; lines?: string[] } | null {
  const m = status?.one ? status.merged : undefined;
  // `both` with nothing about it: the copies had met before
  if (!m || m.seen || (m.kept === 'both' && !m.changed)) return null;
  const mac = machineParams();
  if (m.kept === 'both') return { title: t('labib.acct.oneNotice.title'), body: t('labib.acct.oneNotice.both'), backup: !!m.backup, lines: changedLines(m.changed!) };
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
    // not with the home in the cloud: the window belongs there (HomeNotices)
    if (became && sameAsHereNow() && !homeInCloud(status, useCloud.getState().view) && link.computer === 'cloud' && !link.team) void switchComputer('local');
  }, [status]);

  const at = status?.merged?.at;
  const notice = mergeNotice(status);
  useEffect(() => {
    if (!notice) return;
    const seen = () => { dismissToast(ID); void localGateway().call('sync.seen', {}).catch(() => undefined); };
    pushToast({
      id: ID, source: ID, level: 'info', sticky: true, title: notice.title, body: notice.body, onClose: seen,
      ...(notice.lines?.length ? { lines: notice.lines } : {}),
      actions: [
        ...(notice.backup ? [{ label: t('labib.acct.oneNotice.see'), onClick: () => { seen(); ui.openSettings('account', settingAnchorId(ACCOUNT_BEFORE_TITLE)); } }] : []),
        { label: t('labib.acct.oneNotice.ok'), primary: true, onClick: seen },
      ],
    });
  }, [at, !!notice]);
  return null;
}

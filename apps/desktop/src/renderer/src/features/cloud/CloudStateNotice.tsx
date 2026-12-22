import { CreditCard } from '../../components/ui/icons';
import { Button } from '../../components/ui';
import { NoticeCard } from '../chat/NoticeCard';
import { ui, useStore } from '../../lib/store';
import { openBilling, useCloud } from './cloudAccount';
import { useCloudLink } from './cloudClient';
import { cloudPhase } from './cloudView';
import { exportOnlyText, onHoldText } from './names';
import { useAgentsComeBack } from './home'; // LABIB
// LABIB: the notices in the interface's language (labib.ft.cloud.*, ar-features)
import { t } from '@appubot/chat-core';

/**
 * Which notice the cloud's chat shows now (null: none), so ThreadView can slot it with the others. Waking or
 * connecting is never one: the chat shows what it has and messages queue (lib/connectionQuiet.ts); a computer that
 * hasn't answered in 30 s gets the strip at the top (CloudSyncStrip, ReconnectBanner).
 */
export function useCloudNoticeKind(): 'on-hold' | 'past-due' | 'export-only' | null {
  const onCloud = useCloudLink((s) => s.computer === 'cloud');
  const view = useCloud((s) => s.view);
  // what the computer itself says (SystemInfo.cloud) wins over the backend's last read
  const state = useStore((s) => s.system?.cloud?.state);
  if (!onCloud) return null;
  if (state && state !== 'ok') return state;
  const p = cloudPhase(view);
  if (p === 'on-hold' || p === 'past-due' || p === 'export-only') return p;
  return null;
}

/** Above the cloud's composer (plan §4.4): payment on hold, the plan ended; each with the one thing that helps. */
export function CloudStateNotice() {
  const kind = useCloudNoticeKind();
  const busy = useCloud((s) => s.busy);
  const keptUntil = useCloud((s) => s.view?.computer?.exportUntil ?? s.view?.account?.exportUntil);
  const team = useCloudLink((s) => s.team);
  const back = useAgentsComeBack(team); // LABIB
  // LABIB: paying again is in Settings (Update card); a team’s plan is its page’s
  const manage = () => { if (team) void openBilling(team); else ui.openSettings('billing'); };
  switch (kind) {
    case null: return null;
    case 'on-hold':
      return (
        <NoticeCard tone="danger" icon={CreditCard} title={t('labib.ft.cloud.onHoldTitle')} detail={onHoldText(keptUntil, Date.now(), back)}>
          <Button size="sm" variant="primary" loading={!!busy.portal} onClick={manage}>{t('labib.ft.cloud.manageBilling')}</Button>
        </NoticeCard>
      );
    case 'past-due':
      return (
        <NoticeCard tone="attention" icon={CreditCard} title={t('labib.ft.cloud.pastDueTitle')} detail={t('labib.ft.cloud.pastDueLine', { computer: t('labib.acct.yourComputerCap') })}>
          <Button size="sm" variant="primary" loading={!!busy.portal} onClick={manage}>{t('labib.ft.cloud.manageBilling')}</Button>
        </NoticeCard>
      );
    case 'export-only':
      return (
        <NoticeCard tone="attention" icon={CreditCard} title={t('labib.ft.cloud.endedTitle')} detail={exportOnlyText(undefined, back ? keptUntil : undefined, Date.now(), back)}>
          <Button size="sm" variant="primary" onClick={() => ui.openSettings('billing')}>{t('labib.ft.cloud.seePlans')}</Button>
        </NoticeCard>
      );
  }
}

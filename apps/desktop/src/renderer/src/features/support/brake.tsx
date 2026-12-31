/**
 * LABIB: Stop all agents (labib/packages/outward `Brake`), from Settings › General, the quick switcher and the account
 * menu; while they are stopped a card in the corner says so, with the way to start them again.
 */
import { useEffect, useState } from 'react';
import { t } from '@appubot/chat-core';
import { BrakeRows } from '@labib/ui/notices';
import { Button, Select } from '../../components/ui';
import { call } from '../../lib/actions';
import { rpc } from '../../lib/gateway';
import { dismissToast, pushToast, useStore } from '../../lib/store';
import { SettingRow, updateSettings } from '../settings/sections/shared';

const NOTICE = 'agents-stopped';

export const stopAllAgents = async (): Promise<void> => { await call('agents.stopAll', {}, { errorTitle: t('labib.brake.failed') }); };
export const startAgents = async (): Promise<void> => { await updateSettings({ agentsPaused: false }); };

export function BrakeSettings() {
  const paused = useStore((s) => !!s.settings?.agentsPaused);
  const limit = useStore((s) => s.settings?.dailyOwnRuns ?? 0);
  const [today, setToday] = useState<number | undefined>();
  const [busy, setBusy] = useState(false);
  // a computer from before the brake has no count to show
  useEffect(() => { let on = true; void rpc('agents.brake').then((r) => { if (on) setToday(r.today); }, () => undefined); return () => { on = false; }; }, [paused, limit]);
  const run = async (fn: () => Promise<void>): Promise<void> => { setBusy(true); try { await fn(); } finally { setBusy(false); } };
  return (
    <BrakeRows
      kit={{ SettingRow, Select, Button }} paused={paused} limit={limit} today={today} busy={busy}
      onStop={() => void run(stopAllAgents)} onStart={() => void run(startAgents)} onLimit={(dailyOwnRuns) => void updateSettings({ dailyOwnRuns })}
    />
  );
}

/** Says the agents are stopped, for as long as they are and until it is closed. It draws nothing itself. */
export function BrakeNotice() {
  const paused = useStore((s) => !!s.settings?.agentsPaused);
  useEffect(() => {
    if (!paused) return;
    pushToast({
      id: NOTICE, source: NOTICE, level: 'warning', sticky: true, title: t('labib.brake.stopped'), body: t('labib.brake.stopped.desc'),
      actions: [{ label: t('labib.brake.start.go'), primary: true, onClick: () => void startAgents() }],
    });
    return () => dismissToast(NOTICE);
  }, [paused]);
  return null;
}

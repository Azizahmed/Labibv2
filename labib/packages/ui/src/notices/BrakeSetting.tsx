/**
 * Settings › General: Stop all agents (or start them again), and the day's limit on automatic work
 * (`Settings.agentsPaused`, `Settings.dailyOwnRuns`, labib/packages/outward `Brake`). Drawn with the settings page's own
 * parts, which General.tsx hands in (as UndoSetting.tsx is).
 */
import type { ComponentType, ReactNode } from 'react';
import { DAILY_OWN_RUNS_CHOICES } from '@appubot/protocol';
import { t } from '@appubot/chat-core';
import type { RestKit } from '../RestSetting';

type ButtonKit = ComponentType<{ size?: 'sm'; variant?: 'outline' | 'primary'; loading?: boolean; onClick: () => void; children: ReactNode }>;

/** the limits offered: the usual ones, and the one saved if it is another */
export function dailyChoices(current: number): number[] {
  return [...new Set<number>([...DAILY_OWN_RUNS_CHOICES, current])].sort((a, b) => a - b);
}
export const dailyLabel = (n: number): string => (n ? t('labib.brake.limit.n', { n }) : t('labib.brake.limit.none'));

export function BrakeRows({ kit, paused, limit, today, busy, onStop, onStart, onLimit }: {
  kit: Pick<RestKit, 'SettingRow' | 'Select'> & { Button: ButtonKit };
  paused: boolean; limit: number;
  /** how many ran by themselves today; undefined: not known (yet, or to an older computer) */
  today?: number | undefined;
  busy?: boolean; onStop: () => void; onStart: () => void; onLimit: (n: number) => void;
}) {
  const { SettingRow, Select, Button } = kit;
  return (
    <>
      <SettingRow title={paused ? t('labib.brake.stopped') : t('labib.brake.stop')} description={paused ? t('labib.brake.stopped.desc') : t('labib.brake.stop.desc')}>
        {paused
          ? <Button size="sm" variant="primary" {...(busy ? { loading: true } : {})} onClick={onStart}>{t('labib.brake.start.go')}</Button>
          : <Button size="sm" variant="outline" {...(busy ? { loading: true } : {})} onClick={onStop}>{t('labib.brake.stop.go')}</Button>}
      </SettingRow>
      <SettingRow title={t('labib.brake.limit')} description={<>{t('labib.brake.limit.desc')}{today === undefined ? null : <> {t('labib.brake.limit.today', { n: today })}</>}</>}>
        <Select fit aria-label={t('labib.brake.limit')} value={String(limit)} onChange={(e: { target: { value: string } }) => onLimit(Number(e.target.value))}>
          {dailyChoices(limit).map((n) => <option key={n} value={n}>{dailyLabel(n)}</option>)}
        </Select>
      </SettingRow>
    </>
  );
}

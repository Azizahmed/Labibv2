/**
 * Settings › General › Memory: "Rest when idle" (labib/packages/hibernate), this computer's own setting
 * (`Settings.rest`). Drawn with the settings page's own parts, which General.tsx hands in (as ChatChannels.tsx does).
 */
import type { ComponentType, ReactNode } from 'react';
import { REST_AFTER_CHOICES, type Settings } from '@appubot/protocol';
import { t } from '@appubot/chat-core';

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface RestKit {
  SettingsGroup: ComponentType<{ title?: string; description?: ReactNode; children: ReactNode }>;
  SettingRow: ComponentType<{ title: ReactNode; description?: ReactNode; children?: ReactNode }>;
  Switch: ComponentType<{ checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }>;
  Select: ComponentType<any>;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

type Rest = Settings['rest'];

/** the delays offered: the usual ones, and the one saved if it is another */
export function restChoices(current: number): number[] {
  return [...new Set<number>([...REST_AFTER_CHOICES, current])].sort((a, b) => a - b);
}

export function restLabel(minutes: number): string {
  const key = `labib.rest.after.${minutes}`;
  const s = t(key);
  return s === key ? `${minutes} min` : s;
}

export function RestGroup({ kit, rest, onChange }: { kit: RestKit; rest: Rest; onChange: (rest: Rest) => void }) {
  const { SettingsGroup, SettingRow, Switch, Select } = kit;
  return (
    <SettingsGroup title={t('labib.rest.group')}>
      <SettingRow title={t('labib.rest.title')} description={<>{t('labib.rest.desc')} <span className="mt-1 block">{t('labib.rest.slack')}</span></>}>
        <Switch label={t('labib.rest.title')} checked={rest.enabled} onChange={(enabled) => onChange({ ...rest, enabled })} />
      </SettingRow>
      {rest.enabled ? (
        <SettingRow title={t('labib.rest.delay')} description={t('labib.rest.delay.desc')}>
          <Select fit aria-label={t('labib.rest.delay')} value={String(rest.afterMinutes)} onChange={(e: { target: { value: string } }) => onChange({ ...rest, afterMinutes: Number(e.target.value) })}>
            {restChoices(rest.afterMinutes).map((m) => <option key={m} value={m}>{restLabel(m)}</option>)}
          </Select>
        </SettingRow>
      ) : null}
    </SettingsGroup>
  );
}

/**
 * Settings › General: how long a bot's outward actions wait with Undo (`Settings.undoSeconds`, labib/packages/outward).
 * Drawn with the settings page's own parts, which General.tsx hands in (as RestSetting.tsx is).
 */
import { UNDO_SECONDS_CHOICES } from '@appubot/protocol';
import { t } from '@appubot/chat-core';
import type { RestKit } from '../RestSetting';

/** the lengths offered: the usual ones, and the one saved if it is another */
export function undoChoices(current: number): number[] {
  return [...new Set<number>([...UNDO_SECONDS_CHOICES, current])].sort((a, b) => a - b);
}

export function undoLabel(seconds: number): string {
  const key = `labib.undo.after.${seconds}`;
  const s = t(key);
  return s === key ? `${seconds} s` : s;
}

export function UndoSettingRow({ kit, seconds, onChange }: { kit: Pick<RestKit, 'SettingRow' | 'Select'>; seconds: number; onChange: (seconds: number) => void }) {
  const { SettingRow, Select } = kit;
  return (
    <SettingRow title={t('labib.undo.title')} description={t('labib.undo.desc')}>
      <Select fit aria-label={t('labib.undo.title')} value={String(seconds)} onChange={(e: { target: { value: string } }) => onChange(Number(e.target.value))}>
        {undoChoices(seconds).map((s) => <option key={s} value={s}>{undoLabel(s)}</option>)}
      </Select>
    </SettingRow>
  );
}

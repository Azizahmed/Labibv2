/** React's side of the phone's workspaces: what the switcher shows, and a mark's spoken name. */
import { useMemo } from 'react';
import { MARK_COLOURS, MARK_PATTERNS, type Mark } from '@labib/workspaces/marks';
import { activeComputer } from '../core/computers';
import type { MessageKey } from '../core/i18n';
import { shownWorkspace, type Shown } from '../core/workspaces';
import { useApp, type Words } from './hooks';

/** what the switcher shows for the computer on screen (read from the model's parts, so each slice stays the same object) */
export function useShown(): Shown {
  const ws = useApp((m) => m.workspaces);
  const computers = useApp((m) => m.computers);
  return useMemo(() => shownWorkspace(ws, computers.computers, activeComputer(computers)?.id ?? null), [ws, computers]);
}

/** a mark's spoken name ("Amber, Diamond") */
export function markLabel(t: Words['t'], m: Pick<Mark, 'colour' | 'pattern'>): string {
  const colour = MARK_COLOURS[m.colour]?.id ?? MARK_COLOURS[0]!.id;
  const pattern = MARK_PATTERNS[m.pattern]?.id ?? MARK_PATTERNS[0]!.id;
  return t('ws.mark.label', { colour: t(`ws.colour.${colour}` as MessageKey), pattern: t(`ws.pattern.${pattern}` as MessageKey) });
}

/** React's side of the phone's workspaces: what the switcher shows. */
import { useMemo } from 'react';
import { activeComputer } from '../core/computers';
import { shownWorkspace, type Shown } from '../core/workspaces';
import { useApp } from './hooks';

/** what the switcher shows for the computer on screen (read from the model's parts, so each slice stays the same object) */
export function useShown(): Shown {
  const ws = useApp((m) => m.workspaces);
  const computers = useApp((m) => m.computers);
  return useMemo(() => shownWorkspace(ws, computers.computers, activeComputer(computers)?.id ?? null), [ws, computers]);
}

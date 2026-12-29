/**
 * LABIB: the Marketplace's Agents opened on one ready-made team, from the website's "Hire the team"
 * (`labib://hire?team=<id>`). The team asked for waits here until the window shows an app to open it in: a launch by the
 * link finds the window still loading, or on its way to a cloud computer.
 */
import { create } from 'zustand';
import { ui } from '../../lib/store';

/** `wanted`: asked for, not opened yet; `shown`: the team whose brief MarketAgents opens, once */
export const useMarketTeam = create<{ wanted: string | null; shown: string | null }>()(() => ({ wanted: null, shown: null }));

export const askForTeam = (id: string): void => useMarketTeam.setState({ wanted: id });

/** the Marketplace's Agents, on the team that waits (nothing when none does) */
export function openWantedTeam(): void {
  const { wanted } = useMarketTeam.getState();
  if (!wanted) return;
  useMarketTeam.setState({ wanted: null, shown: wanted });
  ui.openApps('agents');
}

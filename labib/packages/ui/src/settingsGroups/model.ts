/**
 * Settings in four sections (the owner's ask, 2026-12-04): the menu down Settings' side has one row per section, and a
 * section's pages are tabs across the top of its page. The pages keep their ids (`ui.openSettings('voice')`, the
 * search, the rail's Usage, Billing's links), so every link that opened a page opens its section on that tab.
 *
 * The tabs the owner listed come first, in his order; a page he did not list sits after them in the closest section
 * (Team and Workspace under Account & administration, Transfer under Integrations & data). Which tabs show on this
 * computer (Team only on a team, Computer use only where it exists…) is the window's to say (`shown`).
 */
import { t } from '@appubot/chat-core';

export type SettingsGroupId = 'general' | 'account' | 'agents' | 'integrations';

export interface SettingsGroup {
  id: SettingsGroupId;
  /** the section's pages, as tabs, in order (Settings' page ids) */
  tabs: readonly string[];
}

export const SETTINGS_GROUPS: readonly SettingsGroup[] = [
  { id: 'general', tabs: ['general', 'appearance', 'about', 'whats-new'] },
  // Team (only on a team) and the workspace's own page (only where this computer keeps workspaces): the people and
  // who administers them, after the four the owner listed
  { id: 'account', tabs: ['account', 'billing', 'usage', 'permissions', 'team', 'workspace'] },
  // "Agents" is the page whose id is `providers`; "Computer use" is `computer`
  // Folders: the folders agents may open on this computer (labib/packages/file-access), after the pages the owner listed
  { id: 'agents', tabs: ['providers', 'instructions', 'voice', 'computer', 'folders'] },
  // "Telegram" is `channels`; Transfer (bots from this Mac to the cloud computer on screen) beside Import
  // Shared pages (the links bots shared, a cloud computer's alone) last, after the pages the owner listed
  { id: 'integrations', tabs: ['apps', 'channels', 'devices', 'vault', 'storage', 'import', 'transfer', 'shares'] },
];

/** the section's name, in the interface's language */
export const settingsGroupLabel = (id: SettingsGroupId): string => t(`labib.settings.group.${id}`);

/** the section a page is a tab of (null for a page no section has) */
export function settingsGroupOf(page: string): SettingsGroup | null {
  return SETTINGS_GROUPS.find((g) => g.tabs.includes(page)) ?? null;
}

/** the section's tabs that show here */
export function settingsGroupTabs(id: SettingsGroupId, shown: (page: string) => boolean = () => true): string[] {
  return (SETTINGS_GROUPS.find((g) => g.id === id)?.tabs ?? []).filter(shown);
}

/* the last tab open in each section, kept in the window's storage (outlives a restart and a workspace switch) */
export const LAST_TAB_KEY = 'labib.settings.lastTab';

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;
const storage = (): Storage | null => {
  try { return (globalThis as { localStorage?: Storage }).localStorage ?? null; } catch { return null; }
};
const read = (): Partial<Record<SettingsGroupId, string>> => {
  try {
    const kept = JSON.parse(storage()?.getItem(LAST_TAB_KEY) ?? '{}') as unknown;
    return kept && typeof kept === 'object' ? kept as Partial<Record<SettingsGroupId, string>> : {};
  } catch { return {}; }
};
let last = read();

/** keep `page` as its section's last tab */
export function rememberSettingsTab(page: string): void {
  const group = settingsGroupOf(page);
  if (!group || last[group.id] === page) return;
  last = { ...last, [group.id]: page };
  try { storage()?.setItem(LAST_TAB_KEY, JSON.stringify(last)); } catch { /* storage unavailable: this session only */ }
}

/** reads the kept tabs again (tests, and a window whose storage changed under it) */
export function reloadSettingsTabs(): void { last = read(); }

/** the page a section opens on: its last tab while that still shows here, else its first that does */
export function settingsGroupEntry(id: SettingsGroupId, shown: (page: string) => boolean = () => true): string {
  const tabs = settingsGroupTabs(id, shown);
  const kept = last[id];
  return kept && tabs.includes(kept) ? kept : tabs[0] ?? SETTINGS_GROUPS.find((g) => g.id === id)!.tabs[0]!;
}

/**
 * The tab a key moves to in a row of `count` tabs from `at` (null: not a tab key): the arrows step along the row and
 * go round its ends, the way it reads (in Arabic → is the previous tab); Home and End take the first and the last.
 */
export function settingsTabKey(key: string, at: number, count: number, rtl: boolean): number | null {
  if (count <= 0) return null;
  const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
  const back = rtl ? 'ArrowRight' : 'ArrowLeft';
  if (key === forward) return (at + 1) % count;
  if (key === back) return (at - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

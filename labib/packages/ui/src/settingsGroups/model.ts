/**
 * Settings' four groups (the owner's ask, 2026-12-04; wave 3, #4): Settings is a page in the main area, and the column
 * down its start side lists every page directly under its group's heading. There are no tabs and no section rows any
 * more: a page is one press away. The pages keep their ids (`ui.openSettings('voice')`, the search, the rail's Usage,
 * Billing's links), so every link that opened a page still opens it.
 *
 * The pages the owner listed come first, in his order; a page he did not list sits after them in the closest group
 * (Team under Account & administration, Transfer under Integrations & data). Which pages show on this computer (Team
 * only on a team, Computer use only where it exists…) is the window's to say (`shown`).
 */
import { t } from '@appubot/chat-core';

export type SettingsGroupId = 'general' | 'agents' | 'integrations' | 'account';

export interface SettingsGroup {
  id: SettingsGroupId;
  /** the group's pages, in order (Settings' page ids) */
  pages: readonly string[];
}

export const SETTINGS_GROUPS: readonly SettingsGroup[] = [
  // About sits alone under the groups (SETTINGS_FOOT_PAGE), and What's new is a part of it (wave 5, #7 and #11)
  { id: 'general', pages: ['general', 'appearance', 'keyboard'] },
  // "Agents" is the page whose id is `providers`; Photos: photos by API; "Computer use" is `computer`; Folders: the folders agents may open
  { id: 'agents', pages: ['providers', 'instructions', 'voice', 'photos', 'computer', 'folders'] },
  // "Connectivity" is `channels`; Shared pages (a cloud computer's alone) after Import as he listed them, then Transfer
  // (bots from this Mac to the cloud computer on screen)
  { id: 'integrations', pages: ['apps', 'channels', 'devices', 'vault', 'storage', 'backups', 'api', 'import', 'shares', 'transfer'] },
  // the workspace's own page (only where this computer keeps workspaces), then Team (only on a team)
  { id: 'account', pages: ['account', 'billing', 'usage', 'permissions', 'workspace', 'team'] },
];

/**
 * The page that sits alone at the very bottom of the column, outside the four groups and set apart from them (the
 * owner's ask, wave 5 #11): About, which holds What's new and the credits too (#7).
 */
export const SETTINGS_FOOT_PAGE = 'about';

/** the group's name, in the interface's language */
export const settingsGroupLabel = (id: SettingsGroupId): string => t(`labib.settings.group.${id}`);

/** the group a page is in (null for a page no group has: About, at the foot) */
export function settingsGroupOf(page: string): SettingsGroup | null {
  return SETTINGS_GROUPS.find((g) => g.pages.includes(page)) ?? null;
}

/** the group's pages that show here */
export function settingsGroupPages(id: SettingsGroupId, shown: (page: string) => boolean = () => true): string[] {
  return (SETTINGS_GROUPS.find((g) => g.id === id)?.pages ?? []).filter(shown);
}

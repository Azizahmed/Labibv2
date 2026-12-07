// LABIB: Settings in four sections, each a page with its pages as tabs across the top (@labib/ui/settingsGroups): every
// page Settings had still opens, on its section and tab, from the menu, the search and every link that opened it.
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { SETTINGS_GROUPS, settingsGroupOf } from '@labib/ui/settingsGroups';
import { SETTINGS_PAGES, SETTINGS_SEARCH_ENTRIES, BILLING_PLANS_TITLE, PERMISSIONS_TITLE, settingAnchorId, teamInviteTarget } from './nav';
import { settingRows } from './settingsSearch';
import { getState, ui, type SettingsSection } from '../../lib/store';

/** where Settings is open: its section and tab */
const at = () => {
  const s = getState().settingsSection;
  return [s ? settingsGroupOf(s)?.id : null, s] as const;
};

describe('the four sections', () => {
  it('give every page Settings has one section and one tab', () => {
    const tabs = SETTINGS_GROUPS.flatMap((g) => g.tabs);
    expect([...tabs].sort()).toEqual(SETTINGS_PAGES.map((p) => p.id).sort());
    for (const p of SETTINGS_PAGES) expect(settingsGroupOf(p.id), p.id).not.toBeNull();
  });

  it('put the owner’s tabs under his sections, by their names', () => {
    const label = (id: string) => SETTINGS_PAGES.find((p) => p.id === id)!.label;
    const named = (g: string) => SETTINGS_GROUPS.find((x) => x.id === g)!.tabs.map(label);
    expect(named('general')).toEqual(['General', 'Appearance', 'About', 'What’s new']);
    expect(named('account').slice(0, 4)).toEqual(['Account', 'Billing', 'Usage', 'Permissions']);
    expect(named('agents')).toEqual(['Agents', 'Instructions', 'Voice', 'Computer use', 'Folders']); // LABIB: Folders, the folders agents may use
    expect(named('integrations').slice(0, 6)).toEqual(['Apps', 'Connectivity', 'Devices', 'Vault', 'Storage', 'Import']); // LABIB: Telegram's page is Connectivity (wave 2, #12)
  });

  it('take every search result to a page on a tab', () => {
    for (const e of SETTINGS_SEARCH_ENTRIES) expect(settingsGroupOf(e.section), e.title).not.toBeNull();
    for (const r of settingRows()) expect(settingsGroupOf(r.section), r.key).not.toBeNull();
  });
});

describe('links into Settings', () => {
  it('land on their section and tab', () => {
    const open = (section: Parameters<typeof ui.openSettings>[0], target?: string) => { ui.openSettings(section, target); return [...at(), getState().settingsTarget]; };
    // ⌘, and the menu's Settings
    expect(open(undefined)).toEqual(['general', 'general', null]);
    // the chat's "Open permissions", Teach mode's Set up, a bot's panel
    expect(open('permissions', settingAnchorId(PERMISSIONS_TITLE))).toEqual(['account', 'permissions', 'setting-permissions']);
    // the rail's Usage
    expect(open('usage')).toEqual(['account', 'usage', null]);
    // the plan's links (Billing › Plans), and the old Cloud page
    expect(open('billing', settingAnchorId(BILLING_PLANS_TITLE))).toEqual(['account', 'billing', 'setting-plans']);
    expect(open('cloud')).toEqual(['account', 'billing', null]);
    // Invite teammates, and Workspace settings from the workspace switcher
    expect(open('team', teamInviteTarget('Studio'))).toEqual(['account', 'team', 'invite:Studio']);
    expect(open('workspace')).toEqual(['account', 'workspace', null]);
    // Sign in / Use your own account / an agent's page (Settings › Agents › <agent>), Voice, Computer use
    expect(open('providers')).toEqual(['agents', 'providers', null]);
    expect(open('voice')).toEqual(['agents', 'voice', null]);
    expect(open('computer')).toEqual(['agents', 'computer', null]);
    // Telegram's Set up, Import from the suggestions, the Vault, Transfer
    expect(open('channels')).toEqual(['integrations', 'channels', null]);
    expect(open('import')).toEqual(['integrations', 'import', null]);
    expect(open('vault', 'setting-saved-items')).toEqual(['integrations', 'vault', 'setting-saved-items']);
    expect(open('transfer')).toEqual(['integrations', 'transfer', null]);
    ui.closeSettings();
  });

  it('name only pages a section has, wherever they are in the app', () => {
    // every `openSettings('<page>')` in the window's code (QuickSwitcher, Sidebar, the chat, the cloud's notices…)
    const root = join(__dirname, '../..');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)) files.push(p);
      }
    };
    walk(root);
    const ids = new Set<string>();
    for (const f of files) for (const m of readFileSync(f, 'utf8').matchAll(/ui\.openSettings\('([a-z-]+)'/g)) ids.add(m[1]!);
    expect(ids.size).toBeGreaterThan(8);
    for (const id of ids) {
      ui.openSettings(id as SettingsSection);
      expect(at()[0], id).not.toBeNull();
    }
    ui.closeSettings();
  });
});

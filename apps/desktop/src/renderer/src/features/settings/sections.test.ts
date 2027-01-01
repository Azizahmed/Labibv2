// LABIB: Settings in four groups, every page listed under its group's heading in Settings' column (@labib/ui/settingsGroups,
// wave 3 #4): every page Settings had still opens, in its group, from the column, the search and every link that opened it.
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { SETTINGS_FOOT_PAGE, SETTINGS_GROUPS, settingsGroupOf as groupOf } from '@labib/ui/settingsGroups';
import { SETTINGS_PAGES, SETTINGS_SEARCH_ENTRIES, BILLING_PLANS_TITLE, PERMISSIONS_TITLE, settingAnchorId, teamInviteTarget } from './nav';
import { settingRows } from './settingsSearch';
import { getState, ui, type SettingsSection } from '../../lib/store';

/** a page's place in the column: its group, or the foot for About (alone under the groups, wave 5 #11) */
const settingsGroupOf = (page: string) => groupOf(page) ?? (page === SETTINGS_FOOT_PAGE ? { id: 'foot' } : null);

/** where Settings is open: its group and page */
const at = () => {
  const s = getState().settingsSection;
  return [s ? settingsGroupOf(s)?.id : null, s] as const;
};

describe('the four groups', () => {
  it('give every page Settings has one group, About its own place at the foot', () => {
    const pages = [...SETTINGS_GROUPS.flatMap((g) => g.pages), SETTINGS_FOOT_PAGE];
    expect([...pages].sort()).toEqual(SETTINGS_PAGES.map((p) => p.id).sort());
    for (const p of SETTINGS_PAGES) expect(settingsGroupOf(p.id), p.id).not.toBeNull();
  });

  it('put the owner’s pages under his groups, by their names, in his order', () => {
    const label = (id: string) => SETTINGS_PAGES.find((p) => p.id === id)!.label;
    const named = (g: string) => SETTINGS_GROUPS.find((x) => x.id === g)!.pages.map(label);
    // About moved to the foot, What's new into About (wave 5 #7, #11)
    expect(named('general')).toEqual(['General', 'Appearance']);
    expect(named('account')).toEqual(['Account', 'Billing', 'Usage', 'Workspace', 'Team']);
    expect(named('agents')).toEqual(['Engines', 'Instructions', 'Voice']);
    // LABIB: Telegram's page is Connectivity (wave 2, #12); Shared pages after Import, then any other page
    expect(named('integrations')).toEqual(['Apps', 'Connectivity', 'Devices']);
    // the rest waits folded under Advanced
    expect(named('advanced')).toEqual(['Permissions', 'Computer use', 'Folders', 'Vault', 'Shared pages', 'Storage', 'Backups', 'Import', 'Transfer', 'Photos', 'API', 'Keyboard']);
  });

  it('take every search result to a page in a group', () => {
    for (const e of SETTINGS_SEARCH_ENTRIES) expect(settingsGroupOf(e.section), e.title).not.toBeNull();
    for (const r of settingRows()) expect(settingsGroupOf(r.section), r.key).not.toBeNull();
  });
});

describe('links into Settings', () => {
  it('land on their group and page', () => {
    const open = (section: Parameters<typeof ui.openSettings>[0], target?: string) => { ui.openSettings(section, target); return [...at(), getState().settingsTarget]; };
    // ⌘, and the menu's Settings
    expect(open(undefined)).toEqual(['general', 'general', null]);
    // the chat's "Open permissions", Teach mode's Set up, a bot's panel
    expect(open('permissions', settingAnchorId(PERMISSIONS_TITLE))).toEqual(['advanced', 'permissions', 'setting-permissions']);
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
    expect(open('computer')).toEqual(['advanced', 'computer', null]);
    // Telegram's Set up, Import from the suggestions, the Vault, Transfer
    expect(open('channels')).toEqual(['integrations', 'channels', null]);
    expect(open('import')).toEqual(['advanced', 'import', null]);
    expect(open('vault', 'setting-saved-items')).toEqual(['advanced', 'vault', 'setting-saved-items']);
    expect(open('transfer')).toEqual(['advanced', 'transfer', null]);
    // About from the tray, and its What's new part from the tray's What's New and old links (wave 5 #7)
    expect(open('about')).toEqual(['foot', 'about', null]);
    expect(open('whats-new')).toEqual(['foot', 'about', 'setting-what-s-new']);
    ui.closeSettings();
  });

  it('name only pages a group has, wherever they are in the app', () => {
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

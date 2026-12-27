import { describe, expect, it } from 'vitest';
import { SETTINGS_NAV_GROUPS, SETTINGS_NAV_ITEMS, SETTINGS_PAGES, SETTINGS_SEARCH_ENTRIES, VAULT_TITLE, WHATS_NEW_TITLE, settingAnchorId, settingsNavItem } from './nav';
import { searchSettings, settingRows } from './settingsSearch';
import { WHATS_NEW_ANCHOR, getState, ui } from '../../lib/store';

/** Settings' search as the overlay and the palette run it: pages and settings, the palette's ranking */
const rankSettingsSearch = (query: string, limit: number) => searchSettings(settingRows(), query).slice(0, limit).map((r) => ({ section: r.section, title: r.label }));

describe('settings nav', () => {
  it('puts every section in a known group', () => {
    const groups = new Set(SETTINGS_NAV_GROUPS.map((g) => g.id));
    expect(SETTINGS_NAV_ITEMS.every((s) => groups.has(s.group))).toBe(true);
    expect(new Set(SETTINGS_NAV_ITEMS.map((s) => s.id)).size).toBe(SETTINGS_NAV_ITEMS.length);
  });

  it('gives every page a row of its own, in the order of the groups', () => {
    const rows = SETTINGS_NAV_ITEMS.map((s) => s.id);
    for (const p of SETTINGS_PAGES) if (p.id !== 'computer' || rows.includes('computer')) expect(rows, p.id).toContain(p.id);
    expect(rows.length).toBe(SETTINGS_PAGES.length - (rows.includes('computer') ? 0 : 1));
    const order = SETTINGS_NAV_GROUPS.map((g) => g.id);
    const groups = SETTINGS_NAV_ITEMS.map((s) => order.indexOf(s.group));
    expect(groups).toEqual([...groups].sort((a, b) => a - b));
    // every search entry lands on a page with its own row
    for (const e of SETTINGS_SEARCH_ENTRIES) if (e.section !== 'computer' || rows.includes('computer')) expect(rows, e.title).toContain(e.section);
  });

  it('puts the pages that were tabs on rows of their own', () => {
    const row = (id: string) => SETTINGS_NAV_ITEMS.find((s) => s.id === id);
    expect(['vault', 'usage', 'instructions', 'permissions'].map((id) => [row(id)?.id, row(id)?.label])).toEqual([
      ['vault', 'Vault'], ['usage', 'Usage'], ['instructions', 'Instructions'], ['permissions', 'Permissions'],
    ]);
    expect(row('vault')?.icon).toBe(SETTINGS_PAGES.find((p) => p.id === 'vault')?.icon);
    // Apps › Vault is the Vault row now
    expect(settingsNavItem('vault').id).toBe('vault');
    expect(settingsNavItem('usage').id).toBe('usage');
  });

  it('has no What’s new page or row: it is About’s own part, found there by the search (wave 5 #7)', () => {
    expect(SETTINGS_PAGES.map((p) => p.id)).not.toContain('whats-new');
    expect(SETTINGS_NAV_ITEMS.map((s) => s.id)).not.toContain('whats-new');
    expect(SETTINGS_SEARCH_ENTRIES.find((e) => e.title === WHATS_NEW_TITLE)?.section).toBe('about');
    // the store's anchor for the old page id is About's What's new part
    expect(WHATS_NEW_ANCHOR).toBe(settingAnchorId(WHATS_NEW_TITLE));
    const found = searchSettings(settingRows(), 'release notes')[0];
    expect(found).toMatchObject({ section: 'about', anchor: WHATS_NEW_ANCHOR });
  });

  it('opens the old routes on their pages', () => {
    ui.openSettings('vault', settingAnchorId(VAULT_TITLE));
    expect([getState().settingsSection, getState().settingsTarget]).toEqual(['vault', 'setting-saved-items']);
    // the tray's What's New and old links: About, at its What's new part
    ui.openSettings('whats-new');
    expect([getState().settingsSection, getState().settingsTarget]).toEqual(['about', WHATS_NEW_ANCHOR]);
    // the old Cloud page is Billing
    ui.openSettings('cloud');
    expect(getState().settingsSection).toBe('billing');
    ui.closeSettings();
  });

  it('slugs titles into stable anchors', () => {
    expect(settingAnchorId("Show the bot's cursor")).toBe('setting-show-the-bot-s-cursor');
    expect(settingAnchorId('macOS permissions')).toBe('setting-macos-permissions');
    expect(new Set(SETTINGS_SEARCH_ENTRIES.map((e) => settingAnchorId(e.title))).size).toBe(SETTINGS_SEARCH_ENTRIES.length);
  });
});

describe('settings search', () => {
  it('returns nothing for a blank query', () => {
    expect(rankSettingsSearch('  ', 10)).toEqual([]);
  });

  it('ranks title prefixes over word matches over keywords', () => {
    expect(rankSettingsSearch('color', 10).map((e) => e.title)[0]).toBe('Color scheme');
    // a keyword still finds it
    expect(rankSettingsSearch('theme', 10).map((e) => e.title)).toContain('Color scheme');
    expect(rankSettingsSearch('notif', 10).map((e) => e.title)).toEqual(['Desktop notifications', 'Phone notifications', 'Permissions', 'General']);
    expect(rankSettingsSearch('botfather', 10).map((e) => e.title)).toEqual(['Bot token']);
    expect(rankSettingsSearch('tailnet', 10).map((e) => e.title)).toEqual(['Tailscale']);
  });

  it('falls back to the section name and honours the limit', () => {
    expect(rankSettingsSearch('telegram', 3).every((e) => e.section === 'channels')).toBe(true);
    expect(rankSettingsSearch('telegram', 3)).toHaveLength(3);
  });
});

describe('the groups', () => {
  it('are named for what is in them, the account first and the app last', () => {
    // LABIB: the workspace on screen heads the list (@labib/ui/workspaces), beside the account
    expect(SETTINGS_NAV_GROUPS.map((g) => g.id)[0]).toBe('workspace');
    expect(SETTINGS_NAV_GROUPS.slice(1).map((g) => [g.id, g.label])).toEqual([['account', 'Account'], ['ai', 'AI'], ['connections', 'Connections'], ['computer', 'Computer'], ['app', 'App']]);
    const group = (id: string) => settingsNavItem(id as never).group;
    expect(['providers', 'usage', 'instructions', 'voice'].map(group)).toEqual(['ai', 'ai', 'ai', 'ai']);
    expect(['apps', 'vault', 'channels', 'devices', 'transfer', 'import'].map(group)).toEqual(Array(6).fill('connections'));
    expect(['general', 'permissions', 'storage'].map(group)).toEqual(Array(3).fill('computer'));
    expect(['appearance', 'about'].map(group)).toEqual(Array(2).fill('app'));
  });
});

describe('voice settings', () => {
  it('has its own row under AI', () => {
    expect(SETTINGS_NAV_ITEMS.find((s) => s.id === 'voice')?.group).toBe('ai');
  });

  it('finds its rows', () => {
    // LABIB: the rows people get (dictation, the language you speak, live calls: item 83); no model or voice is named
    expect(rankSettingsSearch('hearing', 1)[0]).toMatchObject({ section: 'voice', title: 'Dictation' });
    expect(rankSettingsSearch('arabic', 10).map((e) => e.title)).toContain('The language you speak');
    // LABIB: the minutes left, with buying more (Billing), then the calls that use them
    expect(rankSettingsSearch('minutes', 2).map((e) => e.title)).toEqual(['Photos and voice minutes', 'Live calls']);
    for (const gone of ['whisper', 'kokoro', 'parakeet', 'supertonic']) expect(rankSettingsSearch(gone, 10).filter((e) => e.section === 'voice')).toEqual([]);
    expect(rankSettingsSearch('telegram voice', 10).map((e) => e.title)).toEqual(['Answer voice messages with voice']);
    expect(rankSettingsSearch('voice replies', 10).map((e) => e.title).sort()).toEqual(['Answer voice messages with voice', 'Live calls']);
    // LABIB (item 83): dictation and live calls are found by what people call them
    expect(rankSettingsSearch('live call', 1)[0]).toMatchObject({ section: 'voice', title: 'Live calls' });
    expect(rankSettingsSearch('dictation', 1)[0]).toMatchObject({ section: 'voice', title: 'Dictation' });
  });
});

describe('account, billing and team', () => {
  it('lead the sidebar as You, and Cloud is gone as a tab', () => {
    expect(SETTINGS_NAV_ITEMS.filter((s) => s.group === 'account').map((s) => [s.id, s.label])).toEqual([['account', 'Account'], ['billing', 'Billing'], ['team', 'Team']]);
    expect(SETTINGS_NAV_ITEMS.some((s) => (s.id as string) === 'cloud' || /cloud/i.test(s.label) || /Labib Cloud/.test(s.description))).toBe(false);
  });

  it('finds them, "cloud" still a keyword', () => {
    expect(rankSettingsSearch('invoice', 3).map((e) => e.section)).toContain('billing');
    expect(rankSettingsSearch('sign out', 1)[0]?.section).toBe('account');
    expect(rankSettingsSearch('invite', 1)[0]?.section).toBe('team');
    expect(rankSettingsSearch('cloud', 12).map((e) => e.section).filter((x) => x !== 'devices').every((x) => x === 'account' || x === 'billing')).toBe(true);
    expect(rankSettingsSearch('reset', 10).map((e) => [e.section, e.title])).toContainEqual(['account', 'Fix your computer']);
    // "Only in the cloud" / "Cloud and this Mac"
    expect(rankSettingsSearch('where your bots', 1)[0]).toMatchObject({ section: 'account', title: 'Where your bots work' });
    expect(rankSettingsSearch('only in the cloud', 1)[0]?.title).toBe('Where your bots work');
    expect(rankSettingsSearch('laptop', 3).map((e) => e.title)).toContain('Where your bots work');
  });
});

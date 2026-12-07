/**
 * Settings in four sections (the owner's ask, 2026-12-04): the menu's four rows, each section's pages as tabs in his
 * order, the tab last open in a section kept, and the tab row a keyboard can use (role="tablist", the arrows, right to
 * left in Arabic). Its words in English and Arabic.
 */
import { createElement as h, type ReactElement } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import {
  LAST_TAB_KEY, SETTINGS_GROUPS, SettingsTabs, reloadSettingsTabs, rememberSettingsTab, settingsGroupEntry, settingsGroupLabel, settingsGroupOf,
  settingsGroupTabs, settingsTabKey, type SettingsTab,
} from '../src/settingsGroups';
import { SETTINGS_GROUPS_AR, SETTINGS_GROUPS_EN } from '../src/settingsGroups/strings';
import { installTranslations } from '../src/i18n';

beforeAll(() => {
  installTranslations();
  addTranslations(TRANSLATIONS);
});
afterEach(() => setLocale('en', false));

describe('the four sections', () => {
  it('are the owner’s, in his order, each with his tabs first and in his order', () => {
    expect(SETTINGS_GROUPS.map((g) => g.id)).toEqual(['general', 'account', 'agents', 'integrations']);
    expect(SETTINGS_GROUPS.map((g) => settingsGroupLabel(g.id))).toEqual(['General settings & info', 'Account & administration', 'Agent capabilities', 'Integrations & data']);
    const tabs = (id: string) => SETTINGS_GROUPS.find((g) => g.id === id)!.tabs;
    expect(tabs('general')).toEqual(['general', 'appearance', 'about', 'whats-new']);
    expect(tabs('account').slice(0, 4)).toEqual(['account', 'billing', 'usage', 'permissions']);
    expect(tabs('agents')).toEqual(['providers', 'instructions', 'voice', 'computer', 'folders']); // Folders: the folders agents may use, after his
    expect(tabs('integrations').slice(0, 6)).toEqual(['apps', 'channels', 'devices', 'vault', 'storage', 'import']);
    // the pages he did not list sit after his, in the closest section
    expect(tabs('account').slice(4)).toEqual(['team', 'workspace']);
    expect(tabs('integrations').slice(6)).toEqual(['transfer', 'shares']);
  });

  it('give every page one section', () => {
    const all = SETTINGS_GROUPS.flatMap((g) => g.tabs);
    expect(new Set(all).size).toBe(all.length);
    for (const g of SETTINGS_GROUPS) for (const p of g.tabs) expect(settingsGroupOf(p)?.id, p).toBe(g.id);
    expect(settingsGroupOf('nowhere')).toBeNull();
  });

  it('are named in Arabic in the app’s voice', () => {
    setLocale('ar', false);
    addTranslations({ ar: { ...TRANSLATIONS.ar, ...SETTINGS_GROUPS_AR } });
    expect(SETTINGS_GROUPS.map((g) => settingsGroupLabel(g.id))).toEqual(['الإعدادات العامة والمعلومات', 'الحساب والإدارة', 'قدرات الوكلاء', 'التكامل والبيانات']);
    expect(Object.keys(SETTINGS_GROUPS_AR).sort()).toEqual(Object.keys(SETTINGS_GROUPS_EN).sort());
  });

  it('show only the tabs that show here', () => {
    expect(settingsGroupTabs('account', (p) => p !== 'team' && p !== 'workspace')).toEqual(['account', 'billing', 'usage', 'permissions']);
    expect(settingsGroupTabs('agents', (p) => p !== 'computer' && p !== 'folders')).toEqual(['providers', 'instructions', 'voice']);
  });
});

describe('the tab last open in a section', () => {
  const store = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
  };

  it('opens the section again, kept in the window’s storage', () => {
    store.clear();
    reloadSettingsTabs();
    expect(settingsGroupEntry('agents')).toBe('providers');
    rememberSettingsTab('voice');
    rememberSettingsTab('usage');
    expect(settingsGroupEntry('agents')).toBe('voice');
    expect(settingsGroupEntry('account')).toBe('usage');
    expect(settingsGroupEntry('general')).toBe('general');
    expect(JSON.parse(store.get(LAST_TAB_KEY)!)).toEqual({ agents: 'voice', account: 'usage' });
    // after a restart
    reloadSettingsTabs();
    expect(settingsGroupEntry('agents')).toBe('voice');
  });

  it('falls back to the first tab that shows when the kept one does not', () => {
    store.clear();
    reloadSettingsTabs();
    rememberSettingsTab('team');
    expect(settingsGroupEntry('account', (p) => p !== 'team')).toBe('account');
    expect(settingsGroupEntry('account', (p) => p !== 'team' && p !== 'account' && p !== 'billing')).toBe('usage');
    rememberSettingsTab('nowhere');
    store.set(LAST_TAB_KEY, 'not json');
    reloadSettingsTabs();
    expect(settingsGroupEntry('account')).toBe('account');
  });
});

describe('the tab row', () => {
  const tabs: SettingsTab[] = [{ id: 'providers', label: 'Agents' }, { id: 'instructions', label: 'Instructions' }, { id: 'voice', label: 'Voice', title: 'How bots hear and speak' }, { id: 'computer', label: 'Computer use' }];

  /** the row's element as drawn, and the pages its keys and clicks open */
  const draw = (value: string) => {
    const opened: string[] = [];
    let tree: ReactElement<{ onKeyDown: (e: unknown) => void; children: ReactElement<{ onClick: () => void }>[] }> | null = null;
    const Probe = () => { tree = SettingsTabs({ section: 'Agent capabilities', tabs, value, onChange: (id) => opened.push(id) }) as never; return tree; };
    const html = renderToStaticMarkup(h(Probe));
    const key = (k: string, mods: Record<string, boolean> = {}) => {
      let prevented = false;
      tree!.props.onKeyDown({ key: k, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...mods, preventDefault: () => { prevented = true; } });
      return prevented;
    };
    return { html, opened, key, click: (i: number) => tree!.props.children[i]!.props.onClick() };
  };

  it('is a tablist whose open tab alone is in the Tab order', () => {
    const { html } = draw('voice');
    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-label="Agent capabilities pages"');
    expect(html.match(/role="tab"/g)).toHaveLength(4);
    expect(html).toMatch(/id="settings-tab-voice"[^>]*aria-selected="true"[^>]*aria-controls="settings-tab-panel"[^>]*tabindex="0"[^>]*title="How bots hear and speak"/);
    expect(html.match(/tabindex="-1"/g)).toHaveLength(3);
    expect(html.match(/aria-selected="false"/g)).toHaveLength(3);
    // a page not among the tabs leaves the first one reachable
    expect(draw('nowhere').html).toMatch(/id="settings-tab-providers"[^>]*tabindex="0"/);
  });

  it('opens the next and the previous tab with the arrows, round the ends, and the ends with Home and End', () => {
    const at = (value: string, k: string) => { const d = draw(value); const prevented = d.key(k); return [d.opened, prevented]; };
    expect(at('instructions', 'ArrowRight')).toEqual([['voice'], true]);
    expect(at('instructions', 'ArrowLeft')).toEqual([['providers'], true]);
    expect(at('computer', 'ArrowRight')).toEqual([['providers'], true]);
    expect(at('providers', 'ArrowLeft')).toEqual([['computer'], true]);
    expect(at('voice', 'Home')).toEqual([['providers'], true]);
    expect(at('voice', 'End')).toEqual([['computer'], true]);
    // other keys and chords are left alone (⌘← and the like belong to the window)
    expect(at('voice', 'Enter')).toEqual([[], false]);
    const d = draw('voice');
    expect(d.key('ArrowRight', { metaKey: true })).toBe(false);
    expect(d.opened).toEqual([]);
  });

  it('runs right to left in Arabic: → is the previous tab', () => {
    setLocale('ar', false);
    const d = draw('instructions');
    d.key('ArrowRight');
    d.key('ArrowLeft');
    expect(d.opened).toEqual(['providers', 'voice']);
  });

  it('opens a tab on a click, and not the open one again', () => {
    const d = draw('voice');
    d.click(0);
    d.click(2);
    expect(d.opened).toEqual(['providers']);
  });

  it('moves the same way as the model', () => {
    expect([settingsTabKey('ArrowRight', 0, 3, false), settingsTabKey('ArrowRight', 0, 3, true), settingsTabKey('ArrowLeft', 0, 3, true), settingsTabKey('Tab', 0, 3, false), settingsTabKey('End', 0, 0, false)])
      .toEqual([1, 2, 1, null, null]);
  });

  it('is drawn as My tasks’ tabs, with logical CSS only', () => {
    const css = readFileSync(join(__dirname, '../src/settingsGroups/settingsGroups.css'), 'utf8');
    expect(css).toMatch(/\.lb-settings-tab\[aria-selected='true'\] \{[^}]*border-block-end-color: var\(--ab-fg\)/);
    expect(css).not.toMatch(/(?:^|[\s;{])(?:left|right|margin-left|margin-right|padding-left|padding-right|border-left|border-right|text-align)\s*:/m);
    expect(t('labib.settings.tabs', { section: 'Integrations & data' })).toBe('Integrations & data pages');
  });

  /** a rule's body by its exact selector */
  const css = readFileSync(join(__dirname, '../src/settingsGroups/settingsGroups.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rule = (selector: string): string => {
    const at = css.indexOf(`${selector} {`);
    expect(at, selector).toBeGreaterThanOrEqual(0);
    return css.slice(at, css.indexOf('}', at));
  };

  it('is centred on one line, scrolling sideways rather than wrapping (wave 2, #10)', () => {
    const row = rule('.lb-settings-tabs');
    expect(row).toMatch(/flex-wrap: nowrap/);
    expect(row).toMatch(/overflow-x: auto/);
    expect(row).not.toMatch(/justify-content: center/); // it would cut off the start of a row too wide to fit
    expect(rule('.lb-settings-tab:first-child')).toMatch(/margin-inline-start: auto/);
    expect(rule('.lb-settings-tab:last-child')).toMatch(/margin-inline-end: auto/);
    expect(rule('.lb-settings-tab')).toMatch(/flex: none/);
    // tight enough for Integrations & data's eight tabs in the window's width
    expect(Number(/column-gap: (\d+)px/.exec(row)![1])).toBeLessThanOrEqual(8);
    expect(Number(/padding-inline: (\d+)px/.exec(rule('.lb-settings-tab'))![1])).toBeLessThanOrEqual(6);
  });

  it('marks the open tab with its underline alone, a ring for the keyboard only (wave 2, #10)', () => {
    expect(rule('.lb-settings-tab:focus')).toMatch(/outline: none/);
    const ring = rule(".lb-settings-tabs .lb-settings-tab[role='tab']:focus-visible");
    expect(ring).toMatch(/outline: 2px solid var\(--ab-ring\)/);
    expect(ring).toMatch(/outline-offset: -2px/);
    // no box anywhere else: only :focus-visible draws an outline, and the open tab no border but its line
    for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      if (/outline:\s*(?!none)\S/.test(m[2]!)) expect(m[1]!.trim()).toMatch(/:focus-visible$/);
    }
    expect(rule(".lb-settings-tab[aria-selected='true']")).not.toMatch(/outline|box-shadow|border:/);
  });
});

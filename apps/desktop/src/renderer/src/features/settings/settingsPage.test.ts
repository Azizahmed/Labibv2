// LABIB: whole file (wave 3, #4): Settings as the owner's reference shows it, a page in the main area. A column down the
// start side holds the title, back, the search and every page under its group's heading, each with its icon and a dot
// where there is something new; the page picked shows its title and its one line, then its cards. No dialog, no tabs.
// In English and in Arabic, with logical CSS so the column sits on the right in Arabic.
import { createElement } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { installTranslations } from '@labib/ui/i18n';
import { setState, ui, useStore, type SettingsSection } from '../../lib/store';
import { SettingsPage } from './SettingsView';
import { SHOW_COMPUTER_SETTINGS, settingsPage } from './nav';
import { searchSettings, settingRows } from './settingsSearch';

beforeAll(async () => {
  (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {} };
  installTranslations();
  addTranslations(TRANSLATIONS);
  // Labib's Arabic is merged in a moment after the language first changes (@labib/ui i18n's mergeArabic)
  setLocale('ar', false);
  for (let i = 0; i < 100 && settingsPage('channels').label !== 'التواصل'; i++) await new Promise((r) => setTimeout(r, 10));
  setLocale('en', false);
});
afterEach(() => {
  setLocale('en', false);
  ui.closeSettings();
  Object.assign(useStore.getInitialState(), { settingsSection: null, limits: [] });
  setState({ limits: [] });
});

/** the page as drawn (a server render reads the store's first state, so it is seeded too) */
const draw = (section: SettingsSection, more: Record<string, unknown> = {}) => {
  setState({ settingsSection: section, ...more });
  Object.assign(useStore.getInitialState(), { settingsSection: section, ...more });
  return renderToStaticMarkup(createElement(SettingsPage));
};
const column = (html: string) => html.slice(html.indexOf('<nav'), html.indexOf('</nav>'));
/** the column's groups, each its heading and its pages' names, in order */
const listed = (html: string) => [...column(html).matchAll(/<h2 id="settings-group-[a-z]+"[^>]*>([^<]+)<\/h2><ul[^>]*>(.*?)<\/ul>/gs)]
  .map((m) => [m[1]!.replace(/&amp;/g, '&').replace(/\u0640/g, ''), // a heading's مدة is for the eye
    [...m[2]!.matchAll(/<span class="min-w-0 flex-1 truncate">([^<]+)<\/span>/g)].map((x) => x[1]!.replace(/&#x27;|’/g, '’'))]);

describe('Settings, a page in the main area', () => {
  it('is no dialog and has no tabs', () => {
    const html = draw('general');
    expect(html).not.toMatch(/role="dialog"|aria-modal|role="tablist"|role="tab"|settings-tab-/);
    expect(html).toMatch(/^<div role="region" aria-label="Settings" class="settings-sheet /);
  });

  it('heads its column with the title, back, the search (⌘F / Ctrl F) and the computer picker', () => {
    const nav = column(draw('general'));
    expect(nav).toMatch(/aria-label="Back"[^>]*>.*<h1[^>]*>Settings<\/h1>/s);
    expect(nav).toContain('placeholder="Search settings"');
    expect(nav.indexOf('placeholder="Search settings"')).toBeLessThan(nav.indexOf('settings-group-general'));
  });

  it('lists every page directly under its group’s heading, in the owner’s order', () => {
    expect(listed(draw('general'))).toEqual([
      // About sits alone under the groups, and What's new is a part of it (wave 5 #7, #11: aboutPage.test.ts)
      ['General settings & info', ['General', 'Appearance']],
      ['Agent capabilities', ['Engines', 'Instructions', 'Voice']],
      ['Integrations & data', ['Apps', 'Connectivity', 'Devices']],
      ['Account & administration', ['Account', 'Billing', 'Usage']],
    ]);
  });

  it('folds what people rarely open under Advanced, open while one of its pages is', () => {
    const closed = column(draw('general'));
    expect(closed).toMatch(/aria-expanded="false"[^>]*data-settings-advanced[^>]*>.*Advanced/s);
    expect(closed).not.toContain('data-settings-page="vault"');
    const open = column(draw('vault'));
    expect(open).toMatch(/aria-expanded="true"[^>]*data-settings-advanced/);
    const inside = [...open.slice(open.indexOf('data-settings-advanced')).matchAll(/data-settings-page="([a-z-]+)"/g)].map((m) => m[1]);
    expect(inside).toEqual(['permissions', ...(SHOW_COMPUTER_SETTINGS ? ['computer'] : []), 'folders', 'vault', 'storage', 'backups', 'import', 'photos', 'api', 'keyboard', 'about']);
  });

  it('gives each page its icon, and marks the open one', () => {
    const nav = column(draw('vault'));
    const rows = [...nav.matchAll(/<button type="button"[^>]*data-settings-page="([a-z-]+)"[^>]*>(.*?)<\/button>/gs)];
    expect(rows.length).toBe(SHOW_COMPUTER_SETTINGS ? 22 : 21);
    for (const [, id, inner] of rows) expect(inner, id).toMatch(/^<svg/);
    expect(nav).toMatch(/aria-current="page" data-settings-page="vault"/);
    expect(nav.match(/aria-current="page"/g)).toHaveLength(1);
  });

  it('marks a page with news by a dot: Usage while an agent’s plan runs low', async () => {
    const { buildSeed, readOptions } = await import('../../dev/mockData');
    const { mockLimits } = await import('../../dev/mockLimits');
    const providers = buildSeed(readOptions()).snapshot.providers;
    const dot = (html: string, id: string) => new RegExp(`data-settings-page="${id}"[^>]*>(?:(?!</button>).)*aria-label="Something new here"`, 's').test(column(html));
    expect(dot(draw('general'), 'usage')).toBe(false);
    const html = draw('general', { limits: mockLimits(undefined, providers) });
    expect(dot(html, 'usage')).toBe(true);
    expect(dot(html, 'billing')).toBe(false);
  });

  it('shows the page picked: its title, its one line, then its cards', () => {
    const html = draw('voice');
    const page = html.slice(html.indexOf('</nav>'));
    expect(page).toMatch(/<header[^>]*><h1[^>]*>Voice<\/h1><p[^>]*>[^<]+<\/p><\/header>/);
    expect(page).toContain(`>${settingsPage('voice').description}<`);
    expect(page).toContain('mx-auto flex w-full max-w-[760px]');
  });

  it('sits its column at the start side, the right in Arabic: logical CSS only', () => {
    const src = readFileSync(join(__dirname, 'SettingsView.tsx'), 'utf8');
    const classes = [...src.matchAll(/className="([^"]+)"/g)].flatMap((m) => m[1]!.split(/\s+/));
    expect(classes.filter((c) => /^(?:-?(?:ml|mr|pl|pr|left|right)-|border-[lr]\b|text-(?:left|right)$|rounded-[lr]-)/.test(c))).toEqual([]);
    expect(src).toContain('border-e border-[var(--st-divider)]');
  });

  it('reads in Arabic: «الإعدادات», the groups and the pages in their words', () => {
    setLocale('ar', false);
    const html = draw('channels');
    expect(column(html)).toMatch(/<h1[^>]* aria-label="الإعدادات">الإعــدادات<\/h1>/);
    expect(column(html)).toContain('placeholder="البحث في الإعدادات"');
    const groups = listed(html);
    expect(groups.map(([g]) => g)).toEqual(['الإعدادات العامة والمعلومات', 'قدرات الوكلاء', 'التكامل والبيانات', 'الحساب والإدارة']);
    expect(groups[2]![1]).toContain('التواصل');
    expect(html.slice(html.indexOf('</nav>'))).toMatch(/<h1[^>]* aria-label="التواصل">التواصــل<\/h1>/);
  });
});

describe('the Connectivity page (wave 2, #12)', () => {
  it('is what the search finds for it and for the systems on it, its settings shown on it', () => {
    const first = (q: string) => searchSettings(settingRows(), q)[0];
    expect(first('connectivity')).toMatchObject({ key: 'tab:channels', label: 'Connectivity', section: 'channels' });
    expect(first('whatsapp')).toMatchObject({ key: 'tab:channels' });
    expect(first('microsoft teams')).toMatchObject({ key: 'tab:channels' });
    expect(searchSettings(settingRows(), 'bot token').find((r) => r.section === 'channels')?.trail).toBe('Connectivity');
    setLocale('ar', false);
    expect(first('التواصل')).toMatchObject({ key: 'tab:channels', label: 'التواصل' });
    expect(first('واتساب')).toMatchObject({ key: 'tab:channels' });
  });
});

describe('the search', () => {
  it('lands each result on its page, at its place there', () => {
    // LABIB: Voice's rows are dictation and live calls now (item 83); no model is named
    const r = searchSettings(settingRows(), 'live calls')[0]!;
    expect(r).toMatchObject({ section: 'voice', anchor: 'setting-live-calls' });
    const ws = searchSettings(settingRows(), 'workspace')[0]!;
    // the Workspace page is named Workspace now, not General (it stands beside General in the column)
    expect(ws).toMatchObject({ section: 'workspace', label: 'Workspace' });
  });
});

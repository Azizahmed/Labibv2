// LABIB: whole file (wave 2, #6 #10 #11 #12): Settings as the owner asked to see it. The side menu's four sections sit
// apart; a section's page starts with its tabs, centred, and no title repeating the section the menu already shows
// chosen (its name stays the region's, for screen readers); and Integrations & data's Telegram tab is Connectivity, in
// the tab row and the search, in English and in Arabic.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { installTranslations } from '@labib/ui/i18n';
import { setState, ui, useStore, type SettingsSection } from '../../lib/store';
import { SettingsModal } from './SettingsView';
import { settingsPage } from './nav';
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
afterEach(() => { setLocale('en', false); ui.closeSettings(); Object.assign(useStore.getInitialState(), { settingsSection: null }); });

/** the sheet as drawn (a server render reads the store's first state, so it is seeded too) */
const draw = (section: SettingsSection) => {
  setState({ settingsSection: section });
  Object.assign(useStore.getInitialState(), { settingsSection: section });
  return renderToStaticMarkup(createElement(SettingsModal));
};

describe('Settings’ side menu', () => {
  it('sets its four sections clearly apart (#6)', () => {
    const html = draw('general');
    const list = /<ul class="([^"]*)">((?:(?!<\/ul>).)*)<\/ul>/s.exec(html.slice(html.indexOf('<nav')))!;
    expect(list[2]!.match(/<li>/g)).toHaveLength(4);
    expect(list[1]).toContain('gap-2.5');
    expect(list[1]).not.toContain('gap-0.5');
  });
});

describe('a section’s page', () => {
  it('starts with its tabs: no title repeating the section, its name the region’s (#11)', () => {
    for (const [page, name] of [['general', 'General settings &amp; info'], ['usage', 'Account &amp; administration'], ['voice', 'Agent capabilities'], ['apps', 'Integrations &amp; data']] as const) {
      const html = draw(page);
      expect(html, page).not.toMatch(/<h1\b/);
      expect(html, page).toContain(`<section aria-label="${name}"`);
      // the name shows once on screen, in the side menu
      expect(html.split(`>${name}<`).length - 1, page).toBe(1);
      expect(html, page).toContain(`role="tablist" aria-label="${name} pages"`);
    }
  });

  it('centres the tab row in a header of even sides, below ✕ (#10)', () => {
    const html = draw('instructions');
    expect(html).toMatch(/<header class="[^"]*\bpx-5\b[^"]*"><div role="tablist"/);
    expect(html).not.toMatch(/<header class="[^"]*\b(?:ps|pe)-/);
  });
});

describe('the Connectivity tab (#12)', () => {
  it('is Telegram’s page renamed, in the tab row', () => {
    expect(settingsPage('channels').label).toBe('Connectivity');
    expect(draw('channels')).toMatch(/id="settings-tab-channels"[^>]*>Connectivity</);
    setLocale('ar', false);
    expect(settingsPage('channels').label).toBe('التواصل');
    expect(draw('channels')).toMatch(/id="settings-tab-channels"[^>]*>التواصل</);
  });

  it('is what the search finds for it and for the systems on it, its settings shown on it', () => {
    const first = (q: string) => searchSettings(settingRows(), q)[0];
    expect(first('connectivity')).toMatchObject({ key: 'tab:channels', label: 'Connectivity' });
    expect(first('whatsapp')).toMatchObject({ key: 'tab:channels' });
    expect(first('microsoft teams')).toMatchObject({ key: 'tab:channels' });
    expect(searchSettings(settingRows(), 'bot token').find((r) => r.section === 'channels')?.trail).toBe('Connectivity');
    expect(settingRows().filter((r) => r.label === 'Connectivity')).toHaveLength(1);
    setLocale('ar', false);
    expect(first('التواصل')).toMatchObject({ key: 'tab:channels', label: 'التواصل' });
    expect(first('واتساب')).toMatchObject({ key: 'tab:channels' });
    expect(settingRows().filter((r) => r.section === 'channels' && r.key.startsWith('setting:')).every((r) => r.trail === 'التواصل')).toBe(true);
  });
});

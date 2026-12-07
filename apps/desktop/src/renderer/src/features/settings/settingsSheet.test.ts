// LABIB: whole file (wave 2, #6 #10 #11): Settings as the owner asked to see it. The side menu's four sections sit
// apart; a section's page starts with its tabs, centred, and no title repeating the section the menu already shows
// chosen (its name stays the region's, for screen readers).
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { installTranslations } from '@labib/ui/i18n';
import { setState, ui, useStore, type SettingsSection } from '../../lib/store';
import { SettingsModal } from './SettingsView';

beforeAll(() => {
  (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {} };
  installTranslations();
  addTranslations(TRANSLATIONS);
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

/**
 * Settings' four groups (the owner's ask, 2026-12-04; wave 3 #4): every page listed under its group's heading in the
 * owner's order, each page in one group, the pages that show here filtered, and the words of the page's column in
 * English and Arabic. No tabs: the tab row, its keys and the tab last open in a section are gone.
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import * as groups from '../src/settingsGroups';
import { SETTINGS_FOOT_PAGE, SETTINGS_GROUPS, settingsGroupLabel, settingsGroupOf, settingsGroupPages } from '../src/settingsGroups';
import { SETTINGS_GROUPS_AR, SETTINGS_GROUPS_EN } from '../src/settingsGroups/strings';
import { installTranslations } from '../src/i18n';

beforeAll(() => {
  installTranslations();
  addTranslations(TRANSLATIONS);
});
afterEach(() => setLocale('en', false));

describe('the four groups', () => {
  it('are the owner’s, in his order, each with his pages first and in his order', () => {
    expect(SETTINGS_GROUPS.map((g) => g.id)).toEqual(['general', 'agents', 'integrations', 'account', 'advanced']);
    expect(SETTINGS_GROUPS.map((g) => settingsGroupLabel(g.id))).toEqual(['General settings & info', 'Agent capabilities', 'Integrations & data', 'Account & administration', 'Advanced']);
    const pages = (id: string) => SETTINGS_GROUPS.find((g) => g.id === id)!.pages;
    // About left the group for the column's foot, What's new inside it (wave 5 #7, #11); Keyboard shortcuts after Appearance (wave 4C)
    expect(pages('general')).toEqual(['general', 'appearance']);
    // Account, Billing, Usage, Permissions, Workspace as he listed them; Team (only on a team) after
    expect(pages('account')).toEqual(['account', 'billing', 'usage', 'workspace', 'team']);
    expect(pages('agents')).toEqual(['providers', 'instructions', 'voice']);
    expect(pages('integrations')).toEqual(['apps', 'channels', 'devices']);
    // what people rarely open waits folded at the end (2027-01-01: a new customer met 23 pages)
    expect(pages('advanced')).toEqual(['permissions', 'computer', 'folders', 'vault', 'shares', 'storage', 'backups', 'import', 'transfer', 'photos', 'api', 'keyboard']);
    expect(SETTINGS_GROUPS.filter((g) => g.folded).map((g) => g.id)).toEqual(['advanced']);
    expect(SETTINGS_GROUPS.filter((g) => !g.folded).flatMap((g) => g.pages).length).toBeLessThanOrEqual(13);
  });

  it('give every page one group', () => {
    const all = SETTINGS_GROUPS.flatMap((g) => g.pages);
    expect(new Set(all).size).toBe(all.length);
    for (const g of SETTINGS_GROUPS) for (const p of g.pages) expect(settingsGroupOf(p)?.id, p).toBe(g.id);
    expect(settingsGroupOf('nowhere')).toBeNull();
  });

  it('leave About alone at the foot, in no group, and have no What’s new page (wave 5 #7, #11)', () => {
    expect(SETTINGS_FOOT_PAGE).toBe('about');
    expect(settingsGroupOf('about')).toBeNull();
    expect(SETTINGS_GROUPS.flatMap((g) => g.pages)).not.toContain('whats-new');
    expect(SETTINGS_GROUPS.flatMap((g) => g.pages)).not.toContain('about');
  });

  it('list only the pages that show here', () => {
    expect(settingsGroupPages('account', (p) => p !== 'team' && p !== 'workspace')).toEqual(['account', 'billing', 'usage']);
    expect(settingsGroupPages('agents', (p) => p !== 'voice')).toEqual(['providers', 'instructions']);
  });

  it('have no tabs left: no tab row, no tab keys, no tab kept per section', () => {
    expect(Object.keys(groups).sort()).toEqual(['SETTINGS_FOOT_PAGE', 'SETTINGS_GROUPS', 'settingsGroupLabel', 'settingsGroupOf', 'settingsGroupPages']);
    expect(readdirSync(join(__dirname, '../src/settingsGroups')).sort()).toEqual(['index.ts', 'model.ts', 'strings.ts']);
    expect(Object.keys(SETTINGS_GROUPS_EN).some((k) => k.includes('tabs'))).toBe(false);
  });
});

describe('the column’s words', () => {
  it('name the page Settings, its back, search and dots in English', () => {
    expect(['labib.settings.title', 'labib.settings.back', 'labib.settings.search', 'labib.settings.news'].map((k) => SETTINGS_GROUPS_EN[k]))
      .toEqual(['Settings', 'Back', 'Search settings', 'Something new here']);
  });

  it('say all of it in Arabic in the app’s voice', () => {
    setLocale('ar', false);
    addTranslations({ ar: { ...TRANSLATIONS.ar, ...SETTINGS_GROUPS_AR } });
    expect(SETTINGS_GROUPS.map((g) => settingsGroupLabel(g.id))).toEqual(['الإعدادات العامة والمعلومات', 'قدرات الوكلاء', 'التكامل والبيانات', 'الحساب والإدارة', 'إعدادات متقدمة']);
    expect(SETTINGS_GROUPS_AR['labib.settings.title']).toBe('الإعدادات');
    expect(Object.keys(SETTINGS_GROUPS_AR).sort()).toEqual(Object.keys(SETTINGS_GROUPS_EN).sort());
  });
});

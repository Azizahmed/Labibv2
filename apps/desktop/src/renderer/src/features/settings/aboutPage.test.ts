// LABIB: About and What's new as one page, alone at the foot of Settings' column (wave 5, #7, #9 and #11). About keeps
// its order (the app, Links, Developer), What's new comes last, after Developer; View credits is hidden for now (nav.ts
// `SHOW_CREDITS`) and there is no separate licence row. In the column About sits under the four groups, outside them, set apart by a hairline,
// and there is no What's new entry. In English and in Arabic.
import { createElement } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ORIGIN, RELEASES, TRANSLATIONS, addTranslations, creditGroups, setLocale } from '@appubot/chat-core';
import { installTranslations } from '@labib/ui/i18n';
import { WHATS_NEW_ANCHOR, setState, ui, useStore, type SettingsSection } from '../../lib/store';
import { SettingsPage } from './SettingsView';
import { CREDITS_TITLE, LINKS_TITLE, SETTINGS_SEARCH_ENTRIES, SHOW_CREDITS, settingAnchorId, settingsPage } from './nav';
import { creditGroupWords, creditUsedWords, st } from './settingsWords';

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
  Object.assign(useStore.getInitialState(), { settingsSection: null });
});

const draw = (section: SettingsSection) => {
  setState({ settingsSection: section });
  Object.assign(useStore.getInitialState(), { settingsSection: section });
  return renderToStaticMarkup(createElement(SettingsPage));
};
const column = (html: string) => html.slice(html.indexOf('<nav'), html.indexOf('</nav>'));
const page = (html: string) => html.slice(html.indexOf('</nav>'));
/** where each part of About starts on the page, in the order they come */
const order = (html: string, marks: string[]) => marks.map((m) => page(html).indexOf(m));

describe('About, one page with What’s new', () => {
  it('keeps its order, with What’s new the last thing on it', () => {
    const html = draw('about');
    const at = order(html, ['Version ', `id="${settingAnchorId(LINKS_TITLE)}"`, '>Developer<', `id="${WHATS_NEW_ANCHOR}"`]);
    expect(at.every((i) => i > 0), JSON.stringify(at)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    // What's new under its heading, with every day's first note, and no group after it
    const wn = page(html).slice(at[3]!);
    expect(wn.match(/<h2[^>]*>[^<]*<\/h2>/g)).toHaveLength(1);
    expect(wn).toMatch(/<h2[^>]*>What’s new<\/h2>/);
    expect(wn).toContain(RELEASES[0]!.features[0]!.title.replace(/’/g, '’'));
  });

  it('hides View credits for now, on the page and in the search, and shows no licence row', () => {
    expect(SHOW_CREDITS).toBe(false);
    const html = page(draw('about'));
    expect(html).not.toContain('View credits');
    expect(html).not.toContain(settingAnchorId(CREDITS_TITLE));
    expect(SETTINGS_SEARCH_ENTRIES.some((e) => e.title === CREDITS_TITLE)).toBe(false);
    expect(html).not.toMatch(/>Licen[cs]es?</);
  });

  it('says what it holds in its line', () => {
    expect(page(draw('about'))).toContain('>Version, updates, links and what’s new.<');
  });
});

describe('Settings’ column', () => {
  it('has About alone at the very bottom, outside the groups and set apart, and no What’s new entry', () => {
    const nav = column(draw('general'));
    expect(nav).not.toContain('data-settings-page="whats-new"');
    expect(nav.match(/data-settings-page="about"/g)).toHaveLength(1);
    const foot = nav.indexOf('data-settings-foot');
    expect(foot).toBeGreaterThan(nav.lastIndexOf('settings-group-'));
    // the foot holds About and nothing else, under a hairline
    expect(nav.slice(foot)).toMatch(/^data-settings-foot="true" class="[^"]*border-t border-\[var\(--st-divider\)\]/);
    expect([...nav.slice(foot).matchAll(/data-settings-page="([a-z-]+)"/g)].map((m) => m[1])).toEqual(['about']);
    // and the last page row in the column is About's
    expect([...nav.matchAll(/data-settings-page="([a-z-]+)"/g)].map((m) => m[1]).at(-1)).toBe('about');
  });

  it('marks About open from its foot', () => {
    expect(column(draw('about'))).toMatch(/aria-current="page" data-settings-page="about"/);
  });

  it('keeps logical CSS on the foot', () => {
    const src = readFileSync(join(__dirname, 'SettingsView.tsx'), 'utf8');
    expect(src).toMatch(/data-settings-foot className="[^"]*border-t /);
  });
});

describe('in Arabic', () => {
  it('says About, its What’s new in Arabic, the notes in Arabic too, and no View credits', () => {
    setLocale('ar', false);
    const html = draw('about');
    expect(column(html)).toMatch(/data-settings-page="about"[^>]*>.*حول لبيب<\/span>/s);
    // drawn with its مدة, read out without it
    expect(page(html)).toMatch(/<h2 aria-label="ما الجديد"[^>]*>ما الجديــد<\/h2>/);
    expect(page(html)).toContain(RELEASES[0]!.features[0]!.ar!.title);
    expect(page(html)).not.toContain('عرض الشكر والتقدير');
  });
});

describe('View credits', () => {
  it('names the project Labib started from first, in English and Arabic, with its licence to read', () => {
    expect(creditGroupWords(creditGroups()[0]!)).toMatchObject({ kind: 'origin', title: 'Started from' });
    expect(st('credits.licence.show')).toBe('Read the licence and notice');
    setLocale('ar', false);
    expect(creditGroupWords(creditGroups()[0]!)).toMatchObject({ title: 'بدأ من', line: 'حيث بدأ لبيب. ترخيصه وإشعاره كاملان أدناه.' });
    expect(creditUsedWords(ORIGIN)).toMatch(/^المشروع الذي بدأ منه لبيب\. .*ترخيص Apache/);
    expect(st('credits.licence.show')).toBe('عرض الترخيص والإشعار');
  });

  it('draws the licence and notice in full under the credit, left to right (CreditsDialog)', () => {
    const src = readFileSync(join(__dirname, 'CreditsDialog.tsx'), 'utf8');
    expect(src).toMatch(/g\.kind === 'origin' \? <OriginLicence \/>/);
    expect(src).toMatch(/data-origin-licence dir="ltr"[^>]*>\s*\{`\$\{ORIGIN_NOTICE\.trim\(\)\}[^`]*\$\{ORIGIN_LICENSE\.trim\(\)\}`\}/);
  });
});

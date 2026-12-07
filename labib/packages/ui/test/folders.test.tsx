/**
 * Settings › Agent capabilities › Folders: the folders agents may use, each for every agent or one, Add folder… with
 * who it is for, Remove, and how well this computer keeps agents to them, in English and Arabic with logical CSS.
 */
import { createElement as h, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import { installTranslations } from '../src/i18n';
import { FOLDERS_AR, FOLDERS_EN, FoldersSettings, addFolder, ruleFor, statusLine, type FoldersBridge, type FoldersKit } from '../src/folders';

beforeAll(async () => {
  installTranslations();
  addTranslations(TRANSLATIONS);
  setLocale('ar');
  await vi.waitFor(() => expect(t('labib.folders.title')).toBe('المجلدات التي يستخدمها الوكلاء'));
  setLocale('en');
});
afterEach(() => setLocale('en'));

const KIT: FoldersKit = {
  SettingsGroup: ({ title, description, children }: { title?: string; description?: ReactNode; children: ReactNode }) => h('section', null, h('h2', null, title), h('p', null, description), children),
  Button: ({ children, onClick }: { children: ReactNode; onClick?: () => void }) => h('button', { onClick }, children),
  Select: ({ children }: { children: ReactNode }) => h('select', null, children),
  Icon: () => h('i'),
  icons: { add: null, remove: null, folder: null, warn: null },
  card: 'card', row: 'row', rowTitle: 'row-title', rowDescription: 'row-desc',
};
const AGENTS = [{ id: 'bot_appu', name: 'Appu' }, { id: 'bot_ledger', name: 'Ledger' }];
const RULES = [{ path: '/home/sara/Projects' }, { path: '/home/sara/Invoices', botIds: ['bot_ledger'] }];
const bridge: FoldersBridge = { save: async () => true, pick: async () => null, status: async () => ({ level: 'sandboxed' }) };

describe('Settings › Folders', () => {
  it('lists each folder with who may use it, Remove, and Add folder… for every agent or one, in English', () => {
    const html = renderToStaticMarkup(h(FoldersSettings, { kit: KIT, bridge, rules: RULES, agents: AGENTS }));
    expect(html).toContain('Folders agents may use');
    expect(html).toContain('Each agent may use its own folder and its working folder.');
    expect(html).toContain('<bdi dir="ltr">/home/sara/Projects</bdi>');
    expect(html).toContain('<bdi>All agents</bdi>');
    expect(html).toContain('<bdi>Only Ledger</bdi>');
    expect(html.match(/>Remove</g)).toHaveLength(2);
    expect(html).toContain('Add folder…');
    expect(html).toContain('<option value="bot_ledger">Ledger</option>');
    expect(html).not.toMatch(/\b(ml|mr|pl|pr|left|right)-|text-(left|right)/);
  });

  it('reads in Arabic', () => {
    setLocale('ar');
    const html = renderToStaticMarkup(h(FoldersSettings, { kit: KIT, bridge, rules: RULES, agents: AGENTS }));
    expect(html).toContain('المجلدات التي يستخدمها الوكلاء');
    expect(html).toContain('<bdi>كل الوكلاء</bdi>');
    expect(html).toContain('<bdi>Ledger فقط</bdi>');
    expect(html).toContain('إضافة مجلد…');
    expect(html).toContain('إزالة');
  });

  it('says when there are no other folders, and that folders are picked on the computer itself elsewhere', () => {
    const html = renderToStaticMarkup(h(FoldersSettings, { kit: KIT, bridge: { ...bridge, pick: undefined }, rules: [], agents: AGENTS }));
    expect(html).toContain('No other folders yet. Agents use only their own folders.');
    expect(html).toContain('Choose folders on the computer itself.');
    expect(html).not.toContain('Add folder…');
  });

  it('adds a folder once, widening it rather than listing it twice', () => {
    expect(addFolder([], '/p', '')).toEqual({ rules: [{ path: '/p' }], already: false });
    expect(addFolder([], '/p', 'bot_a')).toEqual({ rules: [{ path: '/p', botIds: ['bot_a'] }], already: false });
    expect(addFolder([{ path: '/p', botIds: ['bot_a'] }], '/p', 'bot_b').rules).toEqual([{ path: '/p', botIds: ['bot_a', 'bot_b'] }]);
    expect(addFolder([{ path: '/p', botIds: ['bot_a'] }], '/p', '').rules).toEqual([{ path: '/p' }]);
    expect(addFolder([{ path: '/p' }], '/p', 'bot_a').already).toBe(true);
    expect(addFolder([{ path: '/p', botIds: ['bot_a'] }], '/p', 'bot_a').already).toBe(true);
  });

  it('names several agents with the list joiner of the language', () => {
    const rule = { path: '/p', botIds: ['bot_appu', 'bot_ledger'] };
    expect(ruleFor(rule, AGENTS)).toBe('Only Appu, Ledger');
    setLocale('ar');
    expect(ruleFor(rule, AGENTS)).toBe('Appu، Ledger فقط');
  });

  it('says plainly where agents are not fully kept to the folders', () => {
    expect(statusLine({ level: 'sandboxed' })).toEqual({ text: FOLDERS_EN['labib.folders.sandboxed'], warn: false });
    expect(statusLine({ level: 'rules', why: 'platform' })).toEqual({ text: FOLDERS_EN['labib.folders.rulesOnly'], warn: true });
    expect(statusLine({ level: 'rules', why: 'missing' })?.text).toContain('bubblewrap');
    expect(statusLine({ level: 'cloud' })?.warn).toBe(false);
    setLocale('ar');
    expect(statusLine({ level: 'rules', why: 'blocked' })?.text).toBe(FOLDERS_AR['labib.folders.rulesOnly']);
  });
});

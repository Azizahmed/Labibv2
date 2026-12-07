/**
 * Tidy my Downloads checks the folders first (wave 3, #3c): whether an agent may open a folder, read from the rules in
 * Settings › Agent capabilities › Folders as the core reads them (for every agent or for it, the folder itself or one
 * round it), the Downloads folder on each system, the Settings target that opens Folders with a folder ready to add,
 * and the ready row itself, Allow in one tap, in English and Arabic.
 */
import { createElement as h, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import { installTranslations } from '../src/i18n';
import { FOLDERS_AR, FOLDERS_EN, FoldersSettings, allowFolderTarget, downloadsFolder, folderAllowedFor, folderToAllow, type FoldersBridge, type FoldersKit } from '../src/folders';

beforeAll(async () => {
  installTranslations();
  addTranslations(TRANSLATIONS);
  setLocale('ar');
  await vi.waitFor(() => expect(t('labib.folders.allow')).toBe('اسمح'));
  setLocale('en');
});
afterEach(() => setLocale('en'));

describe('the Downloads folder', () => {
  it('is in the home folder, the system’s way', () => {
    expect(downloadsFolder('/home/sara', 'linux')).toBe('/home/sara/Downloads');
    expect(downloadsFolder('/Users/sara/', 'darwin')).toBe('/Users/sara/Downloads');
    expect(downloadsFolder('C:\\Users\\Sara', 'win32')).toBe('C:\\Users\\Sara\\Downloads');
  });
});

describe('whether an agent may open a folder', () => {
  const dl = '/home/sara/Downloads';
  it('is no with no rules, or with rules for other folders or other agents', () => {
    expect(folderAllowedFor([], dl, 'bot_a', 'linux')).toBe(false);
    expect(folderAllowedFor([{ path: '/home/sara/Documents' }], dl, 'bot_a', 'linux')).toBe(false);
    expect(folderAllowedFor([{ path: dl, botIds: ['bot_b'] }], dl, 'bot_a', 'linux')).toBe(false);
    // a sibling whose name starts the same is not the folder
    expect(folderAllowedFor([{ path: '/home/sara/Down' }], dl, 'bot_a', 'linux')).toBe(false);
  });

  it('is yes for the folder or one round it, for every agent or for this one', () => {
    expect(folderAllowedFor([{ path: dl }], dl, 'bot_a', 'linux')).toBe(true);
    expect(folderAllowedFor([{ path: `${dl}/` }], dl, 'bot_a', 'linux')).toBe(true);
    expect(folderAllowedFor([{ path: '/home/sara' }], dl, 'bot_a', 'linux')).toBe(true);
    expect(folderAllowedFor([{ path: dl, botIds: ['bot_b', 'bot_a'] }], dl, 'bot_a', 'linux')).toBe(true);
    expect(folderAllowedFor([{ path: 'c:/users/sara' }], 'C:\\Users\\Sara\\Downloads', 'bot_a', 'win32')).toBe(true);
  });
});

describe('Settings › Folders with a folder ready to add', () => {
  it('is a target of its own, read back', () => {
    expect(folderToAllow(allowFolderTarget(dlPath()))).toBe(dlPath());
    expect(folderToAllow('setting-folders')).toBeNull();
    expect(folderToAllow(null)).toBeNull();
  });

  const KIT: FoldersKit = {
    SettingsGroup: ({ children }: { children: ReactNode }) => h('section', null, children),
    Button: ({ children, onClick }: { children: ReactNode; onClick?: () => void }) => h('button', { onClick }, children),
    Select: ({ children, value }: { children: ReactNode; value?: string }) => h('select', { 'data-value': value }, children),
    Icon: () => h('i'),
    icons: { add: null, remove: null, folder: null, warn: null },
    card: 'card', row: 'row', rowTitle: 'row-title', rowDescription: 'row-desc',
  };
  const AGENTS = [{ id: 'bot_appu', name: 'Appu' }, { id: 'bot_ledger', name: 'Ledger' }];
  const bridge: FoldersBridge = { save: async () => true, pick: async () => null, status: async () => ({ level: 'sandboxed' }) };
  const draw = (rules: { path: string; botIds?: string[] }[], botId?: string) =>
    renderToStaticMarkup(h(FoldersSettings, { kit: KIT, bridge, rules, agents: AGENTS, ready: { path: dlPath(), ...(botId ? { botId } : {}) } }));

  it('shows the folder on top, for the starter’s agent, with Allow', () => {
    const html = draw([], 'bot_appu');
    expect(html).toContain(`data-folder-ready="${dlPath()}"`);
    expect(html).toContain('Agents can’t open this folder yet. Allow it and \u2068Appu\u2069 can start.');
    expect(html).toMatch(/<select data-value="bot_appu">/);
    expect(html).toContain('>Allow<');
    // the empty list's line gives way to it
    expect(html).not.toContain('No other folders yet');
  });

  it('is gone once the folder is allowed', () => {
    expect(draw([{ path: dlPath() }], 'bot_appu')).not.toContain('data-folder-ready');
  });

  it('reads in Arabic, the path left to right', () => {
    setLocale('ar');
    const html = draw([], 'bot_appu');
    expect(html).toContain('لا يستطيع الوكلاء فتح هذا المجلد بعد. اسمح به ليبدأ \u2068Appu\u2069.');
    expect(html).toContain('>اسمح<');
    expect(html).toContain(`<bdi dir="ltr">${dlPath()}</bdi>`);
    for (const k of ['labib.folders.ready', 'labib.folders.readyBody', 'labib.folders.readyBodyAll', 'labib.folders.allow', 'labib.folders.allowedNow', 'labib.folders.downloadsFirst']) {
      expect(FOLDERS_EN[k], k).toBeTruthy();
      expect(FOLDERS_AR[k], k).toBeTruthy();
    }
  });
});

function dlPath(): string { return '/home/sara/Downloads'; }

import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { FolderRefused, REFUSAL, allowedFoldersFor, allows, folderPolicy, mayHandOver, privatePlaces, refusalMessage, sessionFolders, type FolderPolicy } from '../src/index';

const root = mkdtempSync(join(tmpdir(), 'labib-fa-'));
const home = join(root, 'home', 'person');
const bot = join(home, 'Labib', 'helper');
const other = join(home, 'Labib', 'writer');
const downloads = join(home, 'Downloads');
const projects = join(home, 'Projects');
for (const d of [bot, other, downloads, projects, join(home, '.codex')]) mkdirSync(d, { recursive: true });
writeFileSync(join(downloads, 'bank.pdf'), 'secret');
writeFileSync(join(projects, 'plan.md'), 'plan');
// a link in the bot's own folder that points at Downloads
symlinkSync(downloads, join(bot, 'sneaky'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const policy: FolderPolicy = { hidden: [home], folders: [bot], tools: [join(home, '.codex')], readOnly: [] };

describe('which folders a bot may use', () => {
  it('takes the folders for every agent and those for this bot only', () => {
    const rules = [{ path: projects }, { path: '/srv/shared', botIds: ['bot_a'] }, { path: 'relative/no' }];
    expect(allowedFoldersFor(rules, 'bot_a')).toEqual([projects, '/srv/shared']);
    expect(allowedFoldersFor(rules, 'bot_b')).toEqual([projects]);
  });

  it('refuses a read outside the allowed folders, and allows its own folder and the system', () => {
    expect(allows(policy, join(downloads, 'bank.pdf'), false)).toBe(false);
    expect(allows(policy, downloads, false)).toBe(false);
    expect(allows(policy, join(other, 'MEMORY.md'), false)).toBe(false);
    expect(allows(policy, join(bot, 'notes.md'), false)).toBe(true);
    expect(allows(policy, join(bot, 'new', 'file.txt'), true)).toBe(true);
    expect(allows(policy, '/usr/bin/env', false)).toBe(true);
    expect(allows(policy, 'relative.txt', false)).toBe(false);
  });

  it('judges a link by where it points', () => {
    expect(allows(policy, join(bot, 'sneaky', 'bank.pdf'), false)).toBe(false);
    expect(allows(policy, join(bot, '..', '..', 'Downloads'), false)).toBe(false);
  });

  it('lets in a folder the person allowed, for that bot', () => {
    const withProjects = folderPolicy({ own: [bot], rules: [{ path: projects, botIds: ['bot_a'] }], botId: 'bot_a', homes: [home] });
    expect(allows(withProjects, join(projects, 'plan.md'), false)).toBe(true);
    const forOther = folderPolicy({ own: [other], rules: [{ path: projects, botIds: ['bot_a'] }], botId: 'bot_b', homes: [home] });
    expect(allows(forOther, join(projects, 'plan.md'), false)).toBe(false);
  });

  it('hands over only files in its folders or the temp folder', () => {
    expect(mayHandOver(policy, join(downloads, 'bank.pdf'))).toBe(false);
    expect(mayHandOver(policy, join(home, '.codex', 'auth.json'))).toBe(false);
    expect(mayHandOver(policy, join(bot, 'outbox', 'report.pdf'))).toBe(true);
    expect(mayHandOver(policy, join(tmpdir(), 'x.png'))).toBe(true);
  });

  it('counts the home folders and the places people keep files as private', () => {
    const places = privatePlaces([home], (p) => p === home || p === '/home' || p === '/mnt');
    expect(places).toContain('/home');
    expect(places).toContain('/mnt');
    expect(places).toContain(home);
  });

  it('refuses with the line the agent passes on, in English and Arabic', () => {
    const s = sessionFolders(policy, 'codex', bot, { ok: false, why: 'missing' });
    expect(() => s.check(join(downloads, 'bank.pdf'), false)).toThrow(FolderRefused);
    expect(() => s.check(join(downloads, 'bank.pdf'), false)).toThrow(REFUSAL.en);
    expect(refusalMessage('/x')).toContain(REFUSAL.ar);
    expect(() => s.check(join(bot, 'a.txt'), true)).not.toThrow();
  });
});

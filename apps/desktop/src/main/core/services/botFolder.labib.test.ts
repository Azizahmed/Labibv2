/**
 * LABIB: the folder a new bot gets on the computer (`~/Labib/<name>`, `BotsService.uniqueSlug` over `botFolderName`).
 * A bot with an Arabic name used to get `bot`, `bot-2`, …; it now gets its name in Latin letters, still unique and
 * still clear of folders that aren't Labib's. Bots made before keep the folder they have.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { createCore, type Core } from '../app';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';

let core: Core;
let root: string;
let botsRoot: string;
const folderOf = (name: string): string => basename(core.services.bots.create({ name, providerId: 'opencode' }).workspace);

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-folders-'));
  const dataDir = join(root, 'data');
  botsRoot = join(root, 'bots');
  // a bot made by an older version: its Arabic name gave it the folder `bot`, with its memory in it
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(join(botsRoot, 'bot'), { recursive: true });
  writeFileSync(join(botsRoot, 'bot', 'MEMORY.md'), '# رائد\n- remembers the old folder\n');
  const now = Date.now();
  writeFileSync(join(dataDir, 'bots.json'), JSON.stringify([{ id: 'bot_old', slug: 'bot', name: 'رائد', providerId: 'opencode', workspace: join(botsRoot, 'bot'), createdAt: now, updatedAt: now }]));
  // a folder of the person's own that happens to have a bot's name: never taken over
  mkdirSync(join(botsRoot, 'hessa'), { recursive: true });
  writeFileSync(join(botsRoot, 'hessa', 'notes.txt'), 'mine');
  core = createCore({
    paths: { dataDir, botsRoot, filesDir: join(dataDir, 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-pc', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
  });
  await core.start();
});
afterAll(async () => {
  await core.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('a new bot’s folder', () => {
  it('is named after an Arabic-named bot in Latin letters, and holds its memory', () => {
    const raed = core.services.bots.create({ name: 'رائد', providerId: 'opencode' });
    expect(raed.workspace).toBe(join(botsRoot, 'raed'));
    expect(raed.slug).toBe('raed');
    expect(readFileSync(join(raed.workspace, 'MEMORY.md'), 'utf8')).toContain('رائد');
    // its name stays Arabic everywhere a person reads it
    expect(raed.name).toBe('رائد');
  });

  it('stays unique: the same name again, a name in both scripts, an emoji-only name', () => {
    expect(folderOf('رائد')).toBe('raed-2');
    expect(folderOf('Raed رائد')).toBe('raed-3');
    // emoji only: nothing to spell, so `bot`, which the older bot already has
    expect(folderOf('🤖✨')).toBe('bot-2');
    expect(folderOf('نورة')).toBe('noura');
  });

  it('steps around a folder that isn’t a bot’s, and never takes a name Windows reserves', () => {
    expect(folderOf('حصة')).toBe('hessa-2');
    expect(readFileSync(join(botsRoot, 'hessa', 'notes.txt'), 'utf8')).toBe('mine');
    expect(existsSync(join(botsRoot, 'hessa', 'MEMORY.md'))).toBe(false);
    expect(folderOf('Con')).toBe('con-bot');
  });

  it('leaves the folder of a bot made before where it is, renamed or not', () => {
    const old = core.services.bots.require('bot_old');
    expect(old.workspace).toBe(join(botsRoot, 'bot'));
    expect(readFileSync(join(old.workspace, 'MEMORY.md'), 'utf8')).toContain('remembers the old folder');
    const renamed = core.services.bots.update('bot_old', { name: 'رائد القديم' });
    expect(renamed.workspace).toBe(join(botsRoot, 'bot'));
    expect(renamed.slug).toBe('bot');
  });
});

// LABIB: whole file: a new bot's MEMORY.md in the window's language (@labib/ui chatWordsCore `memoryTemplateWords`).
// An Arabic window gives «# الذاكرة - <name>» and its Arabic intro, which still counts as no memory; English stays
// chat-core's template word for word. The first bot, made as Labib by the core and named «لبيب» by an Arabic setup,
// gets its untouched template again under the new name; a memory someone wrote in is never written over.
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { memoryIsEmpty, memoryPreface, memoryStats, memoryTemplate } from '@appubot/chat-core';
import { setWindowLanguage } from '@labib/ui/chatWordsCore';
import { createCore, type Core } from '../app';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';

const roots: string[] = [];
const cores: Core[] = [];
function makeCore(): Core {
  const root = mkdtempSync(join(tmpdir(), 'labib-memory-'));
  roots.push(root);
  const core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-pc', log: silentLogger, validate: true, port: 0, quiet: true,
  });
  cores.push(core);
  return core;
}
type CreateParams = Parameters<Core['services']['bots']['create']>[0];
const fileOf = (core: Core, id: string): string => readFileSync(core.services.bots.memoryPath(id), 'utf8');

afterEach(async () => {
  setWindowLanguage('en');
  for (const c of cores.splice(0)) await c.stop();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

describe('a new bot’s memory', () => {
  it('opens in Arabic in an Arabic window, and still counts as empty', () => {
    const core = makeCore();
    setWindowLanguage('ar');
    const bot = core.services.bots.create({ name: 'سارة', providerId: 'claude-code' } as CreateParams);
    const memory = fileOf(core, bot.id);
    expect(memory).toBe('# الذاكرة - سارة\n\nحقائق وتفضيلات دائمة عُرفت أثناء العمل مع المستخدم.\n\n');
    expect(memory).not.toMatch(/[A-Za-z]/);
    expect(memoryIsEmpty(memory)).toBe(true);
    expect(memoryStats(memory).empty).toBe(true);
    expect(memoryPreface(memory, { botName: bot.name })).toBeNull();
    // the bot's first remember goes under the Arabic head
    core.services.bots.remember(bot.id, 'Prefers short answers');
    expect(fileOf(core, bot.id)).toMatch(/^# الذاكرة - سارة\n[\s\S]*- \[\d{4}-\d{2}-\d{2}\] Prefers short answers\n$/);
  });

  it('stays chat-core’s English in an English window', () => {
    const core = makeCore();
    const bot = core.services.bots.create({ name: 'Ada', providerId: 'claude-code' } as CreateParams);
    expect(fileOf(core, bot.id)).toBe(memoryTemplate('Ada'));
  });

  it('follows the first bot’s Arabic name while nobody wrote in it, and is never written over after', () => {
    const core = makeCore();
    // the core makes the first bot before the window says its language
    const bot = core.services.bots.create({ name: 'Labib', providerId: 'claude-code' } as CreateParams);
    expect(fileOf(core, bot.id)).toBe(memoryTemplate('Labib'));
    setWindowLanguage('ar');
    core.services.bots.update(bot.id, { name: 'لبيب' });
    expect(fileOf(core, bot.id)).toBe('# الذاكرة - لبيب\n\nحقائق وتفضيلات دائمة عُرفت أثناء العمل مع المستخدم.\n\n');
    // once it holds something, a rename leaves it alone
    core.services.bots.remember(bot.id, 'Lives in Riyadh');
    const written = fileOf(core, bot.id);
    core.services.bots.update(bot.id, { name: 'مساعدي' });
    expect(fileOf(core, bot.id)).toBe(written);
  });
});

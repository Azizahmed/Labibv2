/**
 * LABIB: Agents other than Claude Code and Codex (OpenCode, Cursor, the ACP registry's). Without permission levels of their
 * own they are on Labib's approvals, four choices: Full access says yes to everything they ask, Auto lets reads and
 * Labib's own tools through, Accept edits reads and file changes inside the bot's folders, Ask first reads only, and
 * the user is asked about the rest. One that doesn't read the bot's CLAUDE.md/AGENTS.md gets its instructions in the first
 * message of a session.
 */
// LABIB: four permission choices
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Bot } from '@appubot/protocol';
import { createCore, type Core } from '../app';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';

let core: Core;
let runtime: FakeRuntime;
let root: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'appubot-approvals-'));
  core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-mac', log: silentLogger, validate: true, port: 0, quiet: true,
  });
  await core.start();
  await core.services.providers.upsert({ id: 'other', name: 'Other agent', command: 'fake-other', args: [], env: {} });
});

afterAll(async () => {
  await core.stop();
  rmSync(root, { recursive: true, force: true });
});

const botOn = (modeId: string): Bot => core.services.bots.create({ name: `Bot ${modeId}`, providerId: 'other', modeId } as Parameters<typeof core.services.bots.create>[0]);

async function turn(bot: Bot): Promise<'asked' | 'done'> {
  const thread = core.services.threads.chatFor(bot.id);
  core.services.chat.send({ botId: bot.id, text: 'hi', attachments: [], images: [] });
  await vi.waitFor(() => {
    const t = core.services.threads.require(thread.id);
    expect(core.services.chat.listPermissions().some((p) => p.threadId === thread.id) || t.status === 'idle').toBe(true);
  });
  const asked = core.services.chat.listPermissions().find((p) => p.threadId === thread.id);
  if (!asked) return 'done';
  core.services.chat.respondPermission(asked.id, 'allow');
  await vi.waitFor(() => expect(core.services.threads.require(thread.id).status).toBe('idle'));
  return 'asked';
}

describe("Labib's approvals", () => {
  // LABIB: four permission choices
  afterEach(() => { runtime.askKind = 'execute'; runtime.askPaths = undefined; runtime.askBridgeTool = undefined; });

  it('offers every agent the four choices', async () => {
    const bot = botOn('auto');
    expect(bot.modeId).toBe('auto');
    // LABIB: four permission choices
    expect((await core.services.providers.choices('other')).modes.map((m) => [m.id, m.name])).toEqual([
      ['default', 'Ask first'], ['acceptEdits', 'Accept edits'], ['auto', 'Auto'], ['bypassPermissions', 'Full access'],
    ]);
    expect(botOn('default').modeId).toBe('default');
    expect(botOn('acceptEdits').modeId).toBe('acceptEdits');
  });

  it('runs everything without asking on Full access', async () => {
    runtime.askKind = 'execute';
    expect(await turn(botOn('bypassPermissions'))).toBe('done');
  });

  // LABIB: four permission choices
  it('asks before a command on Auto, and lets a read and a Labib tool through', async () => {
    runtime.askKind = 'execute';
    const bot = botOn('auto');
    expect(await turn(bot)).toBe('asked');
    runtime.askKind = 'read';
    expect(await turn(bot)).toBe('done');
    // LABIB: four permission choices
    runtime.askKind = 'execute';
    runtime.askBridgeTool = 'save_skill';
    expect(await turn(bot)).toBe('done');
  });

  it('asks before every file change, command and Labib tool on Ask first, and lets reads through', async () => {
    const bot = botOn('default');
    runtime.askKind = 'edit';
    runtime.askPaths = [join(bot.workspace, 'notes.md')];
    expect(await turn(bot)).toBe('asked');
    runtime.askKind = 'execute';
    runtime.askPaths = undefined;
    expect(await turn(bot)).toBe('asked');
    runtime.askBridgeTool = 'save_skill';
    expect(await turn(bot)).toBe('asked');
    runtime.askBridgeTool = undefined;
    runtime.askKind = 'read';
    expect(await turn(bot)).toBe('done');
  });

  it("lets file changes inside the bot's folders through on Accept edits, and asks about everything else", async () => {
    const bot = botOn('acceptEdits');
    runtime.askKind = 'edit';
    runtime.askPaths = [join(bot.workspace, 'notes.md'), join(bot.workspace, 'sub', 'b.md')];
    expect(await turn(bot)).toBe('done');
    runtime.askKind = 'delete';
    runtime.askPaths = [join(bot.workspace, 'old.md')];
    expect(await turn(bot)).toBe('done');
    // one file outside its folders, or none named: the person decides
    runtime.askKind = 'edit';
    runtime.askPaths = [join(bot.workspace, 'notes.md'), join(root, 'elsewhere.md')];
    expect(await turn(bot)).toBe('asked');
    runtime.askPaths = [join(bot.workspace, '..', 'escape.md')];
    expect(await turn(bot)).toBe('asked');
    runtime.askPaths = undefined;
    expect(await turn(bot)).toBe('asked');
    // commands, web requests and Labib tools still ask
    runtime.askKind = 'execute';
    runtime.askPaths = [join(bot.workspace, 'notes.md')];
    expect(await turn(bot)).toBe('asked');
    runtime.askKind = 'fetch';
    expect(await turn(bot)).toBe('asked');
    runtime.askKind = 'read';
    runtime.askPaths = [join(root, 'elsewhere.md')];
    expect(await turn(bot)).toBe('done');
  });

  it('holds OpenCode on Ask first and lets its edits and commands through on Auto, as it ran before it was made to ask', async () => {
    const on = (modeId: string) => core.services.bots.create({ name: `OpenCode ${modeId}`, providerId: 'opencode', modeId } as Parameters<typeof core.services.bots.create>[0]);
    const auto = on('auto');
    runtime.askKind = 'edit';
    runtime.askPaths = [join(root, 'anywhere.md')];
    expect(await turn(auto)).toBe('done');
    runtime.askKind = 'execute';
    expect(await turn(auto)).toBe('done');
    const first = on('default');
    expect(await turn(first)).toBe('asked');
    runtime.askKind = 'edit';
    expect(await turn(first)).toBe('asked');
  });

  it("asks an agent's question as a question, even on Full access, and answers with the option picked", async () => {
    runtime.askKind = 'question';
    const bot = botOn('bypassPermissions');
    const thread = core.services.threads.chatFor(bot.id);
    core.services.chat.send({ botId: bot.id, text: 'hi', attachments: [], images: [] });
    let question: { questionId: string; options: string[] } | undefined;
    await vi.waitFor(() => {
      const parts = core.services.threads.history(bot.id, { limit: 5 }).messages.flatMap((m) => m.parts);
      const q = parts.find((p) => p.type === 'question');
      expect(q).toBeDefined();
      question = q as unknown as { questionId: string; options: string[] };
    });
    expect(question!.options).toEqual(['Red', 'Blue']);
    expect(core.services.chat.listPermissions().some((p) => p.threadId === thread.id)).toBe(false);
    core.services.agentBridge.answer(question!.questionId, 'blue');
    await vi.waitFor(() => expect(core.services.threads.require(thread.id).status).toBe('idle'));
    // LABIB: four permission choices
    expect(runtime.lastChoice).toBe('2');
  });

  it('keeps the choice when a bot moves between agents', () => {
    const bot = core.services.bots.create({ name: 'Mover', providerId: 'codex', modeId: 'agent' } as Parameters<typeof core.services.bots.create>[0]);
    expect(core.services.bots.update(bot.id, { providerId: 'other' }).modeId).toBe('auto');
    expect(core.services.bots.update(bot.id, { providerId: 'codex' }).modeId).toBe('agent');
    expect(core.services.bots.update(bot.id, { modeId: 'agent-full-access' }).modeId).toBe('agent-full-access');
    expect(core.services.bots.update(bot.id, { providerId: 'other' }).modeId).toBe('bypassPermissions');
    // LABIB: four permission choices
    expect(core.services.bots.update(bot.id, { modeId: 'acceptEdits' }).modeId).toBe('acceptEdits');
    expect(core.services.bots.update(bot.id, { providerId: 'codex' }).modeId).toBe('workspace-write');
    expect(core.services.bots.update(bot.id, { modeId: 'read-only' }).modeId).toBe('read-only');
    expect(core.services.bots.update(bot.id, { providerId: 'claude-code' }).modeId).toBe('default');
  });
});

describe("the bot's instructions", () => {
  const textOf = (i: number) => runtime.prompts[i]!.blocks.map((b) => (b.type === 'text' ? b.text : '')).join('\n');
  const reply = async (bot: Bot, text: string) => {
    const before = runtime.prompts.length;
    core.services.chat.send({ botId: bot.id, text, attachments: [], images: [] });
    await vi.waitFor(() => expect(runtime.prompts.length).toBe(before + 1));
    await vi.waitFor(() => expect(core.services.threads.require(core.services.threads.chatFor(bot.id).id).status).toBe('idle'));
    return textOf(before);
  };
  beforeAll(() => { runtime.reply = () => 'ok'; });
  afterAll(() => { runtime.reply = null; });

  it("open the first message to an agent that doesn't read the instructions file, and come again when they change", async () => {
    const bot = core.services.bots.create({ name: 'Reader', providerId: 'other', job: 'Keeps my books' } as Parameters<typeof core.services.bots.create>[0]);
    const first = await reply(bot, 'hello');
    expect(first).toContain('your standing instructions as Reader');
    expect(first).toContain('Your job: **Keeps my books**');
    expect(first).not.toContain('<!-- Generated by Labib');
    expect(first.indexOf('<instructions>')).toBeLessThan(first.indexOf('hello'));
    expect(await reply(bot, 'again')).not.toContain('<instructions>');
    core.services.bots.update(bot.id, { job: 'Plans my trips' });
    const changed = await reply(bot, 'and now');
    expect(changed).toContain('your instructions as Reader have changed');
    expect(changed).toContain('Plans my trips');
  });

  it("aren't sent to an agent that reads CLAUDE.md or AGENTS.md", async () => {
    const bot = core.services.bots.create({ name: 'Claude bot', providerId: 'claude-code' } as Parameters<typeof core.services.bots.create>[0]);
    expect(await reply(bot, 'hello')).not.toContain('<instructions>');
  });
});

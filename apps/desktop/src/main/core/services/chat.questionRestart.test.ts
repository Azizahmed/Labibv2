/**
 * A bot's question waits only while its turn runs: the question itself lives in memory (`AgentBridgeService`), so
 * once Labib restarts nothing is left to answer it. The reply that asked it must not still look like it waits
 * (status `streaming`): the window and the phone would show the question open and send what is typed to
 * `chat.answer`, which says "Question not found", and the person would be stuck in that chat (Jadawel 1171 #85).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Bot, Message, Thread } from '@appubot/protocol';
import { openQuestion } from '@appubot/chat-core';
import { createCore, type Core } from '../app';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';

let core: Core;
let runtime: FakeRuntime;
let root: string;
let bot: Bot;
let thread: Thread;

const makeCore = () => createCore({
  paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
  runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
  openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
  version: '0.0.0-test', hostName: 'test-mac', log: silentLogger, validate: true, port: 0, quiet: true,
});

const messages = (): Message[] => core.services.threads.messages(thread.id, { limit: 100 });
const asking = (): Message | undefined => messages().find((m) => m.parts.some((p) => p.type === 'question'));

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-question-restart-'));
  core = makeCore();
  await core.start();
  bot = core.services.bots.create({ name: 'Asker', providerId: 'claude-code' } as Parameters<typeof core.services.bots.create>[0]);
  thread = core.services.threads.chatFor(bot.id);
});

afterAll(async () => {
  await core.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('a bot’s open question when Labib restarts', () => {
  let questionId = '';

  it('is asked in a running turn, and Labib quits before it is answered', async () => {
    const asked = new Promise<string>((resolve) => {
      const off = core.ctx.bus.on((e) => { if (e.event === 'question.asked') { off(); resolve((e.payload as { questionId: string }).questionId); } });
    });
    core.services.chat.send({ threadId: thread.id, text: 'slow: what first?', attachments: [], images: [] }, 'desktop');
    await vi.waitFor(() => expect(core.services.threads.get(thread.id)?.status).toBe('running'));
    void core.services.agentBridge.ask({ botId: bot.id, threadId: thread.id } as Parameters<typeof core.services.agentBridge.ask>[0], 'What would you like me to focus on first?', ['The office', 'My agents'], 600);
    questionId = await asked;
    // what the window sees before the restart: the question waits, so typing answers it
    expect(openQuestion(messages())).toBe(questionId);
    await core.stop();
    core = makeCore();
    await core.start();
  });

  it('shows closed afterwards: its reply ended with the restart, and typing no longer goes to it', () => {
    const msg = asking();
    expect(msg).toBeDefined();
    expect(msg!.status).toBe('cancelled');
    expect(msg!.stopReason).toBe('restarted');
    // the question itself stays as it was asked (unanswered): the card shows it ended without an answer
    const q = msg!.parts.find((p) => p.type === 'question');
    expect(q).toMatchObject({ questionId });
    expect(q && 'answer' in q ? q.answer : undefined).toBeUndefined();
    expect(openQuestion(messages())).toBeUndefined();
    expect(core.services.agentBridge.isOpen(questionId)).toBe(false);
  });

  it('keeps it closed on disk, so the next start and the phone read the same', async () => {
    await core.stop();
    core = makeCore();
    await core.start();
    expect(asking()?.status).toBe('cancelled');
  });

  it('lets the person write to the bot again: what the chat box sends reaches the bot', async () => {
    const sent = core.services.chat.send({ threadId: thread.id, text: 'The office first, please', attachments: [], images: [] }, 'desktop');
    await vi.waitFor(() => expect(runtime.prompts.at(-1)?.blocks.map((b) => (b.type === 'text' ? b.text : '')).join('\n')).toContain('The office first, please'));
    // the bot hears its earlier reply was cut off by the restart, not that the person stopped it
    const said = runtime.prompts.at(-1)!.blocks.map((b) => (b.type === 'text' ? b.text : '')).join('\n');
    expect(said).toContain('[asked: What would you like me to focus on first?]');
    expect(said).toContain('[cut off when Labib restarted]');
    expect(said).not.toContain('[stopped by the user]');
    expect(core.services.threads.findMessage(thread.id, sent.userMessage.id)?.role).toBe('user');
    await core.services.chat.cancel(thread.id);
  });

  it('answers a late answer to the gone question with “not found” (the apps send the words as a message then)', () => {
    expect(() => core.services.chat.answer({ questionId, answer: 'The office' }, 'local')).toThrow(/not found/i);
  });
});

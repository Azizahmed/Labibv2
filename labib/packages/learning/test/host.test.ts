/**
 * Learning in a real AppuBot core (its services, its gateway, a fake agent runtime), plugged in the way the app does
 * it (`CoreDeps.learning`): a chat with a correction goes quiet, a reflection runs on the bot's agent in a session of
 * its own, and what it finds is written into the memory with a line in the chat that Undo takes back.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { GatewayClient } from '@appubot/client';
import type { Bot, Message, Part } from '@appubot/protocol';
import { createCore, type Core } from '../../../../apps/desktop/src/main/core/app';
import { FakeRuntime } from '../../../../apps/desktop/src/main/core/testing/fakeRuntime';
import { RpcError, silentLogger } from '../../../../apps/desktop/src/main/core/util';
import { createLearningHost, type LearningHostApi } from '../src';

let core: Core;
let runtime: FakeRuntime;
let host: LearningHostApi;
let root: string;
let ada: Bot;
/** what the next reflection answers */
let answer = 'NONE';
const reflections: { text: string; sessionId: string }[] = [];
const REFLECTION = 'Review this conversation between the user and';

const until = async (ok: () => boolean, ms = 5000) => { const t0 = Date.now(); while (!ok()) { if (Date.now() - t0 > ms) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 15)); } };
const turnEnds = (threadId: string) => new Promise<void>((resolve) => { const off = core.services.chat.onTurnCompleted((e) => { if (e.threadId === threadId) { off(); resolve(); } }); });
const messages = (threadId: string): Message[] => core.services.threads.messages(threadId, { limit: 500 });
const learnedParts = (threadId: string) => messages(threadId).flatMap((m) => m.parts.map((p, i) => ({ m, p, i }))).filter((x): x is { m: Message; p: Extract<Part, { type: 'system' }>; i: number } => x.p.type === 'system' && !!x.p.learned);
const memory = () => core.services.bots.getMemory(ada.id).memory;

async function say(threadId: string, text: string): Promise<void> {
  const done = turnEnds(threadId);
  core.services.chat.send({ threadId, text });
  await done;
}
/** a new chat with Ada (each test has its own: a chat reflects once per cool-down) */
const newChat = () => core.services.chat.startThread(ada.id).id;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-learning-'));
  core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-mac', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
    learning: (ctx) => (host = createLearningHost(ctx, { limits: { quietMs: 40, botPerDay: 100, perDay: 100 }, timeoutMs: 5_000, fail: (code, message) => new RpcError(code, message) })),
  });
  await core.start();
  await core.services.providers.refresh();
  ada = core.services.bots.update(core.services.bots.list()[0]!.id, { name: 'Ada' });
  runtime.reply = (text, sessionId) => {
    if (text.includes(REFLECTION)) { reflections.push({ text, sessionId }); return answer; }
    return 'Sure, here it is.';
  };
});
afterAll(async () => {
  await core.stop();
  rmSync(root, { recursive: true, force: true });
});
beforeEach(() => {
  reflections.length = 0;
  answer = 'NONE';
  host.update({ enabled: true, botId: ada.id, learn: true });
});

describe('a chat with a correction', () => {
  it('reflects once it goes quiet, in a session of its own, and writes the lesson into the memory', async () => {
    const chat = newChat();
    await say(chat, 'Write the update for the team');
    const chatSession = core.services.threads.get(chat)!.acpSessionId;
    const promptsBefore = runtime.prompts.filter((p) => p.sessionId === chatSession).length;
    const messagesBefore = messages(chat).length;
    answer = 'MEMORY: Prefers replies in Saudi Arabic';
    await say(chat, 'لا، قصدي اكتبها باللهجة السعودية. دايمًا رد علي بالسعودي');
    await until(() => reflections.length === 1);
    await until(() => memory().includes('Prefers replies in Saudi Arabic'));

    // the reflection: its own session, in an empty folder, no MCP servers, low effort; never the chat's
    const r = reflections[0]!;
    expect(r.sessionId).not.toBe(chatSession);
    const opened = runtime.created.at(-1)!;
    expect(opened.cwd.endsWith('learning-probe')).toBe(true);
    expect(opened.mcpServers ?? []).toEqual([]);
    expect(opened.effortId).toBe('low');
    // and closed once it answered, while the chat's own session stays up
    await until(() => !runtime.sessions.has(r.sessionId));
    expect(runtime.sessions.has(chatSession!)).toBe(true);
    // the prompt carries the correction and what it means
    expect(r.text).toContain('the user corrected you');
    expect(r.text).toContain('قصدي');
    // the chat's own agent got one prompt more (the user's message), and no turn was added to the chat
    expect(runtime.prompts.filter((p) => p.sessionId === chatSession).length).toBe(promptsBefore + 1);
    await until(() => learnedParts(chat).length === 1);
    const after = messages(chat);
    expect(after.length).toBe(messagesBefore + 2);
    expect(after.filter((m) => m.role === 'user').length).toBe(2);

    // the quiet line, under the reply, with what Undo needs
    const [line] = learnedParts(chat);
    expect(line!.p.text).toBe('Learned: Prefers replies in Saudi Arabic');
    expect(line!.m.role).toBe('agent');
    const state = host.get({ botId: ada.id });
    expect(state.bot).toEqual({ id: ada.id, learn: true });
    expect(state.items[0]).toMatchObject({ id: line!.p.learned!.id, kind: 'memory', text: 'Prefers replies in Saudi Arabic', signals: expect.arrayContaining(['correction']) });

    // Undo: the memory line goes, and the chat's line says so
    const undone = host.undo(line!.p.learned!.id);
    expect(undone.removed).toBe(true);
    expect(memory()).not.toContain('Prefers replies in Saudi Arabic');
    expect(learnedParts(chat)[0]!.p.learned!.undone).toBe(true);
    expect(host.undo(line!.p.learned!.id).removed).toBe(false);

    // the same chat doesn't reflect again within its cool-down
    answer = 'MEMORY: Likes short answers';
    await say(chat, 'No, I meant shorter than that');
    await host.flush();
    expect(reflections.length).toBe(1);
  });

  it('never learns again what the user undid', async () => {
    const chat = newChat();
    await say(chat, 'Book the room');
    answer = 'MEMORY: Prefers replies in Saudi Arabic';
    await say(chat, 'No, I meant the big room');
    await host.flush();
    expect(reflections.length).toBe(1);
    expect(reflections[0]!.text).toContain('never suggest them again');
    expect(memory()).not.toContain('Prefers replies in Saudi Arabic');
    expect(learnedParts(chat)).toEqual([]);
  });
});

describe('what is learned', () => {
  it('is nothing the memory already says', async () => {
    core.services.bots.remember(ada.id, 'Their week starts on Sunday');
    const chat = newChat();
    await say(chat, 'Plan my week');
    answer = 'MEMORY: Week starts on Sunday.\nMEMORY: Wants the plan as a table';
    await say(chat, 'Always put it in a table');
    await host.flush();
    expect(reflections.length).toBe(1);
    const lines = memory().split('\n');
    expect(lines.filter((l) => /week starts on sunday/i.test(l))).toHaveLength(1);
    expect(memory()).toContain('Wants the plan as a table');
    expect(learnedParts(chat).map((x) => x.p.text)).toEqual(['Learned: Wants the plan as a table']);
  });

  it('is never a secret: the Vault\'s values and passwords are hidden from the reflection and never written', async () => {
    core.services.vault.save({ kind: 'login', name: 'Wifi', site: 'home', username: 'me', secrets: { password: 'BlueFalcon77' } });
    const chat = newChat();
    await say(chat, 'Connect to the wifi, the password is BlueFalcon77');
    answer = 'MEMORY: Their wifi password is BlueFalcon77\nMEMORY: Their card is 4111 1111 1111 1111';
    await say(chat, 'Next time just do it without asking');
    await host.flush();
    expect(reflections.length).toBe(1);
    expect(reflections[0]!.text).not.toContain('BlueFalcon77');
    expect(memory()).not.toContain('BlueFalcon77');
    expect(memory()).not.toContain('4111');
    expect(learnedParts(chat)).toEqual([]);
  });

  it('may be a skill, which Undo deletes', async () => {
    const chat = newChat();
    await say(chat, 'Close the month');
    answer = 'SKILL: Monthly close | Closes the month in the ledger | Open the ledger; Export the trial balance; Email it to finance';
    await say(chat, 'From now on do it this way: open the ledger, export the trial balance, email it to finance');
    await host.flush();
    await until(() => learnedParts(chat).length === 1);
    expect(core.services.skills.list(ada.id).map((s) => s.name)).toContain('monthly-close');
    const [line] = learnedParts(chat);
    expect(line!.p.text).toBe('Learned a skill: monthly-close: Closes the month in the ledger');
    expect(host.undo(line!.p.learned!.id).removed).toBe(true);
    expect(core.services.skills.list(ada.id).map((s) => s.name)).not.toContain('monthly-close');
  });
});

describe('what starts a reflection', () => {
  it('a thumbs down on a reply', async () => {
    const chat = newChat();
    await say(chat, 'Summarise the meeting');
    const reply = messages(chat).filter((m) => m.role === 'agent').at(-1)!;
    answer = 'MEMORY: Wants meeting summaries as action items';
    core.services.chat.react(chat, reply.id, 'user', '👎');
    await until(() => reflections.length === 1);
    expect(reflections[0]!.text).toContain('the user reacted unhappily to a reply');
    expect(reflections[0]!.text).toContain('[the user reacted 👎]');
    await until(() => memory().includes('Wants meeting summaries as action items'));
  });

  it('nothing at all in a chat without a signal', async () => {
    const chat = newChat();
    await say(chat, 'Summarise the meeting');
    await say(chat, 'Thanks, that is great');
    await host.flush();
    expect(reflections).toEqual([]);
  });

  it('nothing for a bot whose switch is off, nor for any bot with the global switch off', async () => {
    host.update({ botId: ada.id, learn: false });
    let chat = newChat();
    await say(chat, 'Draft the email');
    await say(chat, 'No, I meant a formal one');
    await host.flush();
    expect(reflections).toEqual([]);
    host.update({ botId: ada.id, learn: true, enabled: false });
    chat = newChat();
    await say(chat, 'Draft the email');
    await say(chat, 'No, I meant a formal one');
    await host.flush();
    expect(reflections).toEqual([]);
    expect(host.get({ botId: ada.id })).toMatchObject({ enabled: false, bot: { learn: true } });
  });
});

describe('the window\'s calls', () => {
  it('learning.get, learning.update and learning.undo answer the owner, checked against the protocol', async () => {
    const c = new GatewayClient({
      baseUrl: `http://127.0.0.1:${core.gateway.port}`, token: core.ownerToken, device: { id: 'owner-window', name: 'window', platform: 'cli' },
      WebSocketImpl: WebSocket as unknown as typeof globalThis.WebSocket, callTimeoutMs: 10_000,
    });
    await new Promise<void>((resolve, reject) => {
      const off = c.onState((s, err) => { if (s === 'connected') { off(); resolve(); } if (s === 'unauthorized') { off(); reject(new Error(String(err))); } });
      c.connect();
    });
    try {
      const got = await c.call('learning.get', { botId: ada.id });
      expect(got.enabled).toBe(true);
      expect(got.items.length).toBeGreaterThan(0);
      const off = await c.call('learning.update', { botId: ada.id, learn: false });
      expect(off.bot).toEqual({ id: ada.id, learn: false });
      const kept = got.items.find((i) => !i.undoneAt)!;
      const r = await c.call('learning.undo', { id: kept.id });
      expect(r.item.undoneAt).toBeTypeOf('number');
      await expect(c.call('learning.undo', { id: 'nope' })).rejects.toMatchObject({ code: 'not_found' });
    } finally {
      c.close();
    }
  });
});

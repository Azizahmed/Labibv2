/**
 * LABIB (wave 4): an agent's voice conversation is a thread of its own (`threads.voice`, `Thread.voice`), the window's
 * Conversation tab. It is made once and found again with what was said in it; a spoken turn sent there stays there and
 * never makes it the agent's current chat, so the chat (the Home tab) is left as it was; when a call ends the agent is
 * asked what to remember from it, as a chat left for another is; the agent's own session may not ask for either.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { GatewayClient } from '@appubot/client';
import { botThreads, currentChat, type Bot, type Message } from '@appubot/protocol';
import type { McpServerStdio, PromptBlock } from '@appubot/agent-runtime';
import { createCore, type Core } from './app';
import { FakeRuntime } from './testing/fakeRuntime';
import { silentLogger } from './util';

const WS = WebSocket as unknown as typeof globalThis.WebSocket;
let core: Core;
let runtime: FakeRuntime;
let owner: GatewayClient;
let root: string;
let bot: Bot;

function connect(token: string, id: string): Promise<GatewayClient> {
  const c = new GatewayClient({ baseUrl: `http://127.0.0.1:${core.gateway.port}`, token, device: { id, name: id, platform: 'cli' }, WebSocketImpl: WS, callTimeoutMs: 10_000 });
  return new Promise((resolve, reject) => {
    const off = c.onState((s, err) => { if (s === 'connected') { off(); resolve(c); } if (s === 'unauthorized') { off(); reject(new Error(err)); } });
    c.connect();
  });
}
const words = (ms: Message[]) => ms.flatMap((m) => m.parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])));
const messagesOf = async (id: string) => (await owner.call('threads.get', { id })).messages;
/** the hidden turn that asks the agent what to remember (`renderMemorySavePrompt`) */
const isMemorySave = (blocks: PromptBlock[]) => blocks.some((b) => b.type === 'text' && b.text.includes('The user has moved on from this thread'));

/** One turn through the gateway, answered by the fake agent: the thread it went to. */
async function turn(params: { botId?: string; threadId?: string }, text: string): Promise<string> {
  const done = new Set<string>();
  const off = owner.on('message.completed', (p) => { done.add(p.messageId); });
  const sent = await owner.call('chat.send', { ...params, text });
  await vi.waitFor(() => expect(done.has(sent.agentMessageId)).toBe(true), { timeout: 8000 });
  off();
  return sent.userMessage.threadId;
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-voice-thread-'));
  core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-mac', log: silentLogger, validate: true, port: 0, host: '127.0.0.1', quiet: true,
    computerBackends: () => [], helperTransport: () => null,
  });
  await core.start();
  await core.services.providers.refresh();
  owner = await connect(core.ownerToken, 'voice-thread');
  // the fake agent asks before running `ls`: say yes, as the person would
  owner.on('permission.requested', (p) => { void owner.call('permissions.respond', { id: p.id, optionId: 'allow' }); });
  bot = (await owner.call('bots.list'))[0]!;
});

afterAll(async () => {
  owner?.close();
  await core?.stop();
  rmSync(root, { recursive: true, force: true });
});

describe("an agent's voice conversation (wave 4)", () => {
  let home: string;
  let voice: string;

  it('is made once, marked as the voice one, and never the chat or in its thread list', async () => {
    home = await turn({ botId: bot.id }, 'Typed in the chat');
    const made = await owner.call('threads.voice', { botId: bot.id });
    expect(made).toMatchObject({ botId: bot.id, voice: true, lastActiveAt: 0 });
    voice = made.id;
    expect(voice).not.toBe(home);
    // asked again (the tab opened again, the phone's call): the same thread
    expect((await owner.call('threads.voice', { botId: bot.id })).id).toBe(voice);
    const threads = await owner.call('threads.list', { botId: bot.id });
    expect(threads.some((t) => t.id === voice && t.voice)).toBe(true);
    expect(currentChat(threads, bot.id)?.id).toBe(home);
    expect(botThreads(threads, bot.id).map((t) => t.id)).not.toContain(voice);
  });

  it('keeps a spoken turn in itself: the chat stays the current one and never shows it', async () => {
    expect(await turn({ botId: bot.id, threadId: voice }, 'Said in the call')).toBe(voice);
    // the chat is still where a turn that names no thread goes (routines, Telegram, an older phone)
    expect((await owner.call('threads.create', { botId: bot.id })).id).toBe(home);
    expect(await turn({ botId: bot.id }, 'Typed again')).toBe(home);
    expect(words(await messagesOf(home))).toContain('Typed again');
    expect(words(await messagesOf(home))).not.toContain('Said in the call');
    expect(words(await messagesOf(voice))).toContain('Said in the call');
    const after = (await owner.call('threads.get', { id: voice })).thread;
    expect(after.lastActiveAt ?? 0).toBe(0);
    // the voice conversation can't be made the chat either (Telegram's /chats)
    expect(() => core.services.chat.useThread(voice)).toThrow(/voice conversation/);
  });

  it('keeps what was said for next time: found again with its messages', async () => {
    const again = await owner.call('threads.voice', { botId: bot.id });
    expect(again.id).toBe(voice);
    expect(words(await messagesOf(again.id))).toContain('Said in the call');
  });

  // LABIB: the chat's remember step ran when the person moved to another chat; the voice conversation is never left
  // that way, so the end of a call runs it (`threads.callEnded`)
  it('remembers what was said in a call when it ends: once per call, and only when the call had turns', async () => {
    const sid = (await owner.call('threads.get', { id: voice })).thread.acpSessionId;
    const saves = () => runtime.prompts.filter((p) => p.sessionId === sid && isMemorySave(p.blocks)).length;
    expect(saves()).toBe(0);
    await owner.call('threads.callEnded', { id: voice });
    await vi.waitFor(() => expect(saves()).toBe(1), { timeout: 8000 });
    // the call's end said twice (the menu bar's window and the main one), or a call with no turns: nothing more
    await owner.call('threads.callEnded', { id: voice });
    await new Promise((r) => setTimeout(r, 300));
    expect(saves()).toBe(1);
    // the next call, with a turn: remembered again when it ends
    await turn({ botId: bot.id, threadId: voice }, 'Said in the next call');
    await owner.call('threads.callEnded', { id: voice });
    await vi.waitFor(() => expect(saves()).toBe(2), { timeout: 8000 });
    // only for the voice conversation: the chat remembers when it is left
    await expect(owner.call('threads.callEnded', { id: home })).rejects.toMatchObject({ code: 'invalid_params' });
    // nothing of the hidden turn shows in the call's thread
    expect(words(await messagesOf(voice)).some((w) => w.includes('moved on from this thread'))).toBe(false);
  });

  it("isn't the agent's own to ask for", async () => {
    const created = runtime.created.filter((c) => c.env?.APPUBOT_THREAD_ID === voice).at(-1)!;
    const agent = await connect((created.mcpServers![0]! as McpServerStdio).env.APPUBOT_TOKEN!, 'agent-voice');
    await expect(agent.call('threads.voice', { botId: bot.id })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(agent.call('threads.callEnded', { id: voice })).rejects.toMatchObject({ code: 'forbidden' });
    agent.close();
  });
});

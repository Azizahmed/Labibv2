/**
 * LABIB (wave 5 fix, re-check of b849cc9): the desktop's new thread tab ("+", Ctrl+N, the panel's New thread) asks
 * `threads.start` for a `quiet`, `fresh` thread. The window then shows it, and its ThreadView, finding the agent's
 * current thread empty and idle, asks `threads.start { botId }` again without `quiet` (ThreadView.tsx, "a thread never
 * sits empty"). In the built app that second call greeted the thread ("Working 3s", the tab renamed "Greeting"). This
 * runs the window's calls in that order over the real gateway, against a core with thread openers on.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { GatewayClient } from '@appubot/client';
import type { Bot } from '@appubot/protocol';
import { createCore, type Core } from './app';
import { FakeRuntime } from './testing/fakeRuntime';
import { silentLogger } from './util';

const WS = WebSocket as unknown as typeof globalThis.WebSocket;
let core: Core | undefined;
let owner: GatewayClient | undefined;
let runtime: FakeRuntime;
let root: string | undefined;

const until = async (test: () => boolean | Promise<boolean>, ms = 4000) => {
  const end = Date.now() + ms;
  while (!(await test())) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 10)); }
};
const promptsOf = (): string[] => runtime.prompts.map((p) => p.blocks.map((b) => (b.type === 'text' ? b.text : '')).join('\n'));
// the turns that open a thread: the bot's opening line, or a bot nobody talked to setting itself up
const openers = () => promptsOf().filter((p) => p.includes('Open the thread yourself') || p.includes('set yourself up')).length;

async function start(): Promise<{ c: Core; o: GatewayClient; bot: Bot }> {
  root = mkdtempSync(join(tmpdir(), 'labib-quiet-tab-'));
  const c = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => (runtime = new FakeRuntime(hooks)),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: async () => ({ shown: true }),
    version: '0.0.0-test', hostName: 'test-mac', log: silentLogger, validate: true, port: 0, host: '127.0.0.1', quiet: true,
    computerBackends: () => [], helperTransport: () => null, threadOpeners: true,
  });
  core = c;
  await c.start();
  runtime.reply = (text) => (text.includes('Open the thread yourself') ? 'Morning!' : text.includes('set yourself up') ? 'Hi, I’m new here.' : 'Done.');
  const o = new GatewayClient({ baseUrl: `http://127.0.0.1:${c.gateway.port}`, token: c.ownerToken, device: { id: 'quiet', name: 'quiet', platform: 'cli' }, WebSocketImpl: WS, callTimeoutMs: 10_000 });
  owner = o;
  await new Promise<void>((resolve) => { const off = o.onState((s) => { if (s === 'connected') { off(); resolve(); } }); o.connect(); });
  return { c, o, bot: (await o.call('bots.list'))[0]! };
}

afterEach(async () => {
  owner?.close();
  await core?.stop();
  owner = undefined; core = undefined;
  if (root) rmSync(root, { recursive: true, force: true });
  root = undefined;
});

describe("the window's new thread tab, as the window calls it", () => {
  it('stays quiet when its ThreadView asks for the empty thread it shows, and is removed when closed unused', async () => {
    const { c, o, bot } = await start();
    // the agent has been talked to (its first chat answered)
    const home = c.services.threads.chatFor(bot.id);
    await o.call('chat.send', { threadId: home.id, text: 'hello', attachments: [], images: [] });
    await until(() => c.services.threads.messages(home.id).some((m) => m.role === 'agent' && m.status === 'complete'));
    const before = openers();

    // "+": lib/actions.ts startThread
    const tab = await o.call('threads.start', { botId: bot.id, quiet: true, fresh: true });
    expect(tab.quiet).toBe(true);
    // the tab comes on screen: ThreadView's effect for the agent's current, empty, idle thread
    expect((await o.call('threads.start', { botId: bot.id })).id).toBe(tab.id);
    await new Promise((r) => setTimeout(r, 250));
    expect(openers()).toBe(before);
    const shown = await o.call('threads.get', { id: tab.id });
    expect(shown.messages).toHaveLength(0);
    expect(shown.thread.title).toBe('New thread');
    expect(shown.thread.status).toBe('idle');

    // the tab closed unused: lib/actions.ts closeThreadTab
    expect(await o.call('threads.delete', { id: tab.id, ifEmpty: true })).toEqual({ ok: true });
    expect((await o.call('threads.list', { botId: bot.id })).map((t) => t.id)).not.toContain(tab.id);

    // a quiet tab written in is answered, and then kept on close
    const used = await o.call('threads.start', { botId: bot.id, quiet: true, fresh: true });
    await o.call('threads.start', { botId: bot.id });
    await o.call('chat.send', { threadId: used.id, text: 'check my inbox', attachments: [], images: [] });
    await until(() => c.services.threads.messages(used.id).some((m) => m.role === 'agent' && m.status === 'complete'));
    expect(c.services.threads.messages(used.id).map((m) => m.role)).toEqual(['user', 'agent']);
    expect(await o.call('threads.delete', { id: used.id, ifEmpty: true })).toEqual({ ok: true, kept: true });
    expect(openers()).toBe(before);
  });

  it('marks an empty current thread quiet when "+" hands it back, so showing it greets nobody', async () => {
    const { c, o, bot } = await start();
    const home = c.services.threads.chatFor(bot.id);
    await o.call('chat.send', { threadId: home.id, text: 'hello', attachments: [], images: [] });
    await until(() => c.services.threads.messages(home.id).some((m) => m.role === 'agent' && m.status === 'complete'));
    const empty = c.services.threads.create({ botId: bot.id, source: 'desktop' });
    const before = openers();
    // "+" without `fresh` (Ctrl+N from an older tab state) gets the empty current thread back, now quiet
    const got = await o.call('threads.start', { botId: bot.id, quiet: true });
    expect(got.id).toBe(empty.id);
    expect(got.quiet).toBe(true);
    await o.call('threads.start', { botId: bot.id });
    await new Promise((r) => setTimeout(r, 250));
    expect(openers()).toBe(before);
    expect(c.services.threads.messages(empty.id)).toHaveLength(0);
  });

  it("keeps a brand-new agent's onboarding greeting in its first chat", async () => {
    const { c, o, bot } = await start();
    // nobody has talked to it: Home's ThreadView asks for its chat, and it sets itself up there
    const first = await o.call('threads.start', { botId: bot.id });
    await until(() => c.services.threads.messages(first.id).some((m) => m.status === 'complete'));
    expect(promptsOf().some((p) => p.includes('set yourself up'))).toBe(true);
  });
});

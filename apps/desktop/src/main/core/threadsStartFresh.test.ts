/**
 * LABIB (wave 5): the desktop's "+" tab asks `threads.start` for a `fresh` thread, so it gets a new one even while the
 * agent's current thread is still empty (that one is already on screen, in Home or a tab). Without it, an empty current
 * thread is handed back as before (the phone's and Telegram's new chat, an older desktop).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { GatewayClient } from '@appubot/client';
import { currentChat, type Bot } from '@appubot/protocol';
import { createCore, type Core } from './app';
import { FakeRuntime } from './testing/fakeRuntime';
import { silentLogger } from './util';

const WS = WebSocket as unknown as typeof globalThis.WebSocket;
let core: Core;
let owner: GatewayClient;
let root: string;
let bot: Bot;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-threads-fresh-'));
  core = createCore({
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-mac', log: silentLogger, validate: true, port: 0, host: '127.0.0.1', quiet: true,
    computerBackends: () => [], helperTransport: () => null,
  });
  await core.start();
  await core.services.providers.refresh();
  owner = new GatewayClient({ baseUrl: `http://127.0.0.1:${core.gateway.port}`, token: core.ownerToken, device: { id: 'fresh', name: 'fresh', platform: 'cli' }, WebSocketImpl: WS, callTimeoutMs: 10_000 });
  await new Promise<void>((resolve) => { const off = owner.onState((s) => { if (s === 'connected') { off(); resolve(); } }); owner.connect(); });
  bot = (await owner.call('bots.list'))[0]!;
});

afterAll(async () => {
  owner?.close();
  await core?.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('threads.start, fresh (wave 5)', () => {
  it('gives a new thread each time with `fresh`, and the empty current one again without it', async () => {
    const first = await owner.call('threads.start', { botId: bot.id });
    // nobody has written in it yet: asked again, the same one
    expect((await owner.call('threads.start', { botId: bot.id })).id).toBe(first.id);
    // the "+" tab: a new one, now the agent's current thread
    const second = await owner.call('threads.start', { botId: bot.id, fresh: true });
    expect(second.id).not.toBe(first.id);
    const third = await owner.call('threads.start', { botId: bot.id, fresh: true });
    expect(new Set([first.id, second.id, third.id]).size).toBe(3);
    expect(currentChat(await owner.call('threads.list', { botId: bot.id }), bot.id)?.id).toBe(third.id);
    // the earlier ones stay in the agent's list (a closed tab opens again from the Threads tab)
    const ids = (await owner.call('threads.list', { botId: bot.id })).map((t) => t.id);
    expect(ids).toEqual(expect.arrayContaining([first.id, second.id, third.id]));
  });

  // LABIB (wave 5 fix): a thread tab closed before anything was said in it leaves no empty thread behind
  it('deletes a thread `ifEmpty` only while nothing was said in it', async () => {
    const empty = await owner.call('threads.start', { botId: bot.id, fresh: true, quiet: true });
    expect(await owner.call('threads.delete', { id: empty.id, ifEmpty: true })).toEqual({ ok: true });
    expect((await owner.call('threads.list', { botId: bot.id })).some((t) => t.id === empty.id)).toBe(false);
    const used = await owner.call('threads.start', { botId: bot.id, fresh: true, quiet: true });
    await owner.call('chat.send', { botId: bot.id, threadId: used.id, text: 'keep me' });
    expect(await owner.call('threads.delete', { id: used.id, ifEmpty: true })).toEqual({ ok: true, kept: true });
    expect((await owner.call('threads.list', { botId: bot.id })).some((t) => t.id === used.id)).toBe(true);
  });
});

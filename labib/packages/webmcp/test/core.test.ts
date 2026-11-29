/**
 * WebMCP through AppuBot's real core, with no Electron: the gateway, its role checks and its cards, `CoreDeps.web` given
 * the way the desktop app gives it (`createWebMcpHost`), and a fake browser of fake pages in place of the windows.
 * A gateway client with an agent token is what AppuBot's MCP bridge is; the owner's client is the window that answers
 * the card. And a core given no `web` (the headless computer) says the tools are not there.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { GatewayClient } from '@appubot/client';
import type { EventPayload } from '@appubot/protocol';
import { createCore, type Core } from '../../../../apps/desktop/src/main/core/app';
import type { CoreDeps } from '../../../../apps/desktop/src/main/core/context';
import { FakeRuntime } from '../../../../apps/desktop/src/main/core/testing/fakeRuntime';
import { silentLogger } from '../../../../apps/desktop/src/main/core/util';
import { createWebMcpHost } from '../src';
import { FakeBrowser, type FakeSite } from './fakePage';

const shop: FakeSite = (win) => {
  win.navigator.modelContext.registerTool({
    name: 'track_order', description: 'Where an order is', annotations: { readOnlyHint: true },
    inputSchema: { type: 'object', properties: { order: { type: 'string', pattern: '^[0-9]+$' } }, required: ['order'] },
    execute: ({ order }: { order: string }) => ({ order, status: 'shipped', cookie: '(the page decides what it answers)' }),
  });
  return { title: 'Shop' };
};

interface Env { core: Core; root: string; clients: GatewayClient[]; browser: FakeBrowser }

async function start(web: boolean): Promise<Env> {
  const root = mkdtempSync(join(tmpdir(), 'labib-webmcp-'));
  const dataDir = join(root, 'data');
  const browser = new FakeBrowser({ 'https://shop.example/': shop });
  const deps: CoreDeps = {
    paths: { dataDir, botsRoot: join(root, 'bots'), filesDir: join(dataDir, 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-mac', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
    ...(web ? { web: (ctx) => createWebMcpHost(ctx, browser) } : {}),
  };
  const core = createCore(deps);
  await core.start();
  await core.services.providers.refresh();
  return { core, root, clients: [], browser };
}

async function connect(env: Env, token: string, id: string): Promise<GatewayClient> {
  const c = new GatewayClient({
    baseUrl: `http://127.0.0.1:${env.core.gateway.port}`, token, device: { id, name: id, platform: 'cli' },
    WebSocketImpl: WebSocket as unknown as typeof globalThis.WebSocket, callTimeoutMs: 15_000,
  });
  env.clients.push(c);
  await new Promise<void>((resolve, reject) => {
    const off = c.onState((s, err) => { if (s === 'connected') { off(); resolve(); } if (s === 'unauthorized') { off(); reject(new Error(`unauthorized: ${err}`)); } });
    c.connect();
  });
  return c;
}

const nextCard = (env: Env) => new Promise<EventPayload<'question.asked'>>((resolve) => {
  const off = env.core.ctx.bus.on((e) => {
    if (e.event !== 'question.asked') return;
    off();
    resolve(e.payload as EventPayload<'question.asked'>);
  });
});

async function stop(env: Env) {
  for (const c of env.clients) c.close();
  await env.core.stop();
  rmSync(env.root, { recursive: true, force: true });
}

describe('agent.web on the desktop (CoreDeps.web given)', () => {
  let env: Env;
  beforeAll(async () => { env = await start(true); });
  afterAll(async () => { await stop(env); });

  const ctxOf = () => {
    const bot = env.core.services.bots.list()[0]!;
    return { botId: bot.id, threadId: env.core.services.threads.chatFor(bot.id).id };
  };

  it('a bot opens a page, the user allows the site on a card in its chat, and the tool answers', async () => {
    const a = ctxOf();
    const agent = await connect(env, env.core.ctx.auth.issueAgentToken(a), 'agent-bridge');
    const owner = await connect(env, env.core.ownerToken, 'owner-window');

    const opened = await agent.call('agent.web', { tool: 'web_open', args: { url: 'https://shop.example/' } });
    expect(opened.text).toContain('Tab 1: “Shop” https://shop.example/');
    expect(opened.text).toContain('- track_order [read-only]: Where an order is');

    // a wrong input runs nothing and raises no card
    const wrong = await agent.call('agent.web', { tool: 'web_call', args: { tab_id: '1', tool: 'track_order', input: { order: 'abc' } } });
    expect(wrong).toMatchObject({ isError: true, text: expect.stringContaining('input.order: should match the pattern ^[0-9]+$') });

    const card = nextCard(env);
    const call = agent.call('agent.web', { tool: 'web_call', args: { tab_id: '1', tool: 'track_order', input: { order: '42' } } });
    const q = await card;
    expect(q.threadId).toBe(a.threadId);
    expect(q.question).toContain('to use the tools shop.example offers, in this chat?');
    expect(q.options).toEqual(["Don't allow", 'Allow']);
    // the bot can't answer its own card: only the user's window can
    await expect(agent.call('chat.answer', { questionId: q.questionId, answer: 'Allow' })).rejects.toMatchObject({ code: 'forbidden' });
    await owner.call('chat.answer', { questionId: q.questionId, answer: 'Allow' });
    const r = await call;
    expect(r.isError).toBeUndefined();
    expect(r.text).toContain('<page-data site="https://shop.example" tool="track_order">');
    expect(r.text).toContain('"status": "shipped"');

    // allowed for this site in this chat: the next call asks nothing
    let asked = false;
    const off = env.core.ctx.bus.on((e) => { if (e.event === 'question.asked') asked = true; });
    const again = await agent.call('agent.web', { tool: 'web_call', args: { tab_id: '1', tool: 'track_order', input: { order: '7' } } });
    off();
    expect(again.text).toContain('"order": "7"');
    expect(asked).toBe(false);

    expect(await agent.call('agent.web', { tool: 'web_close', args: { tab_id: '1' } })).toEqual({ text: 'Tab 1 is closed.' });
  });

  it('only an agent session may call it: the window and a phone may not', async () => {
    const owner = await connect(env, env.core.ownerToken, 'owner-2');
    await expect(owner.call('agent.web', { tool: 'web_tools', args: {} })).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('a chat can\'t reach another chat\'s tab, even of the same bot', async () => {
    const bot = env.core.services.bots.list()[0]!;
    const mine = { botId: bot.id, threadId: env.core.services.threads.chatFor(bot.id).id };
    const other = { botId: bot.id, threadId: env.core.services.threads.create({ botId: bot.id }).id };
    const a = await connect(env, env.core.ctx.auth.issueAgentToken(mine), 'agent-a');
    const b = await connect(env, env.core.ctx.auth.issueAgentToken(other), 'agent-b');
    const opened = await a.call('agent.web', { tool: 'web_open', args: { url: 'https://shop.example/' } });
    const id = /Tab (\d+)/.exec(opened.text)![1]!;
    expect(await b.call('agent.web', { tool: 'web_tools', args: { tab_id: id } })).toMatchObject({ isError: true, text: expect.stringContaining(`There is no tab ${id} in this chat`) });
  });
});

describe('agent.web where the app gives no browser (the headless computer)', () => {
  let env: Env;
  beforeAll(async () => { env = await start(false); });
  afterAll(async () => { await stop(env); });

  it('says web pages are not available here', async () => {
    const bot = env.core.services.bots.list()[0]!;
    const agent = await connect(env, env.core.ctx.auth.issueAgentToken({ botId: bot.id, threadId: env.core.services.threads.chatFor(bot.id).id }), 'agent');
    const r = await agent.call('agent.web', { tool: 'web_open', args: { url: 'https://shop.example/' } });
    expect(r).toEqual({ text: 'Web pages with tools (WebMCP) open only in the Labib app on a computer with a screen, not here.', isError: true });
    expect(env.browser.tabs.size).toBe(0);
  });
});

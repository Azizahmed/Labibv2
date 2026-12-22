/**
 * A web page's outward actions wait the core's countdown with Undo (labib/packages/outward), through AppuBot's real
 * core and gateway as webmcp's core.test.ts runs it: a page tool that sends (`send_message`) and a click on a page's
 * Send button run only once the countdown has ended, never after the person's Undo; a tool that only reads runs at once.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { GatewayClient } from '@appubot/client';
import type { EventPayload } from '@appubot/protocol';
import { createCore, type Core } from '../../../../apps/desktop/src/main/core/app';
import { FakeRuntime } from '../../../../apps/desktop/src/main/core/testing/fakeRuntime';
import { silentLogger } from '../../../../apps/desktop/src/main/core/util';
import { createWebMcpHost } from '../src';
import { FakeBrowser, type FakeSite } from './fakePage';

const DELAY = 500;
/** what the page's tools ran */
const ran: string[] = [];

const mail: FakeSite = (win) => {
  win.navigator.modelContext.provideContext({ tools: [
    { name: 'send_message', description: 'Send a message', inputSchema: { type: 'object', properties: { to: { type: 'string' } } }, execute: ({ to }: { to: string }) => { ran.push(`send_message ${to}`); return 'sent'; } },
    { name: 'list_messages', description: 'The inbox', annotations: { readOnlyHint: true }, execute: () => { ran.push('list_messages'); return '[]'; } },
  ] });
  return { title: 'Mail' };
};

let core: Core;
let root: string;
const clients: GatewayClient[] = [];
let browser: FakeBrowser;
const events: { event: string; payload: unknown }[] = [];

async function connect(token: string, id: string): Promise<GatewayClient> {
  const c = new GatewayClient({ baseUrl: `http://127.0.0.1:${core.gateway.port}`, token, device: { id, name: id, platform: 'cli' }, WebSocketImpl: WebSocket as unknown as typeof globalThis.WebSocket, callTimeoutMs: 15_000 });
  clients.push(c);
  await new Promise<void>((resolve, reject) => {
    const off = c.onState((s, err) => { if (s === 'connected') { off(); resolve(); } if (s === 'unauthorized') { off(); reject(new Error(err)); } });
    c.connect();
  });
  return c;
}

const pendings = () => events.filter((e) => e.event === 'outward.pending').map((e) => e.payload as EventPayload<'outward.pending'>);
const settledOf = (id: string) => events.find((e) => e.event === 'outward.settled' && (e.payload as { id: string }).id === id)?.payload as EventPayload<'outward.settled'> | undefined;
async function nextPending(n: number): Promise<EventPayload<'outward.pending'>> {
  const end = Date.now() + 5000;
  while (pendings().length < n) {
    if (Date.now() > end) throw new Error('no countdown');
    await new Promise((r) => setTimeout(r, 10));
  }
  return pendings()[n - 1]!;
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-webmcp-outward-'));
  const dataDir = join(root, 'data');
  browser = new FakeBrowser({ 'https://mail.example/': mail });
  browser.html['https://mail.example/'] = '<title>Mail</title><body><textarea aria-label="Message"></textarea><button id="send">Send</button><button id="next">Next</button></body>';
  core = createCore({
    paths: { dataDir, botsRoot: join(root, 'bots'), filesDir: join(dataDir, 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-mac', log: silentLogger, validate: true, port: 0, quiet: true,
    computerBackends: () => [], helperTransport: () => null,
    web: (ctx) => createWebMcpHost(ctx, browser),
    undoDelayMs: DELAY,
  });
  await core.start();
  core.ctx.bus.on((e) => { if (e.event.startsWith('outward.')) events.push({ event: e.event, payload: e.payload }); });
}, 30_000);

afterAll(async () => {
  for (const c of clients) c.close();
  await core?.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('a web page’s outward actions wait with Undo', () => {
  it('runs a page tool that sends only after the countdown, never after Undo; one that reads at once', async () => {
    const bot = core.services.bots.list()[0]!;
    const a = { botId: bot.id, threadId: core.services.threads.chatFor(bot.id).id };
    const agent = await connect(core.ctx.auth.issueAgentToken(a), 'agent-web');
    const owner = await connect(core.ownerToken, 'desktop');
    await agent.call('agent.web', { tool: 'web_open', args: { url: 'https://mail.example/' } });
    // the site's Allow first (a card the person answers), so the countdown comes after it
    const card = new Promise<EventPayload<'question.asked'>>((resolve) => { const off = core.ctx.bus.on((e) => { if (e.event === 'question.asked') { off(); resolve(e.payload as EventPayload<'question.asked'>); } }); });
    const reading = agent.call('agent.web', { tool: 'web_call', args: { tab_id: '1', tool: 'list_messages' } });
    await owner.call('chat.answer', { questionId: (await card).questionId, answer: 'Allow' });
    expect((await reading).isError).toBeUndefined();
    expect(ran).toEqual(['list_messages']);
    expect(pendings()).toEqual([]);

    // Undo: never runs, and the bot hears why
    const undone = agent.call('agent.web', { tool: 'web_call', args: { tab_id: '1', tool: 'send_message', input: { to: 'omar' } } });
    const h1 = await nextPending(1);
    expect(h1).toMatchObject({ kind: 'send', threadId: a.threadId, labels: ['mail.example · send message'], actions: [{ app: 'mail.example', verb: 'send', object: 'message' }] });
    expect(await owner.call('outward.undo', { id: h1.id })).toEqual({ undone: true });
    expect(await undone).toMatchObject({ isError: true, text: expect.stringContaining('pressed Undo') });
    await new Promise((r) => setTimeout(r, DELAY * 2));
    expect(ran).not.toContain('send_message omar');
    expect(settledOf(h1.id)).toMatchObject({ outcome: 'undone', by: 'desktop' });

    // counted down: runs once
    const at = Date.now();
    const sent = await agent.call('agent.web', { tool: 'web_call', args: { tab_id: '1', tool: 'send_message', input: { to: 'sara' } } });
    expect(Date.now() - at).toBeGreaterThanOrEqual(DELAY - 20);
    expect(sent.text).toContain('sent');
    expect(ran.filter((x) => x === 'send_message sara')).toHaveLength(1);
    expect(settledOf((await nextPending(2)).id)).toMatchObject({ outcome: 'done' });

    // no bot may undo its own countdown
    const third = agent.call('agent.web', { tool: 'web_call', args: { tab_id: '1', tool: 'send_message', input: { to: 'lina' } } });
    const h3 = await nextPending(3);
    await expect(agent.call('outward.undo', { id: h3.id })).rejects.toThrow(/not allowed/);
    await third;
    expect(ran).toContain('send_message lina');
  });

  it('holds a click on the page’s Send button, and lets Next through at once', async () => {
    const bot = core.services.bots.list()[0]!;
    const a = { botId: bot.id, threadId: core.services.threads.chatFor(bot.id).id };
    const agent = await connect(core.ctx.auth.issueAgentToken(a), 'agent-click');
    const owner = await connect(core.ownerToken, 'desktop-2');
    const before = pendings().length;
    const outline = (await agent.call('agent.web', { tool: 'web_read', args: { tab_id: '1' } })).text;
    const ref = (name: string) => new RegExp(`\\[(e\\d+)\\] button "${name}"`).exec(outline)![1]!;
    const clicks = () => browser.dom('1').document.getElementById('send')!;
    let clicked = 0;
    clicks().addEventListener('click', () => { clicked++; });

    const at = Date.now();
    expect((await agent.call('agent.web', { tool: 'web_click', args: { tab_id: '1', ref: ref('Next') } })).isError).toBeUndefined();
    expect(Date.now() - at).toBeLessThan(DELAY);
    expect(pendings()).toHaveLength(before);

    const undone = agent.call('agent.web', { tool: 'web_click', args: { tab_id: '1', ref: ref('Send') } });
    const h = await nextPending(before + 1);
    expect(h).toMatchObject({ kind: 'send', labels: ['mail.example · click button (Send)'] });
    await owner.call('outward.undo', { id: h.id });
    expect((await undone).text).toMatch(/pressed Undo/);
    await new Promise((r) => setTimeout(r, DELAY * 2));
    expect(clicked).toBe(0);

    // read again (the click's refs belong to the latest read), then let it count down
    const again = (await agent.call('agent.web', { tool: 'web_read', args: { tab_id: '1' } })).text;
    const sendRef = new RegExp('\\[(e\\d+)\\] button "Send"').exec(again)![1]!;
    expect((await agent.call('agent.web', { tool: 'web_click', args: { tab_id: '1', ref: sendRef } })).isError).toBeUndefined();
    expect(clicked).toBe(1);
  });

  it('in a tab of the person’s own Chrome too: a point of a picture on Send, and the shortcut that sends', async () => {
    const bot = core.services.bots.list()[0]!;
    const a = { botId: bot.id, threadId: core.services.threads.create({ botId: bot.id }).id };
    const agent = await connect(core.ctx.auth.issueAgentToken(a), 'agent-chrome');
    const owner = await connect(core.ownerToken, 'desktop-3');
    const tabs = core.services.bridge.tabs;
    const [t] = tabs.sync('chrome', [{ tabId: 3, ...a, url: 'https://mail.example/', title: 'Mail', tools: [] }]);
    let there = 'button "Send"';
    const acted: string[] = [];
    const off = core.ctx.bus.on((e) => {
      if (e.event !== 'tabs.request') return;
      const r = e.payload as EventPayload<'tabs.request'>;
      if (r.request.op === 'act') acted.push(r.request.action.kind);
      const value = r.request.op === 'find' ? { ok: true, ref: 'e1', token: 'tk', label: there } : r.request.op === 'act' ? { ok: true, how: 'input', label: there } : { token: 'tk', title: 'Mail', items: [], more: 0, text: '', textChars: 0 };
      setTimeout(() => tabs.result('chrome', { id: r.id, ok: true, value }), 1);
    });
    const web = (tool: string, args: object) => agent.call('agent.web', { tool, args: { tab_id: t!.ref, ...args } });
    for (const [label, tool, args] of [['button "Send"', 'web_click', { x: 5, y: 5 }], ['textbox "Message"', 'web_key', { key: 'Ctrl+Enter' }], ['button "Send"', 'web_key', { key: 'Enter' }]] as const) {
      there = label;
      const before = pendings().length;
      const going = web(tool, args);
      const h = await nextPending(before + 1);
      expect(h).toMatchObject({ kind: 'send' });
      await owner.call('outward.undo', { id: h.id });
      expect((await going).text).toMatch(/pressed Undo/);
      expect(acted).toEqual([]);
    }
    // resting the pointer on it, and an ordinary key, wait for nothing
    const before = pendings().length;
    await web('web_click', { x: 5, y: 5, how: 'hover' }); await web('web_key', { key: 'ArrowDown' });
    expect(pendings()).toHaveLength(before); expect(acted).toEqual(['click', 'key']);
    off();
  });
});

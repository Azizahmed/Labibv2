/**
 * A tab the person shares from their own Chrome, through AppuBot's real core: a paired device (as Labib in Chrome pairs)
 * shares it with an agent, and the agent's web tools on it become requests to that device alone.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { GatewayClient, pairWithCode } from '@appubot/client';
import type { EventPayload } from '@appubot/protocol';
import { createCore, type Core } from '../../../../apps/desktop/src/main/core/app';
import { FakeRuntime } from '../../../../apps/desktop/src/main/core/testing/fakeRuntime';
import { silentLogger } from '../../../../apps/desktop/src/main/core/util';
import { createWebMcpHost } from '../src';
import { FakeBrowser } from './fakePage';

let core: Core;
let root: string;
const clients: GatewayClient[] = [];
type Request = EventPayload<'tabs.request'>;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'labib-shared-'));
  const dataDir = join(root, 'data');
  core = createCore({
    paths: { dataDir, botsRoot: join(root, 'bots'), filesDir: join(dataDir, 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks), openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-pc', log: silentLogger, validate: true, port: 0, quiet: true, undoDelayMs: 0,
    computerBackends: () => [], helperTransport: () => null, web: (ctx) => createWebMcpHost(ctx, new FakeBrowser({})),
  });
  await core.start();
});
afterAll(async () => { for (const c of clients) c.close(); await core.stop(); rmSync(root, { recursive: true, force: true }); });

async function connect(token: string, id: string, platform: 'web' | 'cli' | 'ios' = 'cli'): Promise<GatewayClient> {
  const c = new GatewayClient({ baseUrl: `http://127.0.0.1:${core.gateway.port}`, token, device: { id, name: id, platform }, WebSocketImpl: WebSocket as unknown as typeof globalThis.WebSocket, callTimeoutMs: 15_000 });
  clients.push(c);
  await new Promise<void>((resolve, reject) => { c.onState((s, err) => { if (s === 'connected') resolve(); if (s === 'unauthorized') reject(new Error(err)); }); c.connect(); });
  return c;
}
async function paired(id: string, platform: 'web' | 'ios' = 'web'): Promise<GatewayClient> {
  const { code } = await core.services.devices.startPairing();
  const p = await pairWithCode(`http://127.0.0.1:${core.gateway.port}`, { code, device: { id, name: id, platform } });
  return connect(p.token, p.deviceId, platform);
}
const chat = () => { const bot = core.services.bots.list()[0]!; return { botId: bot.id, threadId: core.services.threads.create({ botId: bot.id }).id }; };
const agentOf = (a: { botId: string; threadId: string }) => connect(core.ctx.auth.issueAgentToken(a), `agent-${a.threadId}`);
const next = (c: GatewayClient) => new Promise<Request>((resolve) => { const off = c.on('tabs.request', (r) => { off(); resolve(r); }); });

describe('a tab shared from the person’s own Chrome', () => {
  it('is listed for its agent, read, acted on and let go, each as a request to that browser alone', async () => {
    const chrome = await paired('chrome-1');
    const phone = await paired('phone-1', 'ios');
    const strays: string[] = [];
    phone.on('tabs.request', (r) => { strays.push(r.id); });
    const a = chat();
    const agent = await agentOf(a);
    const { tabs: [t] } = await chrome.call('tabs.sync', { tabs: [{ tabId: 41, ...a, url: 'https://mail.example/inbox?token=abc', title: 'Inbox', tools: [{ name: 'send_note', description: 'Sends' }] }] });
    const listed = await agent.call('agent.web', { tool: 'web_tools', args: {} });
    expect(listed.text).toContain('shares with you from their own Chrome');
    expect(listed.text).toContain(`Tab ${t!.ref}: “Inbox” https://mail.example/inbox?token=…`);

    const reading = next(chrome);
    const read = agent.call('agent.web', { tool: 'web_read', args: { tab_id: t!.ref } });
    const r = await reading;
    expect(r).toMatchObject({ tabId: 41, ...a, request: { op: 'read' } });
    await chrome.call('tabs.result', { id: r.id, ok: true, value: { token: 'tk', title: 'Inbox', items: [{ ref: 'e1', role: 'button', name: 'Archive' }, { ref: 'e2', role: 'password', name: 'Password', secret: 'password' }], more: 0, text: 'Hello from Sam', textChars: 14, scrollTop: 0, scrollHeight: 10, viewHeight: 10 }, tab: { url: 'https://mail.example/inbox', title: 'Inbox (1)' } });
    expect((await read).text).toContain('Hello from Sam');

    // the site and a secret field are asked about in the browser: no card here, and the request goes through
    let asked = false;
    const off = core.ctx.bus.on((e) => { if (e.event === 'question.asked') asked = true; });
    const acting = next(chrome);
    const typed = agent.call('agent.web', { tool: 'web_type', args: { tab_id: t!.ref, ref: 'e2', text: 'x' } });
    const q = await acting;
    expect(q.request).toMatchObject({ op: 'act', site: 'https://mail.example', action: { kind: 'type', ref: 'e2', token: 'tk' } });
    await chrome.call('tabs.result', { id: q.id, ok: false, error: 'The user did not allow typing a password.' });
    expect(await typed).toMatchObject({ isError: true, text: expect.stringContaining('did not allow typing a password') });
    off();
    expect(asked).toBe(false);

    const closing = next(chrome);
    const closed = agent.call('agent.web', { tool: 'web_close', args: { tab_id: t!.ref } });
    await chrome.call('tabs.result', { id: (await closing).id, ok: true });
    expect((await closed).text).toContain('stays open for the user');
    expect(strays).toEqual([]);
  });

  it('is no other chat’s and no other agent’s', async () => {
    const chrome = await paired('chrome-1');
    const a = chat();
    const other = await agentOf(chat());
    const { tabs: [t] } = await chrome.call('tabs.sync', { tabs: [{ tabId: 5, ...a, url: 'https://a.example/', title: 'A', tools: [] }] });
    expect((await other.call('agent.web', { tool: 'web_tools', args: {} })).text).toBe('You have no tabs open in this chat. Open one with web_open.');
    expect(await other.call('agent.web', { tool: 'web_read', args: { tab_id: t!.ref } })).toMatchObject({ isError: true, text: expect.stringContaining('not sharing a tab') });
  });

  it('Stop sharing fails what runs on it at once, and the browser hears it was called off', async () => {
    const chrome = await paired('chrome-1');
    const a = chat();
    const agent = await agentOf(a);
    const { tabs: [t] } = await chrome.call('tabs.sync', { tabs: [{ tabId: 6, ...a, url: 'https://a.example/', title: 'A', tools: [] }] });
    const cancelled = new Promise<string>((resolve) => { chrome.on('tabs.cancel', (c) => resolve(c.id)); });
    const reading = next(chrome);
    const read = agent.call('agent.web', { tool: 'web_read', args: { tab_id: t!.ref } });
    const r = await reading;
    await chrome.call('tabs.sync', { tabs: [] });
    expect(await read).toMatchObject({ isError: true, text: expect.stringContaining('stopped sharing') });
    expect(await cancelled).toBe(r.id);
    await expect(chrome.call('tabs.result', { id: r.id, ok: true })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('is shared by a paired browser only, and a sign-in is never answered by one', async () => {
    const owner = await connect(core.ownerToken, 'owner');
    const agent = await agentOf(chat());
    await expect(agent.call('tabs.sync', { tabs: [] })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(agent.call('signin.list', {})).rejects.toMatchObject({ code: 'forbidden' });
    expect(await owner.call('signin.list', {})).toEqual({ items: [] });
    const chrome = await paired('chrome-1');
    await expect(chrome.call('signin.answer', { id: 'x', approve: true })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(chrome.call('tabs.sync', { tabs: [{ tabId: 1, botId: 'nobody', url: 'https://a.example/', title: '', tools: [] }] })).rejects.toMatchObject({ code: 'not_found' });
  });
});

import { describe, expect, it } from 'vitest';
import {
  AppHostSession, AppRpcError, CALLS_MAX, OPEN_GAP_MS, RPC_DENIED, RPC_INVALID_PARAMS, RPC_INVALID_REQUEST, RPC_METHOD_NOT_FOUND,
  type HostSessionDeps, type JsonRpcMessage,
} from '../src/session';
import type { ToolResult } from '../src/spec';

const RESULT: ToolResult = { content: [{ type: 'text', text: 'Sunny' }], structuredContent: { temp: 31 } };

function setup(o: Partial<HostSessionDeps> = {}) {
  const posted: JsonRpcMessage[] = [];
  const links: string[] = [];
  const messages: unknown[][] = [];
  const sizes: { width?: number; height?: number }[] = [];
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  let now = 10_000;
  const session = new AppHostSession({
    post: (m) => posted.push(m),
    hostInfo: { name: 'Labib', version: '1.0.0' },
    hostCapabilities: { openLinks: {}, serverTools: {} },
    hostContext: () => ({ theme: 'dark', displayMode: 'inline', availableDisplayModes: ['inline'], locale: 'ar' }),
    toolInput: { city: 'Riyadh' },
    toolResult: RESULT,
    callTool: async (name, args) => { calls.push({ name, args }); return { content: [{ type: 'text', text: `ran ${name}` }] }; },
    openLink: async (url) => { links.push(url); },
    sendMessage: async (c) => { messages.push(c); },
    sizeChanged: (s) => sizes.push(s),
    now: () => now,
    ...o,
  });
  const ask = async (id: number | string, method: string, params?: unknown) => {
    await session.handle({ jsonrpc: '2.0', id, method, ...(params !== undefined ? { params } : {}) });
    return posted.filter((m) => m.id === id).at(-1);
  };
  const tell = (method: string, params?: unknown) => session.handle({ jsonrpc: '2.0', method, ...(params !== undefined ? { params } : {}) });
  const init = async () => {
    await ask(1, 'ui/initialize', { appInfo: { name: 'weather', version: '1' }, appCapabilities: { availableDisplayModes: ['inline', 'fullscreen'] }, protocolVersion: '2026-01-26' });
    await tell('ui/notifications/initialized');
  };
  return { session, posted, links, messages, sizes, calls, ask, tell, init, tick: (ms: number) => { now += ms; } };
}

describe('the view’s lifecycle', () => {
  it('answers ui/initialize with the host’s info, capabilities and context', async () => {
    const t = setup();
    const r = await t.ask(1, 'ui/initialize', { appInfo: { name: 'weather', version: '1' }, appCapabilities: {}, protocolVersion: '2026-01-26' });
    expect(r).toEqual({
      jsonrpc: '2.0', id: 1,
      result: { protocolVersion: '2026-01-26', hostInfo: { name: 'Labib', version: '1.0.0' }, hostCapabilities: { openLinks: {}, serverTools: {} }, hostContext: { theme: 'dark', displayMode: 'inline', availableDisplayModes: ['inline'], locale: 'ar' } },
    });
    expect(t.session.appInfo).toEqual({ name: 'weather', version: '1' });
  });

  it('sends nothing of its own before initialized, then the tool input once and the result', async () => {
    const t = setup();
    await t.ask(1, 'ui/initialize', {});
    t.session.contextChanged({ theme: 'light' });
    expect(t.posted.filter((m) => m.method)).toEqual([]);
    await t.tell('ui/notifications/initialized');
    await t.tell('ui/notifications/initialized');
    expect(t.posted.filter((m) => m.method)).toEqual([
      { jsonrpc: '2.0', method: 'ui/notifications/tool-input', params: { arguments: { city: 'Riyadh' } } },
      { jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: RESULT },
      { jsonrpc: '2.0', method: 'ui/notifications/host-context-changed', params: { theme: 'light' } },
    ]);
    expect(t.session.ready).toBe(true);
  });

  it('sends a result that comes later once, and context changes as they happen', async () => {
    const t = setup({ toolResult: undefined });
    await t.init();
    expect(t.posted.filter((m) => m.method).map((m) => m.method)).toEqual(['ui/notifications/tool-input']);
    t.session.toolResult(RESULT);
    t.session.toolResult(RESULT);
    t.session.contextChanged({ containerDimensions: { width: 500, maxHeight: 1600 } });
    expect(t.posted.filter((m) => m.method).map((m) => m.method)).toEqual(['ui/notifications/tool-input', 'ui/notifications/tool-result', 'ui/notifications/host-context-changed']);
  });

  it('asks the view to wrap up before the frame goes, and says nothing after', async () => {
    const t = setup();
    await t.init();
    const done = t.session.teardown();
    const req = t.posted.at(-1)!;
    expect(req).toMatchObject({ jsonrpc: '2.0', method: 'ui/resource-teardown', params: {} });
    await t.session.handle({ jsonrpc: '2.0', id: req.id, result: {} });
    await done;
    t.session.contextChanged({ theme: 'light' });
    expect(await t.ask(9, 'ping')).toBeUndefined();
  });

  it('answers ping, and records the view’s size and logs', async () => {
    const logs: unknown[] = [];
    const t = setup({ log: (level, data) => logs.push([level, data]) });
    expect(await t.ask(1, 'ping')).toEqual({ jsonrpc: '2.0', id: 1, result: {} });
    await t.tell('ui/notifications/size-changed', { width: 480, height: 312.5 });
    await t.tell('ui/notifications/size-changed', { height: -1 });
    await t.tell('ui/notifications/size-changed', { height: 'tall' });
    await t.tell('notifications/message', { level: 'warning', data: 'slow' });
    expect(t.sizes).toEqual([{ width: 480, height: 312.5 }]);
    expect(logs).toEqual([['warning', 'slow']]);
  });
});

describe('what the view asks', () => {
  it('calls a tool through the host, with its arguments', async () => {
    const t = setup();
    await t.init();
    expect(await t.ask(2, 'tools/call', { name: 'refresh', arguments: { city: 'Jeddah' } })).toEqual({ jsonrpc: '2.0', id: 2, result: { content: [{ type: 'text', text: 'ran refresh' }] } });
    expect(await t.ask(3, 'tools/call', { name: 'refresh' })).toMatchObject({ result: { content: [{ text: 'ran refresh' }] } });
    expect(t.calls).toEqual([{ name: 'refresh', args: { city: 'Jeddah' } }, { name: 'refresh', args: {} }]);
  });

  it('passes on a refusal as a JSON-RPC error', async () => {
    const t = setup({ callTool: async () => { throw new AppRpcError(RPC_DENIED, 'The person didn’t allow this'); } });
    await t.init();
    expect(await t.ask(2, 'tools/call', { name: 'refresh' })).toEqual({ jsonrpc: '2.0', id: 2, error: { code: RPC_DENIED, message: 'The person didn’t allow this' } });
    const u = setup({ callTool: async () => { throw new Error('the server is down'); } });
    await u.init();
    expect(await u.ask(2, 'tools/call', { name: 'refresh' })).toEqual({ jsonrpc: '2.0', id: 2, error: { code: RPC_DENIED, message: 'the server is down' } });
  });

  it('takes no more than a few tool calls at once', async () => {
    const waits: (() => void)[] = [];
    const t = setup({ callTool: () => new Promise((r) => { waits.push(() => r({ content: [] })); }) });
    await t.init();
    const running = Array.from({ length: CALLS_MAX }, (_, i) => t.ask(100 + i, 'tools/call', { name: 'slow' }));
    expect(await t.ask(200, 'tools/call', { name: 'slow' })).toMatchObject({ error: { code: RPC_DENIED } });
    waits.forEach((w) => w());
    await Promise.all(running);
  });

  it('opens web and mail links, at most one a second', async () => {
    const t = setup();
    await t.init();
    expect(await t.ask(2, 'ui/open-link', { url: 'https://weather.com/riyadh' })).toEqual({ jsonrpc: '2.0', id: 2, result: {} });
    expect(await t.ask(3, 'ui/open-link', { url: 'https://weather.com/jeddah' })).toMatchObject({ error: { code: RPC_DENIED } });
    t.tick(OPEN_GAP_MS);
    expect(await t.ask(4, 'ui/open-link', { url: 'mailto:hi@example.com' })).toMatchObject({ result: {} });
    for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'labib://apps', '', 42]) {
      t.tick(OPEN_GAP_MS);
      expect(await t.ask(5, 'ui/open-link', { url })).toMatchObject({ error: { code: RPC_INVALID_PARAMS } });
    }
    expect(t.links).toEqual(['https://weather.com/riyadh', 'mailto:hi@example.com']);
  });

  it('writes a message into the chat as the person (a block or a list of them)', async () => {
    const t = setup();
    await t.init();
    expect(await t.ask(2, 'ui/message', { role: 'user', content: [{ type: 'text', text: 'Show Jeddah' }] })).toMatchObject({ result: {} });
    expect(await t.ask(3, 'ui/message', { role: 'user', content: { type: 'text', text: 'And Dammam' } })).toMatchObject({ result: {} });
    expect(await t.ask(4, 'ui/message', { role: 'assistant', content: [{ type: 'text', text: 'x' }] })).toMatchObject({ error: { code: RPC_INVALID_PARAMS } });
    expect(await t.ask(5, 'ui/message', { role: 'user', content: [] })).toMatchObject({ error: { code: RPC_INVALID_PARAMS } });
    expect(t.messages).toEqual([[{ type: 'text', text: 'Show Jeddah' }], [{ type: 'text', text: 'And Dammam' }]]);
  });

  it('keeps the view inline whatever display mode it asks for', async () => {
    const t = setup();
    await t.init();
    expect(await t.ask(2, 'ui/request-display-mode', { mode: 'fullscreen' })).toEqual({ jsonrpc: '2.0', id: 2, result: { mode: 'inline' } });
  });

  it('wants ui/initialize before anything else is asked', async () => {
    const t = setup();
    expect(await t.ask(2, 'tools/call', { name: 'refresh' })).toMatchObject({ error: { code: RPC_INVALID_REQUEST } });
    expect(t.calls).toEqual([]);
  });
});

describe('what the host doesn’t understand', () => {
  it('answers unknown and unoffered methods with Method not found', async () => {
    const t = setup();
    await t.init();
    for (const [id, method] of [[10, 'ui/update-model-context'], [11, 'resources/read'], [12, 'sampling/createMessage'], [13, 'ui/download-file'], [14, 'made/up']] as const) {
      expect(await t.ask(id, method, {})).toMatchObject({ jsonrpc: '2.0', id, error: { code: RPC_METHOD_NOT_FOUND, message: expect.stringContaining(method) } });
    }
  });

  it('answers malformed requests with Invalid Request or Invalid params, and leaves other noise alone', async () => {
    const t = setup();
    await t.init();
    const before = t.posted.length;
    await t.session.handle({ id: 7, method: 'ping' });
    expect(t.posted.at(-1)).toEqual({ jsonrpc: '2.0', id: 7, error: { code: RPC_INVALID_REQUEST, message: expect.any(String) } });
    await t.session.handle({ jsonrpc: '2.0', id: 8, method: 42 });
    expect(t.posted.at(-1)).toMatchObject({ id: 8, error: { code: RPC_INVALID_REQUEST } });
    expect(await t.ask(9, 'tools/call', 'refresh')).toMatchObject({ error: { code: RPC_INVALID_PARAMS } });
    expect(await t.ask(10, 'tools/call', { name: '' })).toMatchObject({ error: { code: RPC_INVALID_PARAMS } });
    expect(await t.ask(11, 'tools/call', { name: 'x', arguments: [1] })).toMatchObject({ error: { code: RPC_INVALID_PARAMS } });
    const n = t.posted.length;
    await t.session.handle('not json-rpc');
    await t.session.handle(null);
    await t.session.handle({ appubotPage: 'x', height: 10 });
    await t.tell('ui/notifications/request-teardown');
    await t.tell('made/up/notification', {});
    await t.session.handle({ jsonrpc: '2.0', id: 'never-asked', result: {} });
    expect(t.posted.length).toBe(n);
    expect(n - before).toBe(5);
  });
});

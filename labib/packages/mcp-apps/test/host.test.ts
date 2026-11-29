import { mkdtempSync, rmSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Part } from '@appubot/protocol';
import { createMcpAppsHost, messageFrom, type McpAppsCore, type McpAppsHostApi, type ToolCallInfo } from '../src/host';

const HTML = '<!doctype html><html><body><script>/* app */</script></body></html>';

interface Fake {
  core: McpAppsCore;
  parts: { threadId: string; part: Part }[];
  sent: { threadId: string; text: string; images?: unknown[] }[];
  said: { messageId: string; text: string }[];
  reads: string[];
  calls: { id: string; botId: string; tool: string; args: Record<string, unknown> }[];
}

function fakeCore(dataDir: string, o: { meta?: unknown; failRead?: boolean } = {}): Fake {
  const f: Fake = { parts: [], sent: [], said: [], reads: [], calls: [], core: undefined as unknown as McpAppsCore };
  f.core = {
    paths: { dataDir },
    log: { info: () => undefined, warn: () => undefined },
    s: {
      chat: {
        appendPart: (threadId, part) => { f.parts.push({ threadId, part }); return { messageId: `msg_${f.parts.length}`, partIndex: 0 }; },
        send: (p) => { f.sent.push(p); return {}; },
      },
      connectors: {
        readResource: async (id, uri) => {
          f.reads.push(`${id} ${uri}`);
          if (o.failRead) throw new Error('no such resource');
          return { contents: [{ uri, mimeType: 'text/html;profile=mcp-app', text: HTML, _meta: o.meta ?? { ui: { csp: { connectDomains: ['https://api.weather.com'] }, permissions: { camera: {}, clipboardWrite: {} }, prefersBorder: true } } }] };
        },
        appCall: async (id, botId, tool, args) => { f.calls.push({ id, botId, tool, args }); return { content: [{ type: 'text', text: `ran ${tool}` }], structuredContent: { ok: true }, extra: 'dropped' }; },
      },
      channels: { said: (messageId, text) => { f.said.push({ messageId, text }); } },
    },
  };
  return f;
}

const call = (o: Partial<ToolCallInfo> = {}): ToolCallInfo => ({
  threadId: 'th_1', botId: 'bot_1', connectorId: 'con_1', connector: 'Weather',
  tool: { name: 'get_weather', title: 'Get weather', description: 'Weather for a city', inputSchema: { type: 'object', properties: { city: { type: 'string' } } }, ui: { resourceUri: 'ui://weather/view' } },
  args: { city: 'Riyadh' },
  ...o,
});

/** a request to the gateway's edge, answered into a plain object */
function request(host: McpAppsHostApi, url: string, method = 'GET') {
  const out: { handled: boolean; status?: number; headers?: Record<string, string>; body?: string } = { handled: false };
  const res = {
    writeHead(status: number, headers: Record<string, string>) { out.status = status; out.headers = headers; return this; },
    end(body?: string) { out.body = body; },
  } as unknown as ServerResponse;
  out.handled = host.serve({ url, method } as IncomingMessage, res);
  return out;
}

const appPart = (f: Fake) => f.parts[0]!.part as Extract<Part, { type: 'app' }>;

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'mcp-apps-host-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('a connector tool with an interface', () => {
  it('has nothing to show when the tool names no resource', () => {
    const f = fakeCore(dir);
    const host = createMcpAppsHost(f.core);
    expect(host.toolCall(call({ tool: { name: 'plain', inputSchema: { type: 'object' } } }))).toBeUndefined();
    expect(f.reads).toEqual([]);
  });

  it('reads the resource beside the call, then adds an app part with the input and result to the running message', async () => {
    const f = fakeCore(dir);
    const host = createMcpAppsHost(f.core);
    const shown = host.toolCall(call())!;
    expect(f.reads).toEqual(['con_1 ui://weather/view']);
    await shown({ content: [{ type: 'text', text: 'Sunny, 31°C' }], structuredContent: { temp: 31 } });
    expect(f.parts).toHaveLength(1);
    const p = appPart(f);
    expect(f.parts[0]!.threadId).toBe('th_1');
    expect(p).toMatchObject({
      type: 'app', connector: 'Weather', tool: 'get_weather', title: 'Get weather', uri: 'ui://weather/view',
      input: { city: 'Riyadh' }, result: { content: [{ type: 'text', text: 'Sunny, 31°C' }], structuredContent: { temp: 31 } }, text: 'Sunny, 31°C', prefersBorder: true,
    });
    expect(p.appId).toMatch(/^app_[0-9a-f]{24}$/);
    // a turn Telegram started gets the plain line at once
    expect(f.said).toEqual([{ messageId: 'msg_1', text: '[Weather app (Get weather)] Sunny, 31°C' }]);
    // the record and the HTML are this user's files only
    expect(statSync(join(dir, 'mcp-apps', 'apps.json')).mode & 0o077).toBe(0);
  });

  it('reads a resource once for two calls (cached per server and address)', async () => {
    const f = fakeCore(dir);
    const host = createMcpAppsHost(f.core);
    await host.toolCall(call())!({ content: [] });
    await host.toolCall(call({ args: { city: 'Jeddah' } }))!({ content: [] });
    expect(f.reads).toHaveLength(1);
    expect(f.parts).toHaveLength(2);
    host.forget('con_1');
    await host.toolCall(call())!({ content: [] });
    expect(f.reads).toHaveLength(2);
  });

  it('leaves the chat alone when the resource can’t be read (the bot still gets its answer)', async () => {
    const f = fakeCore(dir, { failRead: true });
    const host = createMcpAppsHost(f.core);
    await host.toolCall(call())!({ content: [{ type: 'text', text: 'x' }] });
    expect(f.parts).toEqual([]);
  });
});

describe('the app’s frame', () => {
  it('is served with this run’s key only, with the policy its resource declared', async () => {
    const f = fakeCore(dir);
    const host = createMcpAppsHost(f.core);
    await host.toolCall(call())!({ content: [] });
    const { appId } = appPart(f);
    const view = host.view(appId);
    expect(view).toMatchObject({ tool: { name: 'get_weather', inputSchema: { type: 'object' } }, csp: { connectDomains: ['https://api.weather.com'] }, permissions: { clipboardWrite: {} }, allow: 'clipboard-write', prefersBorder: true });
    const ok = request(host, view.path);
    expect(ok).toMatchObject({ handled: true, status: 200, body: HTML });
    expect(ok.headers!['content-security-policy']).toContain('connect-src https://api.weather.com');
    expect(ok.headers!['content-security-policy']).toContain('sandbox allow-scripts allow-forms');
    expect(ok.headers!['cache-control']).toBe('no-store');
    expect(request(host, `/mcp-apps/${appId}?v=nope`)).toMatchObject({ handled: true, status: 404 });
    expect(request(host, `/mcp-apps/${appId}`)).toMatchObject({ handled: true, status: 404 });
    expect(request(host, view.path, 'POST')).toMatchObject({ handled: true, status: 404 });
    expect(request(host, '/mcp-apps/%E0%A4%A?v=x')).toMatchObject({ handled: true, status: 404 });
    expect(request(host, '/api/files').handled).toBe(false);
    // another run's key opens nothing
    expect(request(createMcpAppsHost(f.core), view.path)).toMatchObject({ status: 404 });
  });

  it('says plainly when the app is gone', () => {
    const host = createMcpAppsHost(fakeCore(dir).core);
    expect(() => host.view('app_nope')).toThrow(expect.objectContaining({ code: 'not_found' }));
  });
});

describe('the permission gate', () => {
  it('refuses the app’s tool calls and messages until the person allows it in that chat', async () => {
    const f = fakeCore(dir);
    const host = createMcpAppsHost(f.core);
    await host.toolCall(call())!({ content: [] });
    const { appId } = appPart(f);
    expect(host.permission(appId)).toEqual({ allowed: false });
    await expect(host.call(appId, 'refresh', {})).rejects.toMatchObject({ code: 'forbidden' });
    await expect(host.message(appId, [{ type: 'text', text: 'hi' }])).rejects.toMatchObject({ code: 'forbidden' });
    expect(f.calls).toEqual([]);
    expect(f.sent).toEqual([]);
    expect(host.permission(appId, true)).toEqual({ allowed: true });
    // the tool call goes to the app's own connector, for the app's own bot; the result keeps the spec's fields
    await expect(host.call(appId, 'refresh', { city: 'Riyadh' })).resolves.toEqual({ content: [{ type: 'text', text: 'ran refresh' }], structuredContent: { ok: true } });
    expect(f.calls).toEqual([{ id: 'con_1', botId: 'bot_1', tool: 'refresh', args: { city: 'Riyadh' } }]);
    await host.message(appId, [{ type: 'text', text: 'Show me Jeddah too' }]);
    expect(f.sent).toEqual([{ threadId: 'th_1', text: 'Show me Jeddah too', attachments: [], images: [] }]);
  });

  it('is asked once per app per chat, and remembered after a restart', async () => {
    const f = fakeCore(dir);
    const host = createMcpAppsHost(f.core);
    await host.toolCall(call())!({ content: [] });
    await host.toolCall(call())!({ content: [] });
    await host.toolCall(call({ threadId: 'th_2' }))!({ content: [] });
    await host.toolCall(call({ tool: { name: 'map', inputSchema: {}, ui: { resourceUri: 'ui://weather/map' } } }))!({ content: [] });
    const [a, again, otherChat, otherApp] = f.parts.map((p) => (p.part as Extract<Part, { type: 'app' }>).appId);
    host.permission(a!, true);
    expect(host.permission(again!)).toEqual({ allowed: true });
    expect(host.permission(otherChat!)).toEqual({ allowed: false });
    expect(host.permission(otherApp!)).toEqual({ allowed: false });
    const after = createMcpAppsHost(f.core);
    expect(after.permission(again!)).toEqual({ allowed: true });
    expect(after.view(a!).tool.name).toBe('get_weather');
  });
});

describe('an app’s message', () => {
  it('is its text and pictures, and never empty', () => {
    expect(messageFrom([{ type: 'text', text: 'a' }, { type: 'image', mimeType: 'image/png', data: 'AA==' }, { type: 'image', mimeType: 'image/svg+xml', data: 'x' }, { type: 'text', text: 'b' }]))
      .toEqual({ text: 'a\n\nb', images: [{ mimeType: 'image/png', data: 'AA==' }] });
    expect(() => messageFrom([{ type: 'text', text: '  ' }])).toThrow(/empty/);
    expect(() => messageFrom([{ type: 'text', text: 'x'.repeat(20_001) }])).toThrow(/longer/);
  });
});

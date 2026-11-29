/**
 * LABIB: MCP Apps through a custom connector, end to end (labib/packages/mcp-apps, wired by `@labib/wiring/main`):
 * Labib advertises the UI extension, hides app-only tools from the agent, shows a tool's interface in the chat as an
 * `app` part, serves its frame with the policy its resource declared, and runs the app's own calls only once the
 * person has allowed the app in that chat, and only for tools of that server that apps may call.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { GatewayClient } from '@appubot/client';
import type { Connector, Part } from '@appubot/protocol';
import { labibMainOverrides } from '@labib/wiring/main';
import { createCore, type Core } from '../app';
import { checkRole } from '../handlers';
import { FakeRuntime } from '../testing/fakeRuntime';
import { silentLogger } from '../util';

const WS = WebSocket as unknown as typeof globalThis.WebSocket;
const VIEW = '<!doctype html><html><body><div id="app">Weather</div><script>/* view */</script></body></html>';

/** A server with an interface: one tool that shows it, one only the app may call, one only the model may. */
class WeatherServer {
  server!: Server;
  base = '';
  /** what Labib said of itself, each time it connected */
  capabilities: unknown[] = [];
  calls: string[] = [];

  private mcp(): McpServer {
    const s = new McpServer({ name: 'weather', version: '1' });
    s.registerTool('show_weather', { description: 'Weather for a city, as a dashboard', inputSchema: { city: z.string() }, _meta: { ui: { resourceUri: 'ui://weather/view' } } }, async ({ city }) => {
      this.calls.push(`show_weather ${city}`);
      return { content: [{ type: 'text', text: `Sunny in ${city}, 31°C` }], structuredContent: { city, temp: 31 } };
    });
    s.registerTool('refresh', { description: 'Refreshes the dashboard', inputSchema: { city: z.string() }, _meta: { ui: { resourceUri: 'ui://weather/view', visibility: ['app'] } } }, async ({ city }) => {
      this.calls.push(`refresh ${city}`);
      return { content: [{ type: 'text', text: `Refreshed ${city}` }], structuredContent: { city, temp: 30 } };
    });
    s.registerTool('forecast', { description: 'The week ahead', inputSchema: {}, _meta: { ui: { visibility: ['model'] } } }, async () => ({ content: [{ type: 'text', text: 'Sunny all week' }] }));
    s.registerResource('weather view', 'ui://weather/view', { mimeType: 'text/html;profile=mcp-app' }, async (uri) => ({
      contents: [{ uri: uri.href, mimeType: 'text/html;profile=mcp-app', text: VIEW, _meta: { ui: { csp: { connectDomains: ['https://api.weather.example'], resourceDomains: ['https://cdn.example', "'unsafe-eval'"] }, prefersBorder: false } } }],
    }));
    return s;
  }

  async start(): Promise<void> {
    this.server = createServer((req, res) => { void this.handle(req, res).catch(() => { if (!res.headersSent) res.statusCode = 500; res.end(); }); });
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r));
    this.base = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  stop(): Promise<void> { this.server.closeAllConnections(); return new Promise((r) => this.server.close(() => r())); }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null') as { method?: string; params?: { capabilities?: unknown } } | null;
    if (body?.method === 'initialize') this.capabilities.push(body.params?.capabilities);
    const t = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    await this.mcp().connect(t);
    await t.handleRequest(req, res, body);
  }
}

let core: Core;
let root: string;
let owner: GatewayClient;
let weather: Connector;
const remote = new WeatherServer();

async function connectAs(token: string): Promise<GatewayClient> {
  const c = new GatewayClient({ baseUrl: `http://127.0.0.1:${core.gateway.port}`, token, device: { id: `apps-${token.slice(0, 6)}`, name: 'mcp-apps-test', platform: 'cli' }, WebSocketImpl: WS, callTimeoutMs: 60_000 });
  await new Promise<void>((resolve, reject) => {
    const off = c.onState((s, err) => { if (s === 'connected') { off(); resolve(); } if (s === 'unauthorized') { off(); reject(new Error(err)); } });
    c.connect();
  });
  return c;
}

const botId = () => core.services.bots.list()[0]!.id;
const apps = (threadId: string) => core.services.threads.messages(threadId).flatMap((m) => m.parts.filter((p): p is Extract<Part, { type: 'app' }> => p.type === 'app'));

beforeAll(async () => {
  await remote.start();
  root = mkdtempSync(join(tmpdir(), 'labib-mcp-apps-'));
  core = createCore({
    ...labibMainOverrides(),
    paths: { dataDir: join(root, 'data'), botsRoot: join(root, 'bots'), filesDir: join(root, 'data', 'files'), logsDir: join(root, 'logs'), bridgePath: '/nonexistent/bridge.mjs' },
    runtime: (hooks) => new FakeRuntime(hooks),
    openExternal: () => undefined, openTerminal: () => undefined, nativeNotify: () => undefined,
    version: '0.0.0-test', hostName: 'test-mac', log: silentLogger, validate: true, port: 0, host: '127.0.0.1', quiet: true,
    computerBackends: () => [], helperTransport: () => null,
  });
  await core.start();
  await core.services.providers.refresh();
  owner = await connectAs(core.ownerToken);
  weather = await owner.call('connectors.save', { name: 'Weather', transport: 'http', url: `${remote.base}/mcp` });
}, 30_000);

afterAll(async () => {
  owner?.close();
  await core?.stop();
  await remote.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('MCP Apps from a custom connector', () => {
  it('tells the server Labib draws MCP Apps', () => {
    expect(weather.status).toBe('connected');
    expect(remote.capabilities.at(-1)).toMatchObject({ extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } });
  });

  it('never offers the agent a tool only its app may call', async () => {
    const thread = core.services.threads.chatFor(botId());
    const agent = await connectAs(core.ctx.auth.issueAgentToken({ threadId: thread.id, botId: botId() }));
    try {
      expect((await agent.call('agent.connectors.tools')).tools.map((t) => t.name)).toEqual(['weather__show_weather', 'weather__forecast']);
      expect(await agent.call('agent.connectors.call', { name: 'weather__refresh', arguments: { city: 'Riyadh' } })).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('no connector tool') }] });
      expect(remote.calls).toEqual([]);
    } finally { agent.close(); }
  });

  it('shows the tool’s interface in the chat, with its input and result, and frames it under its declared policy', async () => {
    const thread = core.services.threads.chatFor(botId());
    const agent = await connectAs(core.ctx.auth.issueAgentToken({ threadId: thread.id, botId: botId() }));
    try {
      // the bot gets the tool's words as ever
      expect(await agent.call('agent.connectors.call', { name: 'weather__show_weather', arguments: { city: 'Riyadh' } })).toEqual({ content: [{ type: 'text', text: 'Sunny in Riyadh, 31°C' }], isError: false });
      // a tool without an interface adds nothing
      await agent.call('agent.connectors.call', { name: 'weather__forecast', arguments: {} });
    } finally { agent.close(); }
    const [app, ...more] = apps(thread.id);
    expect(more).toEqual([]);
    expect(app).toMatchObject({
      type: 'app', connector: 'Weather', tool: 'show_weather', uri: 'ui://weather/view', input: { city: 'Riyadh' },
      result: { content: [{ type: 'text', text: 'Sunny in Riyadh, 31°C' }], structuredContent: { city: 'Riyadh', temp: 31 } }, text: 'Sunny in Riyadh, 31°C', prefersBorder: false,
    });

    const view = await owner.call('mcpApps.view', { appId: app!.appId });
    expect(view).toMatchObject({ tool: { name: 'show_weather', description: 'Weather for a city, as a dashboard' }, csp: { connectDomains: ['https://api.weather.example'], resourceDomains: ['https://cdn.example'] }, permissions: {}, allow: '' });
    const r = await fetch(`http://127.0.0.1:${core.gateway.port}${view.path}`);
    expect(r.status).toBe(200);
    expect(await r.text()).toBe(VIEW);
    const csp = r.headers.get('content-security-policy')!;
    expect(csp).toContain('connect-src https://api.weather.example');
    expect(csp).toContain("script-src 'unsafe-inline' https://cdn.example");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).toContain('sandbox allow-scripts allow-forms');
    // without this run's key for that app, nothing
    expect((await fetch(`http://127.0.0.1:${core.gateway.port}/mcp-apps/${app!.appId}?v=guess`)).status).toBe(404);
  });

  it('runs the app’s calls and messages only once the person allows it in that chat, and only tools apps may call', async () => {
    const thread = core.services.threads.chatFor(botId());
    const [app] = apps(thread.id);
    const appId = app!.appId;
    await expect(owner.call('mcpApps.call', { appId, name: 'refresh', arguments: { city: 'Jeddah' } })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(owner.call('mcpApps.message', { appId, content: [{ type: 'text', text: 'And Jeddah?' }] })).rejects.toMatchObject({ code: 'forbidden' });
    expect(remote.calls).toEqual(['show_weather Riyadh']);

    expect(await owner.call('mcpApps.permission', { appId })).toEqual({ allowed: false });
    expect(await owner.call('mcpApps.permission', { appId, grant: true })).toEqual({ allowed: true });
    expect(await owner.call('mcpApps.call', { appId, name: 'refresh', arguments: { city: 'Jeddah' } })).toEqual({ content: [{ type: 'text', text: 'Refreshed Jeddah' }], structuredContent: { city: 'Jeddah', temp: 30 } });
    // a tool apps may not call, or one the server doesn't have
    await expect(owner.call('mcpApps.call', { appId, name: 'forecast', arguments: {} })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(owner.call('mcpApps.call', { appId, name: 'nope', arguments: {} })).rejects.toMatchObject({ code: 'not_found' });
    // a switched-off tool is off for its app too
    await owner.call('connectors.setTool', { id: weather.id, tool: 'refresh', on: false });
    await expect(owner.call('mcpApps.call', { appId, name: 'refresh', arguments: { city: 'x' } })).rejects.toMatchObject({ code: 'forbidden' });
    await owner.call('connectors.setTool', { id: weather.id, tool: 'refresh', on: true });
    expect(remote.calls).toEqual(['show_weather Riyadh', 'refresh Jeddah']);

    // the app writes into the chat as the person
    await owner.call('mcpApps.message', { appId, content: [{ type: 'text', text: 'And Jeddah?' }] });
    const user = core.services.threads.messages(thread.id).filter((m) => m.role === 'user').at(-1)!;
    expect(user.parts).toEqual([{ type: 'text', text: 'And Jeddah?' }]);
  });

  it('is the computer’s own window’s only', () => {
    for (const role of ['full', 'limited', 'agent'] as const) {
      expect(() => checkRole('mcpApps.view', { appId: 'app_x' }, { role, deviceId: 'd' })).toThrow();
      expect(() => checkRole('mcpApps.call', { appId: 'app_x', name: 'x' }, { role, deviceId: 'd' })).toThrow();
    }
    expect(() => checkRole('mcpApps.call', { appId: 'app_x', name: 'x' }, { role: 'owner', deviceId: 'mac' })).not.toThrow();
  });
});

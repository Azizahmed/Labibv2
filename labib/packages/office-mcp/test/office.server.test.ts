/**
 * The MCP server the agent sees: every tool of the table and nothing else, each call going to the core's `agent.office`
 * with the session's own token. Another bot's server (same code, its own token) is refused by the core, not by the server.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { GatewayClient } from '@appubot/client';
import { OFFICE_SERVER_NAME, OFFICE_TOOL_NAMES, createOfficeHost, defaultServerPath } from '../src';
import { createOfficeServer } from '../src/server';
import { startOffice, type Office } from './harness';

let o: Office;
beforeAll(async () => { o = await startOffice({}, { olderInstall: true }); });
afterAll(async () => { await o.stop(); });

async function mcpFor(gw: GatewayClient): Promise<Client> {
  const server = createOfficeServer((tool, args) => gw.call('agent.office', { tool, args }));
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: 'agent', version: '0' });
  await client.connect(b);
  return client;
}

describe('the server', () => {
  it('offers exactly the tools of the table, each with its arguments', async () => {
    const c = await mcpFor(await o.asAgent(o.manager));
    const { tools } = await c.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...OFFICE_TOOL_NAMES].sort());
    expect(tools.find((t) => t.name === 'office_read')?.inputSchema.properties).toHaveProperty('conversation');
    expect(tools.find((t) => t.name === 'safety_mode')?.inputSchema.required).toEqual(['bot', 'mode']);
    expect(OFFICE_SERVER_NAME).toBe('labib-office');
  });

  it('answers the Office manager’s call through the gateway', async () => {
    const c = await mcpFor(await o.asAgent(o.manager));
    const r = await c.callTool({ name: 'office_overview', arguments: {} });
    expect(r.isError).toBeFalsy();
    expect((r.content as { text: string }[])[0]!.text).toContain('<labib-data kind="overview">');
  });

  it('is refused for any other bot, who sees the core’s refusal', async () => {
    const other = o.core.services.bots.list().find((b) => b.id !== o.managerId)!;
    const c = await mcpFor(await o.asAgent(o.ctxOf(other)));
    const r = await c.callTool({ name: 'office_overview', arguments: {} });
    expect(r.isError).toBe(true);
    expect((r.content as { text: string }[])[0]!.text).toContain('Only the Office manager');
  });

  it('refuses arguments that do not fit before the core hears of them', async () => {
    const c = await mcpFor(await o.asAgent(o.manager));
    const r = await c.callTool({ name: 'safety_open', arguments: { area: 'keys' } });
    expect(r.isError).toBe(true);
  });
});

describe('who gets the server', () => {
  const launcher = { command: '/usr/bin/node', env: {} };
  it('only the Office manager’s sessions: the host adds it for its bot and for no other', () => {
    const dir = mkdtempSync(join(tmpdir(), 'labib-office-srv-'));
    try {
      const file = join(dir, 'office-mcp.mjs');
      const host = createOfficeHost(o.core.ctx, { serverPath: () => file });
      const args = { threadId: 't', token: 'tok', port: 1234, bridgePath: join(dir, 'bridge.mjs'), launcher };
      // not built yet: no server rather than one that cannot start
      expect(host.mcpServers({ ...args, botId: o.managerId })).toEqual([]);
      writeFileSync(file, '');
      const [spec] = host.mcpServers({ ...args, botId: o.managerId });
      expect(spec).toMatchObject({ name: 'labib-office', command: '/usr/bin/node', args: [file] });
      expect(spec!.env).toMatchObject({ APPUBOT_GATEWAY_URL: 'http://127.0.0.1:1234', APPUBOT_TOKEN: 'tok', APPUBOT_THREAD_ID: 't', APPUBOT_BOT_ID: o.managerId });
      const other = o.core.services.bots.list().find((b) => b.id !== o.managerId)!;
      expect(host.mcpServers({ ...args, botId: other.id })).toEqual([]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('finds the built file beside the bridge when packaged, and in the repo in development', () => {
    expect(defaultServerPath('/repo/packages/mcp-bridge/dist/bridge.mjs')).toBe('/repo/labib/packages/office-mcp/dist/office-mcp.mjs');
  });
});

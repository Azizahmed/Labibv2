#!/usr/bin/env node
/**
 * The Office manager's MCP server as a process: the app launches it beside AppuBot's own bridge, for the Office
 * manager's sessions only (`host.mcpServers`). It reads the same environment the bridge does:
 *   APPUBOT_GATEWAY_URL  http://127.0.0.1:7890
 *   APPUBOT_TOKEN        the session's agent token (role 'agent'): the core reads from it which bot is calling
 *   APPUBOT_THREAD_ID, APPUBOT_BOT_ID
 * Nothing here decides anything: the core refuses every call unless the token's bot is the Office manager.
 */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import WebSocket from 'ws';
import { GatewayClient } from '@appubot/client';
import { createOfficeServer } from './server';

const url = process.env.APPUBOT_GATEWAY_URL ?? 'http://127.0.0.1:7890';
const token = process.env.APPUBOT_TOKEN ?? '';
const threadId = process.env.APPUBOT_THREAD_ID ?? '';
const log = (...a: unknown[]) => process.stderr.write(`[labib-office-mcp] ${a.map(String).join(' ')}\n`);

const client = new GatewayClient({
  baseUrl: url, token,
  device: { id: `office-${threadId || process.pid}`, name: 'Labib office manager', platform: 'cli' },
  WebSocketImpl: WebSocket as unknown as typeof globalThis.WebSocket,
  // a message that waits for a bot's reply holds the call for up to five minutes
  callTimeoutMs: 7 * 60 * 1000,
  log,
});

function waitConnected(timeoutMs = 10_000): Promise<void> {
  if (client.state === 'connected') return Promise.resolve();
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { off(); reject(new Error(`Could not reach the Labib gateway at ${url}`)); }, timeoutMs);
    const off = client.onState((s, err) => {
      if (s === 'connected') { clearTimeout(t); off(); resolve(); }
      if (s === 'unauthorized') { clearTimeout(t); off(); reject(new Error(`Gateway rejected the agent token: ${err}`)); }
    });
  });
}

const server = createOfficeServer(async (tool, args) => {
  await waitConnected();
  return client.call('agent.office', { tool, args });
});

client.connect();
await server.connect(new StdioServerTransport());
log('ready');

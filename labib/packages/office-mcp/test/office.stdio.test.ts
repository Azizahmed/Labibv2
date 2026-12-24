/**
 * The real thing end to end: the server bundled as the app ships it (build.mjs), launched as a process with the environment
 * the host gives it, speaking MCP on stdio, calling a real core's gateway with a session token.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createOfficeHost, OFFICE_TOOL_NAMES } from '../src';
import { startOffice, type Office } from './harness';

let o: Office;
let dir: string;
let bundle: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'labib-office-bundle-'));
  bundle = join(dir, 'office-mcp.mjs');
  await build({
    entryPoints: [join(__dirname, '..', 'src', 'main.ts')], bundle: true, platform: 'node', format: 'esm', target: 'node22', outfile: bundle, logLevel: 'silent',
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  });
  o = await startOffice({}, { olderInstall: true });
}, 60_000);
afterAll(async () => { await o.stop(); rmSync(dir, { recursive: true, force: true }); });

async function launch(session: { botId: string; threadId: string }): Promise<Client> {
  const token = o.core.ctx.auth.issueAgentToken(session);
  // what the host puts in the session's MCP servers; the others' list is empty, so a non-manager's is built by hand here
  const host = createOfficeHost(o.core.ctx, { serverPath: () => bundle });
  const spec = host.mcpServers({ botId: o.managerId, threadId: session.threadId, token, port: o.core.gateway.port, bridgePath: '/x/bridge.mjs', launcher: { command: process.execPath, env: {} } })[0]!;
  const transport = new StdioClientTransport({ command: spec.command, args: spec.args, env: { ...process.env as Record<string, string>, ...Object.fromEntries(Object.entries(spec.env)) }, stderr: 'ignore' });
  const client = new Client({ name: 'agent', version: '0' });
  await client.connect(transport);
  return client;
}

describe('the bundled server on stdio', () => {
  it('lists the tools and answers the Office manager through the gateway', async () => {
    const c = await launch(o.manager);
    try {
      expect((await c.listTools()).tools.map((t) => t.name).sort()).toEqual([...OFFICE_TOOL_NAMES].sort());
      const r = await c.callTool({ name: 'office_overview', arguments: {} });
      expect(r.isError).toBeFalsy();
      expect((r.content as { text: string }[])[0]!.text).toContain('"Labib"');
    } finally { await c.close(); }
  }, 60_000);

  it('the same server with another bot’s token is refused by the core', async () => {
    const other = o.core.services.bots.list().find((b) => b.id !== o.managerId)!;
    const c = await launch(o.ctxOf(other));
    try {
      const r = await c.callTool({ name: 'office_overview', arguments: {} });
      expect(r.isError).toBe(true);
      expect((r.content as { text: string }[])[0]!.text).toContain('Only the Office manager');
      expect(o.audit().at(-1)).toMatchObject({ botId: other.id, outcome: 'refused: office_only' });
    } finally { await c.close(); }
  }, 60_000);
});

/**
 * The Office manager's MCP server, free of any transport: it registers every tool of the table (`spec.ts`) and hands
 * each call to `call`, which in the real server is the gateway's `agent.office` (`main.ts`) and in tests anything.
 * It holds no logic of its own: the core decides who may call and what a call does.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { OFFICE_SERVER_NAME, OFFICE_TOOLS, type OfficeAnswer, type OfficeToolName } from './spec';

export type OfficeCall = (tool: OfficeToolName, args: Record<string, unknown>) => Promise<OfficeAnswer>;

export function createOfficeServer(call: OfficeCall): McpServer {
  const server = new McpServer({ name: OFFICE_SERVER_NAME, version: '0.1.0' });
  for (const name of Object.keys(OFFICE_TOOLS) as OfficeToolName[]) {
    const spec = OFFICE_TOOLS[name];
    server.registerTool(name, { description: spec.description, inputSchema: spec.input.shape }, async (args: Record<string, unknown>) => {
      try {
        const r = await call(name, args);
        return { content: [{ type: 'text' as const, text: r.text }], ...(r.isError ? { isError: true } : {}) };
      } catch (e) {
        return { content: [{ type: 'text' as const, text: `Error: ${e instanceof Error ? e.message : String(e)}` }], isError: true };
      }
    });
  }
  return server;
}

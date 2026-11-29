/**
 * The WebMCP tools on AppuBot's MCP bridge (packages/mcp-bridge/src/bridge.ts calls this with one `// LABIB:` line).
 * Nothing is decided here: each call goes to the gateway as `agent.web` (`call`), where the main process checks the
 * caller, the arguments, the user's permission and the page (./host.ts).
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WEB_TOOLS, WEB_TOOL_NAMES, type WebAnswer, type WebToolName } from './spec';

export type WebCall = (tool: WebToolName, args: Record<string, unknown>) => Promise<WebAnswer>;

export function addWebTools(server: McpServer, call: WebCall): void {
  for (const name of WEB_TOOL_NAMES) {
    const spec = WEB_TOOLS[name];
    server.registerTool(name, { description: spec.description, inputSchema: spec.input.shape }, async (args: Record<string, unknown>) => {
      try {
        const r = await call(name, args);
        return { content: [{ type: 'text' as const, text: r.text }], ...(r.isError ? { isError: true } : {}) };
      } catch (e) {
        return { content: [{ type: 'text' as const, text: `Error: ${e instanceof Error ? e.message : String(e)}` }], isError: true };
      }
    });
  }
}

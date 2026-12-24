/**
 * The WebMCP tools on AppuBot's MCP bridge (packages/mcp-bridge/src/bridge.ts calls this with one `// LABIB:` line).
 * Nothing is decided here: each call goes to the gateway as `agent.web` (`call`), where the main process checks the
 * caller, the arguments, the user's permission and the page (./host.ts).
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { CLOUD_WEB_DESCRIPTIONS, CLOUD_WEB_TOOL_NAMES, WEB_TOOLS, WEB_TOOL_NAMES, type WebAnswer, type WebToolName } from './spec';

export type WebCall = (tool: WebToolName, args: Record<string, unknown>) => Promise<WebAnswer>;

/** `cloud`: a cloud computer, where a page opens in a browser without a window (item 75): the page tools, in its words */
export function addWebTools(server: McpServer, call: WebCall, o: { cloud?: boolean } = {}): void {
  for (const name of o.cloud ? CLOUD_WEB_TOOL_NAMES : WEB_TOOL_NAMES) {
    const spec = WEB_TOOLS[name];
    const description = (o.cloud ? CLOUD_WEB_DESCRIPTIONS[name] : undefined) ?? spec.description;
    // reading pages is how a fact is checked: loaded up front, so an agent meets these before it settles for a search's summary
    const meta = name === 'web_open' || name === 'web_read' ? { _meta: { 'anthropic/alwaysLoad': true } } : {};
    server.registerTool(name, { description, inputSchema: spec.input.shape, ...meta }, async (args: Record<string, unknown>) => {
      try {
        const r = await call(name, args);
        return { content: [{ type: 'text' as const, text: r.text }, ...(r.image ? [{ type: 'image' as const, data: r.image.data, mimeType: r.image.mimeType }] : [])], ...(r.isError ? { isError: true } : {}) };
      } catch (e) {
        return { content: [{ type: 'text' as const, text: `Error: ${e instanceof Error ? e.message : String(e)}` }], isError: true };
      }
    });
  }
}

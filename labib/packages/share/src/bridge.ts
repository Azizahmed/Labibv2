/**
 * The bots' share tools on AppuBot's MCP bridge (packages/mcp-bridge/src/bridge.ts calls `registerShareTools` with one
 * `// LABIB:` line, on a cloud computer only). Nothing is decided here: each tool is one `agent.share.*` call on the
 * gateway with the session's agent token, and the core decides by the calling bot's id and the person's answer.
 */
import type { SharedPage } from '@appubot/protocol';
import type { z } from 'zod';
import { SHARE_TOOLS, SHARE_TOOL_NAMES, type ShareToolName } from './spec';

/** one gateway call (the bridge's `client.call`) */
export type ShareCall = (method: 'agent.share.create' | 'agent.share.list' | 'agent.share.revoke', params: Record<string, unknown>) => Promise<unknown>;
type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };

const day = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** runs one share tool through `call`, answering the words the agent reads */
export async function runShareTool(name: ShareToolName, args: Record<string, unknown>, call: ShareCall): Promise<string> {
  switch (name) {
    case 'share_page': {
      const a = args as z.output<typeof SHARE_TOOLS.share_page.input>;
      const r = await call('agent.share.create', { pageId: a.page_id, ...(a.days ? { days: a.days } : {}) }) as { status: 'shared' | 'declined' | 'unanswered'; share?: SharedPage };
      if (r.status === 'declined') return 'The user chose not to share the page. Nothing was published; don\'t ask again unless they bring it up.';
      if (r.status === 'unanswered' || !r.share) return 'The user didn\'t answer the card, so nothing was published.';
      return `Shared. The link: ${r.share.url}\n${r.share.password ? 'It asks for the password the user set for it. ' : ''}Anyone with it can open the page until ${day(r.share.expiresAt)}; the user can revoke it in Settings › Shared pages (id ${r.share.id}). Give the user the link.`;
    }
    case 'list_shared_pages': {
      const { items } = await call('agent.share.list', {}) as { items: SharedPage[] };
      if (!items.length) return 'You have no shared links.';
      return items.map((s) => `- ${s.id}: ${s.title}\n  ${s.url}\n  shared ${day(s.createdAt)}, expires ${day(s.expiresAt)}, opened ${s.views} times${s.password ? ', protected by the user\'s password' : ''}`).join('\n');
    }
    case 'revoke_shared_page': {
      const { id } = args as z.output<typeof SHARE_TOOLS.revoke_shared_page.input>;
      await call('agent.share.revoke', { id });
      return `Revoked ${id}: the link opens nothing from now on.`;
    }
  }
}

/** Registers the share tools through `register` (the bridge's own `server.registerTool`), each one gateway call. */
export function registerShareTools(
  register: (name: ShareToolName, def: { description: string; inputSchema: z.ZodRawShape }, run: (args: Record<string, unknown>) => Promise<ToolResult>) => void,
  call: ShareCall,
): void {
  for (const name of SHARE_TOOL_NAMES) {
    const spec = SHARE_TOOLS[name];
    register(name, { description: spec.description, inputSchema: spec.input.shape }, async (args) => {
      try {
        return { content: [{ type: 'text', text: await runShareTool(name, spec.input.parse(args) as Record<string, unknown>, call) }] };
      } catch (e) {
        return { content: [{ type: 'text', text: `Error: ${e instanceof Error ? e.message : String(e)}` }], isError: true };
      }
    });
  }
}

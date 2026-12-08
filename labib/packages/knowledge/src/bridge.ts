/**
 * The agent's reference-file tools on AppuBot's MCP bridge (packages/mcp-bridge/src/bridge.ts calls
 * `registerKnowledgeTools` when the session's agent has reference files). Nothing is decided here: each tool is one
 * `agent.knowledge.*` call with the session's agent token, and the core reaches only that bot's files.
 */
import type { KnowledgeHit, MethodResult } from '@appubot/protocol';
import type { z } from 'zod';
import { KNOWLEDGE_TOOLS, KNOWLEDGE_TOOL_NAMES, type KnowledgeToolName } from './spec';

export type KnowledgeCall = (method: 'agent.knowledge.search' | 'agent.knowledge.outline' | 'agent.knowledge.read', params: Record<string, unknown>) => Promise<unknown>;
type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };

const hitLine = (h: KnowledgeHit, i: number): string =>
  `${i + 1}. ${h.fileId} · ${h.name}${h.heading ? ` › ${h.heading}` : ''} · lines ${h.startLine}-${h.endLine}\n   ${h.snippet}`;

/** runs one tool through `call`, answering the words the agent reads */
export async function runKnowledgeTool(name: KnowledgeToolName, args: Record<string, unknown>, call: KnowledgeCall): Promise<string> {
  switch (name) {
    case 'file_search': {
      const a = args as z.output<typeof KNOWLEDGE_TOOLS.file_search.input>;
      const r = await call('agent.knowledge.search', { query: a.query, limit: a.limit, ...(a.file_id ? { fileId: a.file_id } : {}) }) as MethodResult<'agent.knowledge.search'>;
      const waiting = r.indexing ? `\n(${r.indexing} of your files ${r.indexing === 1 ? 'is' : 'are'} still being read and not searched yet.)` : '';
      if (!r.hits.length) return `Nothing found for "${a.query}". Search again with 2-3 other words: synonyms, and the same thing in Arabic or English.${waiting}`;
      return `${r.hits.map(hitLine).join('\n')}\nRead what you need with file_read_section (file id and lines).${waiting}`;
    }
    case 'file_outline': {
      const a = args as z.output<typeof KNOWLEDGE_TOOLS.file_outline.input>;
      const r = await call('agent.knowledge.outline', { fileId: a.file_id }) as MethodResult<'agent.knowledge.outline'>;
      if (r.status !== 'ready') return `${r.name} isn't searchable: ${r.status === 'indexing' ? 'it is still being read; try again in a moment' : r.status.replace('_', ' ')}.`;
      if (!r.items.length) return `${r.name} (${r.fileId}) has no headings: ${r.lines} lines. Read it in parts with file_read_section, or search it with file_search and its file_id.`;
      const lines = r.items.map((it) => `${'  '.repeat(it.kind === 'heading' ? it.level - 1 : 0)}- ${it.title} · lines ${it.startLine}-${it.endLine}`);
      return `${r.name} (${r.fileId}), ${r.lines} lines:\n${lines.join('\n')}`;
    }
    case 'file_read_section': {
      const a = args as z.output<typeof KNOWLEDGE_TOOLS.file_read_section.input>;
      const r = await call('agent.knowledge.read', { fileId: a.file_id, startLine: a.start_line, endLine: a.end_line }) as MethodResult<'agent.knowledge.read'>;
      const head = `${r.name} (${r.fileId}), lines ${r.startLine}-${r.endLine} of ${r.lines}:`;
      const header = r.header ? `[the table's header row]\n${r.header}\n[…]\n` : '';
      const more = r.cut ? `\n[…cut at ${r.endLine}: read from line ${r.endLine + 1} for more]` : '';
      return `${head}\n${header}${r.text}${more}`;
    }
  }
}

/** Registers the three tools through `register` (the bridge's own `server.registerTool`), each one call through `call`. */
export function registerKnowledgeTools(
  register: (name: KnowledgeToolName, def: { description: string; inputSchema: z.ZodRawShape }, run: (args: Record<string, unknown>) => Promise<ToolResult>) => void,
  call: KnowledgeCall,
): void {
  for (const name of KNOWLEDGE_TOOL_NAMES) {
    const spec = KNOWLEDGE_TOOLS[name];
    register(name, { description: spec.description, inputSchema: spec.input.shape }, async (args) => {
      try {
        return { content: [{ type: 'text', text: await runKnowledgeTool(name, spec.input.parse(args) as Record<string, unknown>, call) }] };
      } catch (e) {
        return { content: [{ type: 'text', text: `Error: ${e instanceof Error ? e.message : String(e)}` }], isError: true };
      }
    });
  }
}

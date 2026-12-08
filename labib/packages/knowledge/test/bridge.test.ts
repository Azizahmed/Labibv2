/** The bridge's side: the three tools registered with their snake_case arguments, each one `agent.knowledge.*` call,
 * a refusal shown to the agent as an error rather than thrown. */
import { describe, expect, it } from 'vitest';
import { registerKnowledgeTools, runKnowledgeTool } from '../src/bridge';

describe('registerKnowledgeTools', () => {
  it('registers file_search, file_outline and file_read_section, each calling its method with camelCase params', async () => {
    const tools = new Map<string, (a: Record<string, unknown>) => Promise<{ content: { text: string }[]; isError?: boolean }>>();
    const calls: [string, unknown][] = [];
    registerKnowledgeTools((name, _def, run) => { tools.set(name, run); }, async (method, params) => {
      calls.push([method, params]);
      if (method === 'agent.knowledge.search') return { hits: [{ fileId: 'f1', name: 'Policy.docx', heading: 'Leave › Sick leave', startLine: 3, endLine: 9, snippet: 'full pay for 30 days' }], indexing: 0 };
      if (method === 'agent.knowledge.outline') return { fileId: 'f1', name: 'Policy.docx', status: 'ready', lines: 40, items: [{ kind: 'heading', level: 1, title: 'Leave', startLine: 1, endLine: 40 }] };
      throw Object.assign(new Error('No file f9 of yours.'), { code: 'not_found' });
    });
    expect([...tools.keys()]).toEqual(['file_search', 'file_outline', 'file_read_section']);
    const found = await tools.get('file_search')!({ query: 'sick leave', limit: 3 });
    expect(found.content[0]!.text).toContain('f1 · Policy.docx › Leave › Sick leave · lines 3-9');
    expect(calls[0]).toEqual(['agent.knowledge.search', { query: 'sick leave', limit: 3 }]);
    expect((await tools.get('file_outline')!({ file_id: 'f1' })).content[0]!.text).toContain('Leave');
    expect(calls[1]).toEqual(['agent.knowledge.outline', { fileId: 'f1' }]);
    const refused = await tools.get('file_read_section')!({ file_id: 'f9', start_line: 1, end_line: 5 });
    expect(refused.isError).toBe(true);
    expect(refused.content[0]!.text).toContain('No file f9');
  });

  it('an empty search is refused before any call', async () => {
    await expect(runKnowledgeTool('file_search', { query: '' }, async () => ({}))).rejects.toThrow();
  });
});

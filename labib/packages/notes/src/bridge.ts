/**
 * The bots' note tools on AppuBot's MCP bridge (packages/mcp-bridge/src/bridge.ts calls `registerNoteTools` with one
 * `// LABIB:` line). Nothing is decided here: each tool is a `notes.*` call on the gateway with the session's agent
 * token, and the core decides by the calling bot's id and the turn's origin what it may see and change (rules.ts).
 */
import type { Note, NoteSummary } from '@appubot/protocol';
import type { z } from 'zod';
import { NOTE_TOOLS, NOTE_TOOL_NAMES, type NoteToolName } from './spec';

/** one gateway call (the bridge's `client.call`) */
export type NotesCall = (method: 'notes.list' | 'notes.get' | 'notes.add' | 'notes.update', params: Record<string, unknown>) => Promise<unknown>;
type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };

/** how much of a note one read hands the agent */
export const READ_MAX_CHARS = 100_000;

const when = (ms: number): string => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
const line = (n: NoteSummary): string => {
  const bits = [n.tags.length ? `tags: ${n.tags.join(', ')}` : '', `changed ${when(n.updatedAt)}`, n.source.kind === 'bot' ? 'made by a bot' : ''];
  return `- ${n.id}: ${n.title || '(untitled)'} (${bits.filter(Boolean).join('; ')})${n.preview ? `\n  ${n.preview}` : ''}`;
};

/** runs one note tool through `call`, answering the words the agent reads */
export async function runNoteTool(name: NoteToolName, args: Record<string, unknown>, call: NotesCall): Promise<string> {
  switch (name) {
    case 'note_list': {
      const a = args as z.output<typeof NOTE_TOOLS.note_list.input>;
      const { items } = await call('notes.list', { ...(a.query ? { query: a.query } : {}), ...(a.tag ? { tag: a.tag } : {}) }) as { items: NoteSummary[] };
      if (!items.length) return a.query || a.tag ? 'No note matches.' : 'No notes yet.';
      return items.slice(0, 100).map(line).join('\n') + (items.length > 100 ? `\n…and ${items.length - 100} more: search with \`query\`.` : '');
    }
    case 'note_read': {
      const { id } = args as z.output<typeof NOTE_TOOLS.note_read.input>;
      const n = await call('notes.get', { id }) as Note;
      const body = n.body.length > READ_MAX_CHARS ? `${n.body.slice(0, READ_MAX_CHARS)}\n\n[…the note goes on for ${n.body.length - READ_MAX_CHARS} more characters]` : n.body;
      return `# ${n.title || '(untitled)'}\nid: ${n.id}${n.tags.length ? `\ntags: ${n.tags.join(', ')}` : ''}\nchanged: ${when(n.updatedAt)}\n\n${body}`;
    }
    case 'note_create': {
      const a = args as z.output<typeof NOTE_TOOLS.note_create.input>;
      const n = await call('notes.add', { title: a.title, body: a.body ?? '', ...(a.tags ? { tags: a.tags } : {}) }) as Note;
      return `Made the note "${n.title}" (${n.id}) in the person's Notes, marked as made by you. Mention it in your reply.`;
    }
    case 'note_update': {
      const a = args as z.output<typeof NOTE_TOOLS.note_update.input>;
      if (a.body !== undefined && a.append !== undefined) throw new Error('Give `body` or `append`, not both.');
      let body = a.body;
      if (a.append !== undefined) {
        const was = await call('notes.get', { id: a.id }) as Note;
        body = was.body ? `${was.body.replace(/\s+$/, '')}\n\n${a.append}` : a.append;
      }
      const patch = { ...(a.title ? { title: a.title } : {}), ...(body !== undefined ? { body } : {}), ...(a.tags ? { tags: a.tags } : {}) };
      if (!Object.keys(patch).length) throw new Error('Nothing to change: give `title`, `body`, `append` or `tags`.');
      const n = await call('notes.update', { id: a.id, patch }) as Note;
      return `Updated the note "${n.title || '(untitled)'}" (${n.id}).`;
    }
  }
}

/**
 * Registers the note tools through `register` (the bridge's own `server.registerTool`), each one or two gateway calls
 * through `call`.
 */
export function registerNoteTools(
  register: (name: NoteToolName, def: { description: string; inputSchema: z.ZodRawShape }, run: (args: Record<string, unknown>) => Promise<ToolResult>) => void,
  call: NotesCall,
): void {
  for (const name of NOTE_TOOL_NAMES) {
    const spec = NOTE_TOOLS[name];
    register(name, { description: spec.description, inputSchema: spec.input.shape }, async (args) => {
      try {
        return { content: [{ type: 'text', text: await runNoteTool(name, spec.input.parse(args) as Record<string, unknown>, call) }] };
      } catch (e) {
        return { content: [{ type: 'text', text: `Error: ${e instanceof Error ? e.message : String(e)}` }], isError: true };
      }
    });
  }
}

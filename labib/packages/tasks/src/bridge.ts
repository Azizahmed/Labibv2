/**
 * The bots' task tools on AppuBot's MCP bridge (packages/mcp-bridge/src/bridge.ts calls `registerTaskTools` with one
 * `// LABIB:` line). Nothing is decided here: each tool is one `tasks.*` call on the gateway with the session's agent
 * token, and the core decides by the calling bot's id what it may see and change (rules.ts).
 */
import type { Task } from '@appubot/protocol';
import type { z } from 'zod';
import { TASK_TOOLS, TASK_TOOL_NAMES, type TaskToolName } from './spec';
import { lengthBetween, parseTime } from './dates';

/** one gateway call (the bridge's `client.call`) */
export type TasksCall = (method: 'tasks.list' | 'tasks.add' | 'tasks.update', params: Record<string, unknown>) => Promise<unknown>;
type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };

/** a time the agent gave, as HH:MM, or why it isn't one */
function readTime(raw: string, field: string): string {
  const t = parseTime(raw);
  if (!t) throw new Error(`\`${field}\` "${raw}" isn't a time of day: write it as "17:00".`);
  return t;
}

/**
 * The tool's `time`, `minutes` and `end` as the protocol keeps them (`time` HH:MM, `duration` minutes). `undefined`
 * leaves a field as it is, null clears it (task_update).
 */
export function whenOf(a: { time?: string | null | undefined; minutes?: number | null | undefined; end?: string | undefined }): { time?: string | null; duration?: number | null } {
  const out: { time?: string | null; duration?: number | null } = {};
  if (a.time === null) out.time = null;
  else if (a.time !== undefined) out.time = readTime(a.time, 'time');
  if (a.minutes !== undefined) out.duration = a.minutes;
  else if (a.end !== undefined) {
    if (!out.time) throw new Error('`end` needs the start `time` with it.');
    const d = lengthBetween(out.time, readTime(a.end, 'end'));
    if (d === null) throw new Error('`end` is the same as the start `time`.');
    out.duration = d;
  }
  return out;
}

/** how many finished tasks one reading gives */
const DONE_SHOWN = 20;

const line = (t: Task): string => {
  const who = t.assignee.kind === 'bot' ? 'you' : 'the person';
  const at = t.due ? `due ${t.due}${t.time ? ` at ${t.time}${t.duration ? ` for ${t.duration} min` : ''}` : ''}` : '';
  const bits = [t.status, `for ${who}`, at, t.shared ? 'shared with the team' : '', t.review === 'pending' ? 'not yet kept by the person' : t.review === 'dismissed' ? 'dismissed by the person' : ''];
  return `- ${t.id}: ${t.title} (${bits.filter(Boolean).join(', ')})`;
};

/** runs one task tool through `call`, answering the words the agent reads */
export async function runTaskTool(name: TaskToolName, args: Record<string, unknown>, call: TasksCall): Promise<string> {
  switch (name) {
    case 'task_capture': {
      const a = args as z.output<typeof TASK_TOOLS.task_capture.input>;
      const t = await call('tasks.add', {
        title: a.title,
        ...(a.notes ? { notes: a.notes } : {}),
        ...(a.due ? { due: a.due } : {}),
        ...whenOf(a),
        ...(a.for === 'me' ? { assignee: { kind: 'bot' }, ...(a.status ? { status: a.status } : {}) } : {}),
        ...(a.parent ? { parentId: a.parent } : {}),
      }) as Task;
      const when = t.due ? `, ${t.due}${t.time ? ` at ${t.time}${t.duration ? ` for ${t.duration} min` : ''}` : ''}` : '';
      return t.assignee.kind === 'bot'
        ? `Added to My tasks, assigned to you: ${t.id}${when}. Update it with task_update as you go, and mark it done when it is.`
        : `Added to the person's My tasks as captured by you (${t.id}${when}); they keep or dismiss it. Mention it in your reply.`;
    }
    case 'task_list': {
      const { items } = await call('tasks.list', {}) as { items: Task[] };
      if (!items.length) return 'The person has no tasks in My tasks, and none are assigned to you.';
      // what is open first; only the last finished ones, so a long list stays short
      const open = items.filter((t) => t.status !== 'done');
      const done = items.filter((t) => t.status === 'done');
      const more = done.length - DONE_SHOWN;
      return [...open, ...done.slice(-DONE_SHOWN)].map(line).join('\n') + (more > 0 ? `\n…and ${more} more finished.` : '');
    }
    case 'task_update': {
      const { id, time, minutes, end, ...rest } = args as z.output<typeof TASK_TOOLS.task_update.input>;
      const t = await call('tasks.update', { id, patch: { ...rest, ...whenOf({ time, minutes, end }) } }) as Task;
      return `Updated: ${line(t).slice(2)}`;
    }
  }
}

/**
 * Registers the task tools through `register` (the bridge's own `server.registerTool`), each one gateway call
 * through `call`.
 */
export function registerTaskTools(
  register: (name: TaskToolName, def: { description: string; inputSchema: z.ZodRawShape }, run: (args: Record<string, unknown>) => Promise<ToolResult>) => void,
  call: TasksCall,
): void {
  for (const name of TASK_TOOL_NAMES) {
    const spec = TASK_TOOLS[name];
    register(name, { description: spec.description, inputSchema: spec.input.shape }, async (args) => {
      try {
        return { content: [{ type: 'text', text: await runTaskTool(name, spec.input.parse(args) as Record<string, unknown>, call) }] };
      } catch (e) {
        return { content: [{ type: 'text', text: `Error: ${e instanceof Error ? e.message : String(e)}` }], isError: true };
      }
    });
  }
}

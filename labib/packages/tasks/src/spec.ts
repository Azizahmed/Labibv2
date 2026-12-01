/**
 * The bots' task tools on AppuBot's MCP bridge (bridge.ts): one table the bridge registers and the tests read. What a
 * bot may do is decided in the core by its bot id (rules.ts); these words only tell the agent how to use them.
 */
import { z } from 'zod';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('A day, YYYY-MM-DD');

export const TASK_TOOLS = {
  task_capture: {
    description:
      'Add a task to the person\'s My tasks list, without asking: something they need to do ("send the contract by Thursday"), or something only they can do for you (sign in, pay, sign, call, approve outside Labib). It shows as captured by you, linked to this chat, and the person keeps or dismisses it. Use `for: "me"` only for work the person asked you to do here; it is then assigned to you, and you can update and complete it with task_update. A routine\'s own work does not go here.',
    input: z.object({
      title: z.string().trim().min(1).max(300).describe('The task, short, in the person\'s language'),
      notes: z.string().max(4000).optional().describe('Anything that helps: where, who, what is needed'),
      due: day.optional().describe('When it is due, if the conversation says (YYYY-MM-DD)'),
      for: z.enum(['person', 'me']).optional().describe('"person" (the default): the person does it. "me": you do it, because the person asked you to'),
      status: z.enum(['todo', 'in_progress']).optional().describe('For your own task only: whether you have started it'),
      parent: z.string().min(1).max(200).optional().describe('Make it a subtask of a task of yours (its id)'),
    }),
  },
  task_list: {
    description: 'The tasks you captured for the person and the tasks assigned to you, with their ids, state and due day. Read only.',
    input: z.object({}),
  },
  task_update: {
    description: 'Change a task assigned to you: its state (todo, in_progress, done), title, notes, priority or dates. A task that is the person\'s is theirs alone to change or tick off; Labib refuses it.',
    input: z.object({
      id: z.string().min(1).max(200).describe('The task\'s id, from task_capture or task_list'),
      status: z.enum(['todo', 'in_progress', 'done']).optional(),
      title: z.string().trim().min(1).max(300).optional(),
      notes: z.string().max(4000).optional(),
      priority: z.enum(['urgent', 'high', 'normal', 'low']).optional(),
      due: day.nullable().optional().describe('A new due day, or null to clear it'),
      start: day.nullable().optional().describe('A new start day, or null to clear it'),
    }),
  },
} as const;

export type TaskToolName = keyof typeof TASK_TOOLS;
export const TASK_TOOL_NAMES = Object.keys(TASK_TOOLS) as TaskToolName[];

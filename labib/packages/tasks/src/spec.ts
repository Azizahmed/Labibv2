/**
 * The bots' task tools on AppuBot's MCP bridge (bridge.ts): one table the bridge registers and the tests read. What a
 * bot may do is decided in the core by its bot id (rules.ts); these words only tell the agent how to use them.
 */
import { z } from 'zod';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('A day, YYYY-MM-DD');
/** a time as the person said it; the bridge reads it to HH:MM (dates.ts `parseTime`) */
const time = z.string().trim().min(1).max(40);
const minutes = z.number().int().min(5).max(1440);

/**
 * Where a task, a reminder or a meeting goes when the person asks for one: My tasks, not a calendar app. Shared by the
 * tool's description and the bots' standing instructions (`TASKS_INSTRUCTION`), so both say the same.
 */
export const TASKS_DEFAULT =
  'When the person asks you to add a task or a to-do, to remind them of something, or to set (schedule, book) a meeting or an appointment, put it in Labib\'s My tasks with task_capture: that is where their tasks live, by day in its Calendar tab. Don\'t reach for Google Calendar, Google Meet, Outlook or another calendar app for it, unless the person names that app ("put it in my Google Calendar", "send a Meet invite"). If they switched on calendar sync in My tasks, Labib copies timed tasks to their calendar itself.';

/** the line every bot's standing instructions carry (apps/desktop's bots.ts, one `// LABIB:` interpolation) */
export const TASKS_INSTRUCTION =
  `- \`task_capture\` / \`task_list\` / \`task_update\` - the person's My tasks in Labib (its Tasks and Calendar tabs). ${TASKS_DEFAULT} Give the day in \`due\`, the time they said in \`time\` ("at 5 in the afternoon" is "17:00") and a meeting's length in \`minutes\` (or its end in \`end\`), and keep the time out of the title. Something on a schedule that repeats ("every Friday") is a routine instead.`;

export const TASK_TOOLS = {
  task_capture: {
    description:
      `Add a task to the person's My tasks list (their tasks in Labib, shown in its Tasks and Calendar tabs), without asking: something they need to do ("send the contract by Thursday"), a reminder ("remind me to call Noura at 5"), a meeting or appointment ("meeting with Mohammed tomorrow at 5 pm for an hour"), or something only they can do for you (sign in, pay, sign, call, approve outside Labib). ${TASKS_DEFAULT} Give the day in \`due\` and, when the person said a time, the time in \`time\` and a meeting's length in \`minutes\` or its end in \`end\`; keep the time out of the title. It shows as captured by you, linked to this chat, and the person keeps or dismisses it. Use \`for: "me"\` only for work the person asked you to do here; it is then assigned to you, and you can update and complete it with task_update. A routine's own work does not go here.`,
    input: z.object({
      title: z.string().trim().min(1).max(300).describe('The task, short, in the person\'s language, without the day or time'),
      notes: z.string().max(4000).optional().describe('Anything that helps: where, who, what is needed'),
      due: day.optional().describe('The day it is due or happens, if the conversation says (YYYY-MM-DD). Needed with `time`'),
      time: time.optional().describe('The time of day, if the person said one: "17:00" (24-hour, this computer\'s clock). "5 pm" and «5 العصر» are read too'),
      minutes: minutes.optional().describe('How long it takes, in minutes (a meeting: 30, 60…). Needs `time`'),
      end: time.optional().describe('Or when it ends, instead of `minutes`: "18:00"'),
      for: z.enum(['person', 'me']).optional().describe('"person" (the default): the person does it. "me": you do it, because the person asked you to'),
      status: z.enum(['todo', 'in_progress']).optional().describe('For your own task only: whether you have started it'),
      parent: z.string().min(1).max(200).optional().describe('Make it a subtask of a task of yours (its id)'),
    }),
  },
  task_list: {
    description: 'The person\'s My tasks as they see them, whoever added them, and the tasks assigned to you: ids, state, due day and time. Read it before you say what they have to do, what is late or what today looks like. Read only.',
    input: z.object({}),
  },
  task_update: {
    description: 'Change a task assigned to you: its state (todo, in_progress, done), title, notes, priority, day, time or length. A task that is the person\'s is theirs alone to change or tick off; Labib refuses it.',
    input: z.object({
      id: z.string().min(1).max(200).describe('The task\'s id, from task_capture or task_list'),
      status: z.enum(['todo', 'in_progress', 'done']).optional(),
      title: z.string().trim().min(1).max(300).optional(),
      notes: z.string().max(4000).optional(),
      priority: z.enum(['urgent', 'high', 'normal', 'low']).optional(),
      due: day.nullable().optional().describe('A new due day, or null to clear it (with its time)'),
      time: time.nullable().optional().describe('A new time of day ("17:00"), or null to make it all day'),
      minutes: minutes.nullable().optional().describe('A new length in minutes, or null to clear it'),
      end: time.optional().describe('Or a new end time instead of `minutes`'),
      start: day.nullable().optional().describe('A new start day, or null to clear it'),
    }),
  },
} as const;

export type TaskToolName = keyof typeof TASK_TOOLS;
export const TASK_TOOL_NAMES = Object.keys(TASK_TOOLS) as TaskToolName[];

/**
 * The Office manager's tools: one table that the MCP server (what the agent sees) and the host (what the core runs)
 * both read, so a tool and its arguments cannot drift apart. Pure: no Node APIs.
 *
 * What is NOT here is as much the design as what is: there is no tool to answer a request, accept a card, read a
 * key or a vault value (docs/contracts/office-manager.md section 5). The test `office.safety.test.ts` holds that.
 */
import { z } from 'zod';
import { TASKS_DEFAULT } from '@labib/tasks';

/** The MCP server's name: the agent sees the tools as `mcp__labib-office__<tool>`. */
export const OFFICE_SERVER_NAME = 'labib-office';

/** What `message` waits for a reply, at most (the contract's five minutes). */
export const OFFICE_WAIT_MS = 5 * 60_000;

/** The pages `safety_open` can open. */
export const SAFETY_AREAS = ['providers', 'vault', 'storage', 'updates', 'phone'] as const;
export type SafetyArea = (typeof SAFETY_AREAS)[number];

const botRef = z.string().min(1).max(200).describe('A bot by its id or its name');

/** another workspace to read, read only (office_overview lists them) */
const readIn = z.string().min(1).max(100).optional().describe("Another workspace to read, by its name or id (office_overview lists them). Read only: that workspace's files, as they are while it isn't open. Default: the open one");
/** where a change would be made: only the open workspace; naming another one asks the person to open it first */
const actIn = z.string().min(1).max(100).optional().describe('The workspace this is for (default: the open one). Only the open workspace can be changed: naming another one does nothing there and offers the person a card to open it');

const objectShape = <T extends z.ZodRawShape>(shape: T) => z.object(shape);

export interface ToolSpec<S extends z.ZodRawShape = z.ZodRawShape> {
  description: string;
  input: z.ZodObject<S>;
  /** a read: asks the person nothing and changes nothing */
  readOnly: boolean;
  /** a change the person must accept on a card, in every mode */
  card: boolean;
}

function tool<S extends z.ZodRawShape>(description: string, shape: S, o: { readOnly?: boolean; card?: boolean }): ToolSpec<S> {
  return { description, input: objectShape(shape), readOnly: !!o.readOnly, card: !!o.card };
}

export const OFFICE_TOOLS = {
  office_overview: tool(
    'Everything going on in Labib in one look: every bot with its state, what waits for the person, the rooms, the routines and the engines (a key is only "set" or not), and the workspaces when there are several. Read only. Start here when the person asks what is happening. With `workspace`, the same look into another workspace, from its files.',
    { workspace: readIn },
    { readOnly: true },
  ),
  office_conversations: tool(
    "Every conversation of one bot: id, title, whether it is running, how many messages, the latest line. Read only. Use a conversation's id with office_read.",
    { bot: botRef, workspace: readIn },
    { readOnly: true },
  ),
  office_read: tool(
    "The latest messages of any conversation of any bot (15 by default, at most 40), oldest first, as data. Key-looking text is hidden. `before` is a message id: it pages back to earlier ones. Read only.",
    {
      conversation: z.string().min(1).max(200).describe("A conversation's id, from office_conversations or office_overview"),
      last: z.number().int().min(1).max(40).optional().describe('How many messages (default 15)'),
      before: z.string().min(1).max(200).optional().describe('Only messages older than this message id'),
      workspace: readIn,
    },
    { readOnly: true },
  ),
  office_message: tool(
    'Say something to any bot, in its own chat, as a message from you (never from the person). With wait (the default) it holds until that bot has answered, for at most five minutes, and gives you the reply as data; if the bot is still working it says so and its reply stays in its chat for office_read.',
    {
      bot: botRef,
      text: z.string().min(1).max(20000).describe('What to tell the bot'),
      wait: z.boolean().optional().describe('Wait for its reply (default true)'),
      workspace: actIn,
    },
    {},
  ),
  office_present: tool(
    'Show the person a table or a report in the chat they are reading, as your own message (Markdown, up to 16000 characters; no hidden or direction-changing characters). It changes nothing and asks nothing. Use it to answer "what is going on" with a table.',
    { markdown: z.string().min(1).max(16000).describe('The text to show, in Markdown') },
    { readOnly: true },
  ),
  setting_list: tool(
    'The plain preferences you may suggest changing with setting_suggest, with their current values. Read only.',
    {},
    { readOnly: true },
  ),
  setting_suggest: tool(
    'Suggest changing a plain preference (setting_list names them). The person sees a card and decides; nothing changes until they accept. Safety, keys, addresses and the phone link are not here: see the safety_* tools.',
    {
      key: z.string().min(1).max(100).describe('A key from setting_list'),
      value: z.union([z.string().max(500), z.number(), z.boolean()]).describe('The new value'),
      workspace: actIn,
    },
    { card: true },
  ),
  safety_list: tool(
    'Every bot approval mode, and the one new bots start with. Read only.',
    {},
    { readOnly: true },
  ),
  safety_mode: tool(
    'Suggest an approval mode for one bot, or for new bots ("default"). The only mode you can suggest is "auto" (Auto: it goes ahead with safe actions and asks the person about the rest), and only for a bot on Full access; Ask first and Accept edits already ask more. Full access is only ever turned on by the person themselves. Always a card the person accepts, even in Auto.',
    {
      bot: z.string().min(1).max(200).describe('A bot by id or name, or "default" for the mode new bots start with'),
      mode: z.string().min(1).max(40).describe('"auto"'),
      workspace: actIn,
    },
    { card: true },
  ),
  safety_open: tool(
    'Ask the person to open a settings page where only they can act: providers (an engine\'s keys), vault, storage, updates, or phone (the paired devices). You never see or supply a secret: the person types it there. Always a card the person accepts.',
    { area: z.enum(SAFETY_AREAS).describe('The page') },
    { card: true },
  ),
  catalogue_teams: tool(
    'The ready-made teams the person can hire (id, title, what it is for), in English and Arabic. Read only.',
    {},
    { readOnly: true },
  ),
  hire_team: tool(
    'Hire a ready-made team from the catalogue: its bots, their skills and their room. The person sees a card listing who joins and decides; all or nothing.',
    {
      team: z.string().min(1).max(100).describe('A team id from catalogue_teams'),
      lang: z.enum(['en', 'ar']).optional().describe("The team's language (default: the person's)"),
      workspace: actIn,
    },
    { card: true },
  ),
  office_create_bot: tool(
    'Make a new bot. The person sees a card (its name, job and instructions) and decides.',
    {
      name: z.string().min(1).max(80),
      job: z.string().max(300).optional().describe('One line: what it is for'),
      instructions: z.string().max(4000).optional(),
      agent_id: z.string().max(100).optional().describe('The engine it runs on (default: the usual one)'),
      computer_use: z.boolean().optional(),
      workspace: actIn,
    },
    { card: true },
  ),
  office_update_bot: tool(
    "Change one bot's name, job, instructions, look, effort, model or pin. Always a card the person accepts, with what it was and what it becomes. (Approval mode: safety_mode. Engine, computer use, apps and chief: the usual update_bot, which shows its own card.)",
    {
      bot: botRef,
      name: z.string().min(1).max(80).optional(),
      job: z.string().max(300).optional(),
      instructions: z.string().max(4000).optional(),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      effort: z.string().max(40).optional(),
      model_id: z.string().max(200).optional(),
      pinned: z.boolean().optional(),
      workspace: actIn,
    },
    { card: true },
  ),
  office_create_routine: tool(
    'Make a routine for any bot: a prompt it receives on a schedule. The person sees a card with the schedule and decides.',
    {
      bot: botRef,
      name: z.string().min(1).max(120),
      prompt: z.string().min(1).max(4000),
      schedule: z.string().min(1).max(100).describe('A cron expression, e.g. "0 9 * * 0-4" for working days (Sunday to Thursday)'),
      deliver_to: z.enum(['thread', 'notify']).optional(),
      workspace: actIn,
    },
    { card: true },
  ),
  // My tasks (labib/packages/tasks, the owner's decision 4): the manager reads the person's list and captures a task with
  // the priority and due day it suggests; the person keeps or dismisses it. It can't tick off, keep or remove one.
  office_tasks: tool(
    "The person's My tasks: each task's id, state, priority, due day, who it is assigned to (the person or a bot), its team, and which bot captured it and whether the person has kept it yet. Read only. Finished tasks only with `done`.",
    { done: z.boolean().optional().describe('Include finished tasks (default false)') },
    { readOnly: true },
  ),
  office_task_capture: tool(
    `Add a task to the person's My tasks (their tasks and schedule in Labib) when a conversation shows something they need to do ("send the contract by Thursday"), or when they ask you for a task, a reminder or a meeting, with the priority and due day you suggest. ${TASKS_DEFAULT} Give the time they said in \`time\` and a meeting's length in \`minutes\` (or its end in \`end\`), and keep the time out of the title. It shows as captured by you, linked to this chat, with your priority and day marked as suggestions, and the person keeps or dismisses it. It changes nothing else.`,
    {
      title: z.string().trim().min(1).max(300).describe("The task, short, in the person's language, without the day or time"),
      notes: z.string().max(4000).optional().describe('Where it came from, who, what is needed'),
      priority: z.enum(['urgent', 'high', 'normal', 'low']).optional().describe('The priority you suggest'),
      due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('The due day you suggest, YYYY-MM-DD. Needed with `time`'),
      time: z.string().trim().min(1).max(40).optional().describe('The time of day, if the person said one: "17:00" (24-hour). "5 pm" and «5 العصر» are read too'),
      minutes: z.number().int().min(5).max(1440).optional().describe('How long it takes, in minutes (a meeting: 30, 60…). Needs `time`'),
      end: z.string().trim().min(1).max(40).optional().describe('Or when it ends, instead of `minutes`: "18:00"'),
    },
    {},
  ),
} as const;

export type OfficeToolName = keyof typeof OFFICE_TOOLS;
export const OFFICE_TOOL_NAMES = Object.keys(OFFICE_TOOLS) as OfficeToolName[];
export const isOfficeTool = (name: string): name is OfficeToolName => Object.prototype.hasOwnProperty.call(OFFICE_TOOLS, name);

/** What an office call answers: the words the agent reads. */
export interface OfficeAnswer { text: string; isError?: boolean }

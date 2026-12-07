/**
 * The bots' note tools on AppuBot's MCP bridge (bridge.ts): one table the bridge registers and the tests read. What a
 * bot may do is decided in the core by its bot id and the turn's origin (rules.ts); these words only tell the agent how
 * to use them.
 */
import { z } from 'zod';

const id = z.string().min(1).max(200).describe('The note\'s id, from note_list or note_create');
const tags = z.array(z.string().trim().min(1).max(40)).max(30);

export const NOTE_TOOLS = {
  note_list: {
    description:
      'The person\'s notes in Labib (the Notes tab of My tasks, beside Tasks and Calendar): ids, titles, tags, first words and when each last changed, the latest first. Give `query` to search titles, words and tags (Arabic and English), or `tag` to keep one tag\'s. Read only.',
    input: z.object({
      query: z.string().trim().max(200).optional().describe('Words to search for'),
      tag: z.string().trim().min(1).max(40).optional().describe('Only the notes with this tag'),
    }),
  },
  note_read: {
    description: 'One of the person\'s notes, in full, as Markdown. Read only.',
    input: z.object({ id }),
  },
  note_create: {
    description:
      'Make a new note in the person\'s Notes, written in Markdown (headings, lists, `- [ ]` checklists, `> [!note]` callouts, tables, ```code```, $$math$$). It shows as made by you, linked to this chat. Use it when the person asks you to write something down, or to keep what you found or wrote for them; mention it in your reply.',
    input: z.object({
      title: z.string().trim().min(1).max(300).describe('A short title, in the person\'s language'),
      body: z.string().max(200_000).default('').describe('The note itself, in Markdown'),
      tags: tags.optional().describe('A few tags ("Meeting", "Ideas"), if they help find it again'),
    }),
  },
  note_update: {
    description:
      'Change one of the person\'s notes: its title, its whole text (`body`), or add to its end (`append`), or its tags. Labib lets you change an existing note only when the person asked for it in this chat; on a routine\'s run or another bot\'s message it is refused, so make a new note with note_create instead. No bot removes a note.',
    input: z.object({
      id,
      title: z.string().trim().min(1).max(300).optional(),
      body: z.string().max(1_000_000).optional().describe('The note\'s whole new text, in Markdown (read it first with note_read)'),
      append: z.string().min(1).max(200_000).optional().describe('Text to add at the end of the note, instead of `body`'),
      tags: tags.optional().describe('The note\'s tags, all of them'),
    }),
  },
} as const;

export type NoteToolName = keyof typeof NOTE_TOOLS;
export const NOTE_TOOL_NAMES = Object.keys(NOTE_TOOLS) as NoteToolName[];

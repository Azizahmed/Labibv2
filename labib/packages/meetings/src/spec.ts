/**
 * The bots' meeting tools on AppuBot's MCP bridge (`bridge.ts`): one table the bridge registers and tests read.
 * Permissions are enforced in the core (`rules.ts`), never by these descriptions.
 */
import { z } from 'zod';

const id = z.string().min(1).max(200).describe("The meeting's id, from meeting_list or meeting_search");

export const MEETINGS_INSTRUCTION =
  '- `meeting_list` / `meeting_read` / `meeting_search` / `meeting_save_summary` / `meeting_import` - Labib\'s Meetings (transcripts and minutes in My tasks › Meetings). After a meeting ends, read it with `meeting_read`, write concise Summary / Decisions / Action Items (`- [ ]`), and save with `meeting_save_summary`. If Zoom or Microsoft Teams is connected via Apps (Composio), you can fetch a meeting transcript with those tools and save it into Labib with `meeting_import`.';

export const MEETING_TOOLS = {
  meeting_list: {
    description: "List the person's meetings in Labib (My tasks › Meetings), newest first: ids, titles, mode (online/in-person/composio), duration, status, summary preview. Read only.",
    input: z.object({
      query: z.string().trim().max(200).optional().describe('Optional search words (Arabic or English)'),
      bot_id: z.string().trim().max(200).optional().describe('Only meetings attended by this bot id'),
    }),
  },
  meeting_read: {
    description: 'Read one meeting in full: its metadata, saved minutes (if any), and timestamped transcript.',
    input: z.object({
      id,
      max_chars: z.number().int().min(1000).max(200_000).optional().describe('Optional character limit for the transcript (default 100000)'),
    }),
  },
  meeting_search: {
    description: 'Search across all meeting transcripts and minutes (Arabic and English) and return matching excerpts with timestamps.',
    input: z.object({
      query: z.string().trim().min(1).max(200).describe('Words to search for'),
    }),
  },
  meeting_import: {
    description: 'Import a finished external meeting transcript (for example, pulled from Zoom, Microsoft Teams, or Google Meet via Composio) into Labib Meetings so it appears in My tasks › Meetings.',
    input: z.object({
      title: z.string().trim().min(1).max(300).describe('Meeting title'),
      transcript: z.string().trim().min(1).max(500_000).describe('Full transcript text (plain, "Speaker: text", or WebVTT)'),
      duration_minutes: z.number().int().min(1).max(1440).optional().describe('Approximate duration in minutes'),
      source_app: z.string().trim().max(60).optional().describe('Optional source name, e.g. Zoom or Microsoft Teams'),
    }),
  },
  meeting_save_summary: {
    description: 'Save or update the Markdown minutes/summary for a meeting (works when the person asked in this chat).',
    input: z.object({
      id,
      summary: z.string().trim().min(1).max(200_000).describe('Markdown minutes with Summary, Decisions, and Action Items (`- [ ]`)'),
    }),
  },
} as const;

export type MeetingToolName = keyof typeof MEETING_TOOLS;
export const MEETING_TOOL_NAMES = Object.keys(MEETING_TOOLS) as MeetingToolName[];

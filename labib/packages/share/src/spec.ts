/**
 * The bots' share tools on AppuBot's MCP bridge (bridge.ts), registered on a cloud computer alone (`APPUBOT_CLOUD=1`).
 * What a bot may share is decided in the core by its bot id and the person's answer on the card (host.ts); these words
 * only tell the agent how to use them.
 */
import { z } from 'zod';
import { SHARE_LIMITS } from '@appubot/protocol';

export const SHARE_TOOLS = {
  share_page: {
    description:
      `Share a page you showed with show_page as a public link anyone can open in a browser, without Labib (for someone outside it: a client, a colleague, a friend). Use it only when the user asks for a link or to share the page. Pass the page_id that show_page answered. Labib asks the user first on a card that says anyone with the link can open the page; you get the link only if they tap Share, so never promise one before. The link works for ${SHARE_LIMITS.daysDefault} days unless you pass days (1-${SHARE_LIMITS.daysMax}), and the user can revoke it at any time in Settings › Shared pages. The page is served exactly as it was shown (no internet, its pictures built in), so check it has nothing private the user wouldn't want public before you ask. Give the user the link in your reply.`,
    input: z.object({
      page_id: z.string().min(1).max(200).describe('The page_id show_page answered for the page'),
      days: z.number().int().min(1).max(SHARE_LIMITS.daysMax).optional().describe(`How long the link works, in days (${SHARE_LIMITS.daysDefault} if left out)`),
    }),
  },
  list_shared_pages: {
    description: 'The pages you shared as links that still work: their id, title, link, when each expires and how often it was opened. Only yours.',
    input: z.object({}),
  },
  revoke_shared_page: {
    description: 'Stop one of your shared links at once, when the user asks: whoever opens it from then on finds nothing. Pass its id from list_shared_pages.',
    input: z.object({ id: z.string().min(1).max(200).describe('The shared page\'s id (shr_…)') }),
  },
} as const;

export type ShareToolName = keyof typeof SHARE_TOOLS;
export const SHARE_TOOL_NAMES = Object.keys(SHARE_TOOLS) as ShareToolName[];

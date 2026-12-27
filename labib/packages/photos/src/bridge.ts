/**
 * `generate_photo` on AppuBot's MCP bridge (packages/mcp-bridge/src/bridge.ts calls `registerPhotoTool` when the core
 * says the session's agent has it, `APPUBOT_PHOTOS=1`). Nothing is decided here: it is one `agent.photos.make` call.
 */
import type { MethodResult } from '@appubot/protocol';
import type { z } from 'zod';
import { GENERATE_PHOTO, PHOTO_TOOL } from './spec';

export type PhotoCall = (method: 'agent.photos.make', params: Record<string, unknown>) => Promise<unknown>;
type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };

/** what the agent reads once its photos are made */
export function madeWords(r: MethodResult<'agent.photos.make'>): string {
  const n = r.paths.length;
  return [
    `${n === 1 ? 'The photo is' : `${n} photos are`} in the chat now, and saved here:`,
    ...r.paths,
    `Don't send ${n === 1 ? 'it' : 'them'} again. Made with ${r.model}; ${r.included ? `${r.left} left of the photos in the user's Labib plan` : `${r.left} more today within the user's limit`}.`,
    ...(r.missed ? [`The rest couldn't be made: ${r.missed}`] : []),
  ].join('\n');
}

export function registerPhotoTool(
  register: (name: string, def: { description: string; inputSchema: z.ZodRawShape }, run: (args: Record<string, unknown>) => Promise<ToolResult>) => void,
  call: PhotoCall,
): void {
  register(PHOTO_TOOL, { description: GENERATE_PHOTO.description, inputSchema: GENERATE_PHOTO.input.shape }, async (args) => {
    try {
      return { content: [{ type: 'text', text: madeWords(await call('agent.photos.make', GENERATE_PHOTO.input.parse(args)) as MethodResult<'agent.photos.make'>) }] };
    } catch (e) {
      return { content: [{ type: 'text', text: `Error: ${e instanceof Error ? e.message : String(e)}` }], isError: true };
    }
  });
}

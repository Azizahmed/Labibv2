/**
 * Copy to… on the phone (6B): the workspaces a bot can go to on the computer this phone is paired with, and the call that
 * copies it (`bots.copyToWorkspace`, the same core method the computer's window uses). Copying to a cloud computer stays
 * on the computer's window, which alone carries a bundle between computers; the sheet says so in one line.
 */
import type { MethodParams, Workspace } from '@appubot/protocol';

export const PERSONAL_WORKSPACE = 'personal';

/** the other local workspaces on the computer that are open for use: not the current one, an archived one or a team */
export function copyTargets(items: readonly Workspace[] | null | undefined): Workspace[] {
  return (items ?? []).filter((w) => w.kind === 'local' && w.state === 'active' && !w.current);
}

/** a workspace's name as the person reads it (Personal in their language) */
export const workspaceLabel = (w: Pick<Workspace, 'id' | 'name'>, personal: string): string => (w.id === PERSONAL_WORKSPACE ? personal : w.name);

export interface PhoneCopyChoices { routines: boolean; chats: boolean; removeAfter: boolean }
export const PHONE_COPY_DEFAULTS: Readonly<PhoneCopyChoices> = Object.freeze({ routines: false, chats: false, removeAfter: false });

/** the call: the setup, face, memory, skills and files always; routines and chats when picked; "(copy)" when taken */
export function copyParams(c: PhoneCopyChoices, botId: string, workspaceId: string, nameIfTaken: string): MethodParams<'bots.copyToWorkspace'> {
  return { botId, workspaceId, include: { memory: true, skills: true, files: true, routines: c.routines, chats: c.chats }, removeAfter: c.removeAfter, nameIfTaken };
}

/**
 * How a workspace's mark is drawn: its colour as a fill and its pattern as dots on a 3×3 grid (bit 0 the top start
 * corner). The same as the computer's window (`@labib/ui/copyBot` `markPaint`), until 2B's `MARK_COLOURS` and
 * `MARK_PATTERNS` in `@labib/workspaces/marks` are the one source for both.
 */
const PATTERNS: readonly number[] = [
  0b000010000, 0b101000101, 0b111101111, 0b010111010, 0b100010001, 0b001010100,
  0b111000111, 0b101101101, 0b000111000, 0b010010010, 0b110110000, 0b101010101,
];
export function markPaint(m: { colour: number; pattern: number }): { fill: string; dots: boolean[] } {
  const hue = (((m.colour % 12) + 12) % 12) * 30;
  const mask = PATTERNS[(((m.pattern % 12) + 12) % 12)] ?? 0;
  return { fill: `hsl(${hue}, 55%, 46%)`, dots: Array.from({ length: 9 }, (_, i) => ((mask >> i) & 1) === 1) };
}

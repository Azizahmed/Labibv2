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
 * How a workspace's mark is drawn: its colour's fill and ink, and its pattern's dots on a 3×3 grid, from the one
 * source the computer's window draws from too (`@labib/workspaces/marks`).
 */
export { markPaint } from '@labib/workspaces/marks';

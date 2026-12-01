/**
 * Copy to… (BACKLOG §6): the model behind AppuBot's Move dialog in copy mode, pure so it is tested here.
 *
 * - **Destinations** are typed by `kind`:
 *   - `computer`: a computer the dialog reaches, the person's own cloud computer (Labib Cloud) or a team's, carried
 *     with `bots.export` / `bots.import` through the window;
 *   - `workspace` (6B): another local workspace on this computer, each with its mark. One core call
 *     (`bots.copyToWorkspace`) leaves the bundle in that workspace's `pending-imports/`, and it is unpacked when that
 *     workspace next opens, with no network. Team workspaces are cloud computers, so they are `computer`s here.
 * - **What goes:** the setup, face, memory, skills and files always; routines and chats only when picked (chats can
 *   be large). Sign-ins, Vault keys, connected apps and Telegram never go (`STAYS`).
 * - **Remove after copying** turns the copy into a move: the bot is removed here once it is there, and its routines
 *   arrive switched on (a copy's arrive off, so two computers don't both run them).
 * - **A taken name** at the destination becomes "<name> (copy)" (Arabic "<name> (نسخة)"), then "(copy 2)": the window
 *   sends the words in its language as `nameIfTaken`, and the importer, which knows the names there, applies them.
 */
import type { BotExportInclude, MethodParams, Workspace } from '@appubot/protocol';

type T = (key: string, params?: Record<string, string | number>) => string;

/** a computer a bot can live on (as AppuBot's Move dialog names them): this one, the person's cloud computer, a team's */
export type ComputerKey = 'local' | 'cloud' | `cloud:${string}`;

/** one of the computers the window reaches */
export interface ComputerDestination {
  kind: 'computer';
  key: ComputerKey;
  /** a team's cloud computer: the team */
  team?: { id: string; name: string };
}

/** another local workspace on this computer (6B) */
export interface WorkspaceDestination {
  kind: 'workspace';
  workspace: Pick<Workspace, 'id' | 'name' | 'mark'>;
}

/** Where a copy can go: another workspace on this computer, or another computer. */
export type CopyDestination = WorkspaceDestination | ComputerDestination;
export type CopyDestinationKind = CopyDestination['kind'];

/** a destination's id, unique across kinds (the radio's value) */
export function destinationId(d: CopyDestination): string {
  return d.kind === 'workspace' ? `workspace:${d.workspace.id}` : `${d.kind}:${d.key}`;
}

/** Personal's id (2A's registry); its name is shown in the window's language */
export const PERSONAL_WORKSPACE = 'personal';

/**
 * The workspaces a copy can go to: the other local ones on this computer that are open for use (not the current one,
 * not an archived one), in the registry's order. Team workspaces are cloud computers and come as `computer`s.
 */
export function workspaceDestinations(items: readonly Workspace[] | null | undefined): WorkspaceDestination[] {
  return (items ?? [])
    .filter((w) => w.kind === 'local' && w.state === 'active' && !w.current)
    .map((w) => ({ kind: 'workspace', workspace: { id: w.id, name: w.name, mark: w.mark } }));
}

/** a workspace's name as the person reads it (Personal in their language) */
export function workspaceName(w: Pick<Workspace, 'id' | 'name'>, t: T): string {
  return w.id === PERSONAL_WORKSPACE ? t('labib.copyBot.ws.personal') : w.name;
}

/**
 * The computers a copy can go to, from the Move dialog's targets (`moveTargets`: every computer but the one the bot
 * is on) and the person's teams, for their names.
 */
export function computerDestinations(
  targets: readonly { key: ComputerKey; team?: string }[],
  teams?: readonly { team: { id: string; name: string } }[] | null,
): ComputerDestination[] {
  return targets.map((t) => {
    const team = t.team ? teams?.find((x) => x.team.id === t.team)?.team : undefined;
    return { kind: 'computer', key: t.key, ...(t.team ? { team: { id: t.team, name: team?.name ?? t.team } } : {}) };
  });
}

/** a destination as the dialog shows it: its name and a line under it */
export function destinationLabel(d: CopyDestination, t: T): { label: string; hint?: string } {
  if (d.kind === 'workspace') return { label: workspaceName(d.workspace, t), hint: t('labib.copyBot.ws.hint') };
  if (d.key === 'local') return { label: t('labib.copyBot.dest.local') };
  if (d.team) return { label: t('labib.copyBot.dest.team', { team: d.team.name }), hint: t('labib.copyBot.dest.teamHint') };
  return { label: t('labib.copyBot.dest.cloud'), hint: t('labib.copyBot.dest.cloudHint') };
}

/** what the person picks in copy mode */
export interface CopyChoices {
  routines: boolean;
  chats: boolean;
  /** remove it from here once it is there: a move */
  removeAfter: boolean;
}

/** the setup, face, memory, skills and files go; routines, chats and removing it here are off until picked */
export const COPY_DEFAULTS: Readonly<CopyChoices> = Object.freeze({ routines: false, chats: false, removeAfter: false });

/** what always goes, in the order the dialog lists it (string keys `labib.copyBot.part.*`) */
export const ALWAYS_GOES = ['setup', 'face', 'memory', 'skills', 'files'] as const;
/** what can go too, off by default */
export const OPTIONAL_PARTS = ['routines', 'chats'] as const;
/** what never goes and has to be set up again there (string keys `labib.copyBot.stays.*`) */
export const STAYS = ['signIns', 'vault', 'apps', 'telegram'] as const;

/**
 * What stays behind for this destination. Another workspace on this computer shares its agents' sign-ins (the agents'
 * sign-in homes are the person's, not a workspace's: 2A's `agentDir`), so only the Vault, apps and Telegram stay.
 */
export function staysFor(d: CopyDestination | undefined): readonly (typeof STAYS)[number][] {
  return d?.kind === 'workspace' ? STAYS.filter((s) => s !== 'signIns') : STAYS;
}

/** `bots.export`'s `include` for these choices (the setup and face are always in the bundle) */
export function copyInclude(c: CopyChoices): BotExportInclude {
  return { memory: true, skills: true, files: true, routines: c.routines, chats: c.chats };
}

/** `bots.import`'s options for these choices: a copy's routines arrive off; the name to take when its own is taken */
export function copyImport(c: CopyChoices, name: string, t: T): { routines?: false; nameIfTaken: string } {
  return { ...(c.removeAfter ? {} : { routines: false as const }), nameIfTaken: t('labib.copyBot.nameIfTaken', { name }) };
}

/** `bots.copyToWorkspace`'s params for these choices (the same parts and naming as a copy to a computer) */
export function copyToWorkspaceParams(c: CopyChoices, bot: { id: string; name: string }, workspaceId: string, t: T): MethodParams<'bots.copyToWorkspace'> {
  return { botId: bot.id, workspaceId, include: copyInclude(c), removeAfter: c.removeAfter, nameIfTaken: t('labib.copyBot.nameIfTaken', { name: bot.name }) };
}

/**
 * How a workspace's mark is drawn here: its colour as a fill and its pattern as dots on a 3×3 grid (a 9-bit mask, bit 0
 * the top start corner). A stand-in until 2B's `MARK_COLOURS` and `MARK_PATTERNS` in `@labib/workspaces/marks` land;
 * the phone draws the same (labib/mobile/src/core/copyBot.ts).
 */
export const COPY_MARK_PATTERNS: readonly number[] = [
  0b000010000, 0b101000101, 0b111101111, 0b010111010, 0b100010001, 0b001010100,
  0b111000111, 0b101101101, 0b000111000, 0b010010010, 0b110110000, 0b101010101,
];
export function markPaint(m: { colour: number; pattern: number }): { fill: string; dots: boolean[] } {
  const hue = (((m.colour % 12) + 12) % 12) * 30;
  const mask = COPY_MARK_PATTERNS[(((m.pattern % 12) + 12) % 12)] ?? 0;
  return { fill: `hsl(${hue} 55% 46%)`, dots: Array.from({ length: 9 }, (_, i) => ((mask >> i) & 1) === 1) };
}

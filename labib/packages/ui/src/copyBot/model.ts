/**
 * Copy to… (BACKLOG §6): the model behind AppuBot's Move dialog in copy mode, pure so it is tested here.
 *
 * - **Destinations** are typed by `kind`. Today every one is a computer the dialog already reaches: the person's own
 *   cloud computer (Labib Cloud) and their teams' cloud computers, carried with `bots.export` / `bots.import`.
 *   Other workspaces on this computer (6B) join as another `kind`, a copy between two data folders with no network:
 *   add it to `CopyDestination`, give it a label in `destinationLabel` and a path in the dialog's `run`.
 * - **What goes:** the setup, face, memory, skills and files always; routines and chats only when picked (chats can
 *   be large). Sign-ins, Vault keys, connected apps and Telegram never go (`STAYS`).
 * - **Remove after copying** turns the copy into a move: the bot is removed here once it is there, and its routines
 *   arrive switched on (a copy's arrive off, so two computers don't both run them).
 * - **A taken name** at the destination becomes "<name> (copy)" (Arabic "<name> (نسخة)"), then "(copy 2)": the window
 *   sends the words in its language as `nameIfTaken`, and the importer, which knows the names there, applies them.
 */
import type { BotExportInclude } from '@appubot/protocol';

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

/** Where a copy can go. 6B adds `{ kind: 'workspace'; … }` (another workspace on this computer) to this union. */
export type CopyDestination = ComputerDestination;
export type CopyDestinationKind = CopyDestination['kind'];

/** a destination's id, unique across kinds (the radio's value) */
export function destinationId(d: CopyDestination): string {
  return `${d.kind}:${d.key}`;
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

/** `bots.export`'s `include` for these choices (the setup and face are always in the bundle) */
export function copyInclude(c: CopyChoices): BotExportInclude {
  return { memory: true, skills: true, files: true, routines: c.routines, chats: c.chats };
}

/** `bots.import`'s options for these choices: a copy's routines arrive off; the name to take when its own is taken */
export function copyImport(c: CopyChoices, name: string, t: T): { routines?: false; nameIfTaken: string } {
  return { ...(c.removeAfter ? {} : { routines: false as const }), nameIfTaken: t('labib.copyBot.nameIfTaken', { name }) };
}

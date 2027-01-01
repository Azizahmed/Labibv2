/**
 * The roster's folders, shared by the desktop sidebar and the phone: named groupings of bots and groups. A bot or
 * group carries the name of the folder it is filed in (`Bot.folder`, `Group.folder`), and the computer keeps the
 * folders' names in their order (`Settings.rosterFolders`), so a folder stays while empty. Names only members carry
 * (filed on another computer, or by an app from before the list was kept) still show, after the kept ones, by name.
 */
import { FOLDER_NAME_MAX } from '@appubot/protocol';

/** A folder's name as it is kept: one line, at most `FOLDER_NAME_MAX` characters; '' is none. */
export const cleanFolderName = (name: string): string => name.replace(/\s+/g, ' ').trim().slice(0, FOLDER_NAME_MAX).trim();

/** Two names for the same folder: the same letters, whatever their case. */
export const sameFolder = (a: string, b: string): boolean => a.localeCompare(b, undefined, { sensitivity: 'accent' }) === 0;

/** The kept names, cleaned, each once (the first of two that are the same folder), none empty. */
export function keptFolders(names: readonly string[] | undefined): string[] {
  const out: string[] = [];
  for (const raw of names ?? []) {
    const name = cleanFolderName(raw);
    if (name && !out.some((n) => sameFolder(n, name))) out.push(name);
  }
  return out;
}

/** Every folder the roster shows, in order: the kept ones in theirs, then names only members carry, by name. */
export function folderOrder(kept: readonly string[] | undefined, filed: Iterable<string | undefined>): string[] {
  const out = keptFolders(kept);
  const extra: string[] = [];
  for (const raw of filed) {
    const name = raw ? cleanFolderName(raw) : '';
    if (name && !out.some((n) => sameFolder(n, name)) && !extra.some((n) => sameFolder(n, name))) extra.push(name);
  }
  return [...out, ...extra.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true }))];
}

export interface FolderSection<B, G> { name: string; bots: B[]; groups: G[] }

/**
 * The roster's rows sorted into folders: each folder in `order` with the bots and groups filed in it (in their own
 * order), and the rest, in none. A row filed under a name not in `order` stays out of every folder.
 */
export function inFolders<B, G>(
  bots: readonly B[], groups: readonly G[], order: readonly string[],
  folderOf: { bot: (b: B) => string | undefined; group: (g: G) => string | undefined },
): { folders: FolderSection<B, G>[]; bots: B[]; groups: G[] } {
  const at = (name: string | undefined): number => (name ? order.findIndex((n) => sameFolder(n, cleanFolderName(name))) : -1);
  const folders = order.map((name): FolderSection<B, G> => ({ name, bots: [], groups: [] }));
  const loose: { bots: B[]; groups: G[] } = { bots: [], groups: [] };
  for (const b of bots) { const i = at(folderOf.bot(b)); (i < 0 ? loose.bots : folders[i]!.bots).push(b); }
  for (const g of groups) { const i = at(folderOf.group(g)); (i < 0 ? loose.groups : folders[i]!.groups).push(g); }
  return { folders, ...loose };
}

/** The folders' order with the one at `from` moved to slot `to` (before the folder at `to`; the length is the end). */
export function moveFolder(order: readonly string[], from: number, to: number): string[] {
  const out = [...order];
  const [name] = out.splice(from, 1);
  if (name === undefined) return out;
  out.splice(to > from ? to - 1 : to, 0, name);
  return out;
}

// LABIB: a team's members are filed in a section of the team's name; the team's own room is filed nowhere

/** What to file for a team: the kept list as it becomes (absent: it stays), and the rows that go in `name`. */
export interface TeamFiling { folders?: string[]; name: string; bots: string[]; groups: string[] }

interface Team { name: string; botIds: readonly string[] }
interface Filed { id: string; rosterFolder?: string }

/** `Settings.rosterFolders` holds no more: a longer list is dropped whole when it is read */
const KEPT_MAX = 200;

/** A new team: its members go in the section of its name, made at the end when there is none. */
export function newTeamFiling(kept: readonly string[] | undefined, team: Team): TeamFiling | null {
  const wanted = cleanFolderName(team.name);
  if (!wanted) return null;
  const list = keptFolders(kept);
  const have = list.find((n) => sameFolder(n, wanted));
  if (have) return { name: have, bots: [...team.botIds], groups: [] };
  if (list.length >= KEPT_MAX) return null;
  return { folders: [...list, wanted], name: wanted, bots: [...team.botIds], groups: [] };
}

/**
 * A team that changed, while the section of its old name is still kept: members added to it go in that section, and a
 * new name takes the section along with everything in it. Where a section of the new name already shows, the members go
 * in that one, and the old one goes once nothing is left in it. Nobody moves when a member leaves.
 */
export function changedTeamFiling(kept: readonly string[] | undefined, prev: Team, next: Team, rows: { bots: readonly Filed[]; groups: readonly Filed[] }): TeamFiling | null {
  const list = keptFolders(kept);
  const was = cleanFolderName(prev.name);
  const at = list.findIndex((n) => sameFolder(n, was));
  if (at < 0) return null;
  const old = list[at]!;
  const now = cleanFolderName(next.name);
  const added = next.botIds.filter((id) => !prev.botIds.includes(id));
  if (!now || now === was) return added.length ? { name: old, bots: added, groups: [] } : null;
  const inOld = (r: Filed): boolean => !!r.rosterFolder && sameFolder(cleanFolderName(r.rosterFolder), old);
  const taken = sameFolder(now, old) ? undefined : folderOrder(list, [...rows.bots, ...rows.groups].map((r) => r.rosterFolder)).find((n) => sameFolder(n, now));
  if (!taken) {
    const bots = [...new Set([...rows.bots.filter(inOld).map((b) => b.id), ...added])];
    return { folders: list.map((n, i) => (i === at ? now : n)), name: now, bots, groups: rows.groups.filter(inOld).map((g) => g.id) };
  }
  const left = rows.groups.some(inOld) || rows.bots.some((b) => inOld(b) && !next.botIds.includes(b.id));
  const folders = left ? list : list.filter((_, i) => i !== at);
  if (!folders.some((n) => sameFolder(n, taken)) && folders.length < KEPT_MAX) folders.push(taken);
  return { folders, name: taken, bots: [...next.botIds], groups: [] };
}

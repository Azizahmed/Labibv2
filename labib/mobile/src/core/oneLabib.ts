/**
 * One Labib on the phone (docs/SYNC-PLAN.md). A person's own computer and their cloud computer hold the same Labib, so
 * the phone shows them as one, and talks to whichever answers: the person's computer while it runs, the cloud computer
 * while it is off. The two are known to be the same by the id each names (`sync.status`'s `labib`); a computer that names
 * none, or a team's, is an entry of its own, as before.
 *
 * Pure: platform/app.ts asks the computers and makes the moves.
 */
import type { SyncStatus } from '@appubot/protocol';
import { activeComputer, type Computer, type ComputersFile } from './computers';
import type { MessageKey } from './i18n';
import { cloudAddress } from './route';

export type Runs = NonNullable<SyncStatus['runs']>;

/** what the list shows as one: a computer, or the copies of one Labib */
export interface Entry {
  id: string;
  computers: Computer[];
  /** it is one Labib on several computers */
  one: boolean;
}

export const isCloudCopy = (c: Computer): boolean => !!cloudAddress(c);

/** The other paired computers that hold the same Labib as this one. */
export function otherCopies(file: ComputersFile, c: Computer | null): Computer[] {
  return c?.labib ? file.computers.filter((x) => x.id !== c.id && x.labib === c.labib) : [];
}

/** The list, in the order the computers were paired; copies of one Labib stand where the first of them does, the person's own computer first. */
export function entriesOf(file: ComputersFile): Entry[] {
  const out: Entry[] = [];
  for (const c of file.computers) {
    if (out.some((e) => e.computers.includes(c))) continue;
    const copies = [c, ...otherCopies(file, c)];
    out.push({ id: c.id, one: copies.length > 1, computers: copies.sort((a, b) => Number(isCloudCopy(a)) - Number(isCloudCopy(b))) });
  }
  return out;
}

export const entryOf = (file: ComputersFile, id: string | null | undefined): Entry | undefined => entriesOf(file).find((e) => e.computers.some((c) => c.id === id));

/** The name of what is on screen: `labib` (Labib, in the person's language) for one Labib, else the computer's own. */
export function shownName(file: ComputersFile, labib: string): string {
  const c = activeComputer(file);
  return c ? (entryOf(file, c.id)?.one ? labib : c.name) : '';
}

/** The computer to say things of when nothing answers (is it on, is it awake): the person's own. */
export const ownName = (file: ComputersFile): string => entryOf(file, activeComputer(file)?.id)?.computers[0]?.name ?? '';

/** The person has a cloud computer: the one on screen is one, or holds the same Labib as one (paired with this phone or not). */
export const hasCloud = (c: Computer | null): boolean => !!c && (isCloudCopy(c) || !!c.labib);

/** Where Labib runs now, in words; none while it isn't known. */
export const runsLine = (runs: Runs | null | undefined): { key: MessageKey; params: { name: string } } | undefined =>
  (runs ? { key: runs.where === 'cloud' ? 'one.cloud' : runs.name ? 'one.on' : 'one.other', params: { name: runs.name ?? '' } } : undefined);

/**
 * The computer on screen can't be reached: the cloud computer with the same Labib, if this phone is paired with it. Not
 * when that computer is the home (or another computer is): the cloud runs nothing of it then (core/home.ts).
 */
export function standIn(file: ComputersFile, from: string): Computer | undefined {
  const c = file.computers.find((x) => x.id === from);
  return c && !isCloudCopy(c) && c.home !== 'here' && c.home !== 'other' ? otherCopies(file, c).find(isCloudCopy) : undefined;
}

/** On the cloud computer: the person's own computer to go back to, once it runs this Labib again (`runs`) or the cloud doesn't answer (null). */
export function homeOf(file: ComputersFile, from: string, runs: Runs | null | undefined): Computer | undefined {
  const c = file.computers.find((x) => x.id === from);
  if (!c || !isCloudCopy(c) || (runs && runs.where !== 'computer')) return undefined;
  const own = otherCopies(file, c).filter((x) => !isCloudCopy(x));
  return own.find((x) => x.name === runs?.name) ?? own[0];
}

/** What a computer said of the Labib it holds, kept with it; the same file when nothing changed. */
export function noteLabib(file: ComputersFile, id: string, labib: string | undefined): ComputersFile {
  const c = file.computers.find((x) => x.id === id);
  if (!c || c.labib === labib) return file;
  return { ...file, computers: file.computers.map((x) => {
    if (x.id !== id) return x;
    const { labib: _was, ...rest } = x;
    return labib ? { ...rest, labib } : rest;
  }) };
}

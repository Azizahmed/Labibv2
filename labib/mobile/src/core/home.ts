/**
 * Where Labib works, on the phone (docs/HOME-DESIGN.md): in the cloud while the person subscribes, on their computer
 * otherwise. The phone always uses the place that works, and where it can't, says so in one line with the one thing to
 * do. An account without a home has no mark on its computers, and everything here then says nothing.
 *
 * Pure: platform/app.ts asks the computers and makes the moves; ui/HomeNote.tsx draws the line.
 */
import { CLOUD_ENDED_KEEP_DAYS } from '@appubot/chat-core';
import type { SyncStatus } from '@appubot/protocol';
import type { Computer, ComputersFile } from './computers';
import type { MessageKey, Params } from './i18n';
import { isCloudCopy, otherCopies, type Runs } from './oneLabib';

export type Move = NonNullable<SyncStatus['move']>;

/**
 * Getting the cloud computer paired by itself, through the person's own computer: `asking` now; `manual`: that computer
 * can't do it, so the person scans its code; `signin`: it isn't signed in; `full`: no room here for one more computer;
 * `failed`: it didn't work this time.
 */
export type Linking = 'none' | 'asking' | 'manual' | 'signin' | 'full' | 'failed';

const byId = (file: ComputersFile, id: string): Computer | undefined => file.computers.find((c) => c.id === id);
const withCopies = (file: ComputersFile, c: Computer): Computer[] => [c, ...otherCopies(file, c)];

function change(file: ComputersFile, ids: string[], f: (c: Computer) => Computer): ComputersFile {
  return { ...file, computers: file.computers.map((c) => (ids.includes(c.id) ? f(c) : c)) };
}

/** The plan that pays for this Labib's cloud ended or is on hold (with the date the cloud keeps it to, when known). */
export function endedOf(file: ComputersFile, id: string): { until?: number } | undefined {
  const c = byId(file, id);
  const ended = c && withCopies(file, c).find((x) => x.ended);
  return ended ? (ended.until ? { until: ended.until } : {}) : undefined;
}

/** What was heard of the plan, kept with every copy: the cloud computer is stopped soon after, and can't say it again. */
export function noteEnded(file: ComputersFile, id: string, ended: boolean, until?: number): ComputersFile {
  const c = byId(file, id);
  if (!c) return file;
  const all = withCopies(file, c);
  const date = ended ? (until ?? endedOf(file, id)?.until) : undefined;
  if (all.every((x) => !!x.ended === ended && x.until === date)) return file;
  return change(file, all.map((x) => x.id), ({ ended: _e, until: _u, ...rest }) => ({ ...rest, ...(ended ? { ended: true } : {}), ...(date ? { until: date } : {}) }));
}

/** What a person's own computer said of the home (`sync.status`), kept with it: it is needed most while that computer is off. */
export function noteHome(file: ComputersFile, id: string, home: SyncStatus['home']): ComputersFile {
  const c = byId(file, id);
  if (!c || isCloudCopy(c)) return file;
  // the home computer holding still for a move says `here: false` and names nobody: it is the home all the same
  if (c.home === 'here' && home?.where === 'computer' && !home.here && !home.name) return file;
  const mark = !home ? undefined : home.here ? 'here' : home.where === 'cloud' ? 'cloud' : 'other';
  const name = mark === 'other' ? home!.name : undefined;
  if (c.home === mark && c.homeName === name) return file;
  const next = change(file, [id], ({ home: _h, homeName: _n, ...rest }) => ({ ...rest, ...(mark ? { home: mark } : {}), ...(name ? { homeName: name } : {}) }));
  // to the cloud again after it was on the computer: the plan is paid again
  return mark === 'cloud' && c.home === 'here' ? noteEnded(next, id, false) : next;
}

/** On the person's own computer with the home in the cloud: the cloud copy to use instead, when this phone has it. */
export function cloudToUse(file: ComputersFile, from: string, move?: Move | null): Computer | undefined {
  const c = byId(file, from);
  if (!c || c.home !== 'cloud' || move || endedOf(file, from)) return undefined;
  return otherCopies(file, c).find(isCloudCopy);
}

/** The home is in the cloud and this phone isn't paired with it yet. */
export function needsCloudPairing(file: ComputersFile, from: string, move?: Move | null): boolean {
  const c = byId(file, from);
  return !!c && c.home === 'cloud' && !move && !endedOf(file, from) && !otherCopies(file, c).some(isCloudCopy);
}

/** The home is another of the person's computers: that one, when this phone has it. */
export function otherHomeCopy(file: ComputersFile, from: string): Computer | undefined {
  const c = byId(file, from);
  if (!c || c.home !== 'other' || !c.homeName) return undefined;
  return otherCopies(file, c).find((x) => !isCloudCopy(x) && x.name === c.homeName);
}

export interface HomeFacts {
  file: ComputersFile;
  /** the computer on screen */
  id: string;
  /** a date as the person reads it */
  day(ts: number): string;
  move?: Move | null;
  /** when the computer on screen last swapped changes: the date of its daily copy */
  copyAt?: number | null;
  /** what a cloud computer on screen says runs now */
  runs?: Runs | null;
  /** the computer on screen was looked for in full and didn't answer */
  unreached?: boolean;
  /** the cloud computer didn't answer a moment ago */
  cloudAway?: boolean;
  linking?: Linking;
}

export interface HomeNote {
  key: MessageKey;
  params?: Params;
  /** one quiet line rather than a card */
  quiet?: boolean;
  /** nothing can be started from here: no box to write in */
  blocks: boolean;
  busy?: boolean;
  /** offers to scan a computer's pairing code */
  scan?: boolean;
  /** offers to try again */
  retry?: boolean;
}

export function homeNote(f: HomeFacts): HomeNote | null {
  const c = byId(f.file, f.id);
  if (!c) return null;
  const cloud = isCloudCopy(c);
  const own = withCopies(f.file, c).find((x) => !isCloudCopy(x));
  const ended = endedOf(f.file, c.id);
  const move = f.move && f.move.step !== 'ask' ? f.move : undefined;
  const free = (of: Computer): HomeNote => ({ key: 'home.free', params: { name: of.name }, blocks: true, retry: true });
  const over = (kind: 'own' | 'phone'): HomeNote => (ended?.until
    ? { key: `home.ended.${kind}`, params: { date: f.day(ended.until) }, blocks: true }
    : { key: `home.ended.${kind}.days`, params: { days: CLOUD_ENDED_KEEP_DAYS }, blocks: true });

  if (cloud) {
    // the home is back on the computer: the cloud runs nothing of it
    if (own?.home === 'here' && (ended || f.unreached || (f.runs && f.runs.where !== 'cloud'))) return free(own);
    return ended ? over(own ? 'own' : 'phone') : null;
  }

  if (move) {
    // the cloud has it until the move back is done: this computer starts nothing yet
    const blocks = move.to === 'computer' && c.home === 'cloud';
    if (move.step === 'room') return { key: `home.move.${move.to}.room`, quiet: true, blocks };
    if (ended && move.to === 'computer') return { key: 'home.ended.moving', quiet: true, blocks };
    return move.part === undefined
      ? { key: `home.move.${move.to}`, quiet: true, blocks }
      : { key: `home.move.${move.to}.part`, params: { percent: Math.round(move.part * 100) }, quiet: true, blocks };
  }

  if (c.home === 'here') return f.unreached ? free(c) : null;
  if (c.home === 'other') {
    return c.homeName ? { key: 'home.other', params: { name: c.homeName }, blocks: true, scan: true } : { key: 'home.other.unnamed', blocks: true, scan: true };
  }
  if (c.home !== 'cloud') return null;
  if (ended) return over('own');

  if (otherCopies(f.file, c).some(isCloudCopy)) {
    if (!f.cloudAway) return { key: 'home.connecting', blocks: true, busy: true };
    return f.copyAt ? { key: 'home.away.copy', params: { date: f.day(f.copyAt) }, blocks: true, retry: true } : { key: 'home.away', blocks: true, retry: true };
  }
  switch (f.linking) {
    case 'asking': return { key: 'home.connecting', blocks: true, busy: true };
    case 'signin': return { key: 'home.cloud.signin', blocks: true, scan: true, retry: true };
    case 'full': return { key: 'home.cloud.full', blocks: true, retry: true };
    case 'failed': return { key: 'home.cloud', blocks: true, scan: true, retry: true };
    default: return { key: 'home.cloud', blocks: true, scan: true };
  }
}

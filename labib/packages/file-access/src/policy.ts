/**
 * Which folders an agent may use on the person's own computer (the owner's decision, 2026-12-07): its own folder, its
 * working folder, and the folders the person allows in Settings › Agent capabilities › Folders, for every agent or for
 * one. Nothing asks again: a path outside them is refused, with a line the agent passes on to the person.
 *
 * The private places are the folders people keep their own files in (`/home`, `/root`, `/media`, `/mnt`, `/run/media`
 * and the home folder itself, wherever it is). Inside them only the allowed folders exist for an agent, plus what its
 * program needs to run (its own settings and sign-in under the home folder, the programs on its PATH). The system's
 * folders outside them (`/usr`, `/etc`, `/opt`, `/tmp`) stay as they are: the person's files aren't there, and
 * agents need them to work.
 */
import { existsSync, realpathSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, normalize, relative, sep } from 'node:path';

/** One allowed folder (`Settings.fileAccess.folders`): for every agent, or only for the agents in `botIds`. */
export interface FolderRule { path: string; botIds?: string[] }

/** What a refused agent says to the person, in their language. */
export const REFUSAL = {
  en: 'I can’t open that folder. You can allow it in Settings.',
  ar: 'لا أستطيع فتح هذا المجلد. يمكنك السماح به من الإعدادات.',
} as const;

/**
 * The answer an agent gets for a path it may not use (a tool's error): what happened, and the line to pass on, in
 * the person's language.
 */
export function refusalMessage(path: string): string {
  return `Refused: ${path} is outside the folders you may use on this computer. Tell the person, in their language: "${REFUSAL.en}" (in Arabic: «${REFUSAL.ar}»). Don't try another way to reach it.`;
}

/** The error a core check throws (`code` for an RPC refusal). */
export class FolderRefused extends Error {
  readonly code = 'forbidden';
  constructor(readonly path: string) { super(refusalMessage(path)); }
}

export interface FolderPolicy {
  /** the private places: hidden from the agent except what is kept below */
  hidden: string[];
  /** the person's folders the agent may read and change (its own folder, its working folder, the allowed ones) */
  folders: string[];
  /** its program's own folders it reads and writes (settings, sign-in, caches, scratch) */
  tools: string[];
  /** what it only reads (the programs it runs) */
  readOnly: string[];
}

/** The folders the person allowed for `botId`: every agent's, then its own (`Settings.fileAccess.folders`). */
export function allowedFoldersFor(rules: readonly FolderRule[] | undefined, botId: string): string[] {
  const out: string[] = [];
  for (const r of rules ?? []) {
    if (!r.path || !isAbsolute(r.path)) continue;
    if (r.botIds?.length && !r.botIds.includes(botId)) continue;
    out.push(normalize(r.path));
  }
  return unique(out);
}

/** `child` is `root` or inside it (lexically: both absolute and normalized). */
export function inside(child: string, root: string): boolean {
  const rel = relative(root, child);
  return rel === '' || (!!rel && !rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel));
}

export const insideAny = (p: string, roots: readonly string[]): boolean => roots.some((r) => inside(p, r));

/**
 * `p` with every symlink in it resolved: the real path of its longest part that exists, then the rest as written (a
 * file about to be made). A link inside an allowed folder that points out of it is judged by where it points.
 */
export function realPath(p: string): string {
  let head = normalize(p);
  const rest: string[] = [];
  for (;;) {
    try { return rest.length ? join(realpathSync.native(head), ...rest) : realpathSync.native(head); } catch { /* not there yet */ }
    const up = dirname(head);
    if (up === head) return normalize(p);
    rest.unshift(basename(head));
    head = up;
  }
}

/** a path and, when a link makes it another, its real one */
const both = (p: string): string[] => unique([normalize(p), realPath(p)]);

/** The private places on this computer (see the top of the file), with `homes`: the home folders an agent may see as its own. */
export function privatePlaces(homes: readonly string[] = [homedir()], exists: (p: string) => boolean = existsSync): string[] {
  const roots = ['/home', '/root', '/media', '/mnt', '/run/media', '/var/home'].filter(exists).flatMap(both);
  for (const h of homes) if (h && isAbsolute(h) && exists(h)) roots.push(...both(h));
  // a place inside another is already hidden with it
  const sorted = unique(roots).sort((a, b) => a.length - b.length);
  return sorted.filter((r, i) => !sorted.slice(0, i).some((o) => inside(r, o)));
}

/**
 * Whether the agent may read (`write` false) or change `path`. Outside the private places everything reads; inside
 * them only what the policy keeps. Changes go only to the person's folders and the agent's own (`tools`), wherever
 * they are: elsewhere the system's own permissions decide.
 */
export function allows(policy: FolderPolicy, path: string, write: boolean): boolean {
  if (!isAbsolute(path)) return false;
  const p = realPath(path);
  const kept = write ? [...policy.folders, ...policy.tools] : [...policy.folders, ...policy.tools, ...policy.readOnly];
  if (insideAny(p, kept.flatMap(both))) return true;
  return !insideAny(p, policy.hidden);
}

/**
 * Whether `path` is in the person's folders for the agent (its own folder, its working folder, the chat's, the ones
 * allowed for it), a link judged by where it points: what Accept edits lets an agent change without asking. Its
 * program's own folders and anywhere else don't count.
 */
export function inPersonFolders(policy: Pick<FolderPolicy, 'folders'>, path: string): boolean {
  return isAbsolute(path) && insideAny(realPath(path), policy.folders.flatMap(both));
}

/**
 * Whether a file an agent hands the core (to send, hear or put in a page) is one it may give: inside the person's
 * folders for it, or a temp folder outside the private places. Its program's own folders don't count: nobody sends those.
 */
export function mayHandOver(policy: Pick<FolderPolicy, 'folders' | 'hidden'>, path: string): boolean {
  if (!isAbsolute(path)) return false;
  const p = realPath(path);
  if (insideAny(p, policy.folders.flatMap(both))) return true;
  // a home folder may itself be in the temp folder (a test's): it stays private there
  const temps = process.platform === 'win32' ? [tmpdir()] : ['/tmp', '/private/tmp', tmpdir()];
  return insideAny(p, temps.flatMap(both)) && !insideAny(p, policy.hidden);
}

export function unique<T>(xs: readonly T[]): T[] { return [...new Set(xs)]; }

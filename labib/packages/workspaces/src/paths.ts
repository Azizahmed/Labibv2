/**
 * Where each workspace's data is. Personal is today's data, exactly where it is (Electron's `userData`, or
 * `APPUBOT_DATA_DIR`; `~/Labib`, or `APPUBOT_BOTS_ROOT`). Another workspace keeps its data in
 * `<Personal's dataDir>/workspaces/<id>/` and its bots in `Labib Workspaces/<folder>/` beside Personal's bots folder
 * (`~/Labib Workspaces/<name>/`), so `~/Labib` stays exactly as it was.
 *
 * Shared by every workspace, Personal included:
 * - `systemDir` is Personal's dataDir: the computer's own state (paired devices, Connect, the cloud state, the version
 *   policy), so a phone paired to this computer stays paired whichever workspace is open;
 * - `agentDir` is Personal's: the agents' programs, sign-in homes and speech models are the person's, not a workspace's
 *   (BACKLOG §2 decision 12: in a local workspace the person's accounts follow them), and aren't downloaded twice;
 * - `logsDir`: one log for the computer.
 */
import { existsSync, rmSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { PERSONAL_ID, validId, type WorkspaceItem } from './registry';

/** the parts of the core's `CorePaths` a workspace changes (the rest are carried over as they are) */
export interface PathsLike {
  dataDir: string;
  botsRoot: string;
  filesDir: string;
  logsDir: string;
  systemDir?: string;
  agentDir?: string;
}

export const REGISTRY_FILE = 'workspaces.json';
export const WORKSPACES_DIR = 'workspaces';
export const WORKSPACES_BOTS_DIR = 'Labib Workspaces';

/** `<Personal's dataDir>/workspaces.json` */
export const registryFile = (personal: Pick<PathsLike, 'dataDir'>): string => join(personal.dataDir, REGISTRY_FILE);
/** where the other workspaces' data folders are */
export const workspacesDataRoot = (personal: Pick<PathsLike, 'dataDir'>): string => join(personal.dataDir, WORKSPACES_DIR);
/** where the other workspaces' bots folders are: beside Personal's (`~/Labib Workspaces`) */
export const workspacesBotsRoot = (personal: Pick<PathsLike, 'botsRoot'>): string => join(dirname(personal.botsRoot), WORKSPACES_BOTS_DIR);

/** the computer's own folder (Personal's dataDir, or the systemDir it was given) */
export const systemDirOfPersonal = (personal: PathsLike): string => personal.systemDir ?? personal.dataDir;

/** The core's paths for a workspace, from Personal's. */
export function pathsFor<P extends PathsLike>(personal: P, item: Pick<WorkspaceItem, 'id' | 'folder'>): P {
  const systemDir = systemDirOfPersonal(personal);
  if (item.id === PERSONAL_ID) return { ...personal, systemDir };
  if (!validId(item.id) || !item.folder) throw new Error(`workspace ${item.id} has no folders`);
  const dataDir = join(workspacesDataRoot(personal), item.id);
  return {
    ...personal,
    dataDir,
    filesDir: join(dataDir, 'files'),
    botsRoot: join(workspacesBotsRoot(personal), item.folder),
    systemDir,
    agentDir: personal.agentDir ?? personal.dataDir,
  };
}

const UNSAFE = /[\\/:*?"<>|\u0000-\u001f\u007f]/g;

/**
 * The bots folder's name for a workspace called `name`: its name, with what a file system refuses replaced, and a
 * number after it when another workspace (or anything already on disk) has that name.
 */
export function folderName(name: string, taken: (candidate: string) => boolean): string {
  const base = name.replace(UNSAFE, '-').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').replace(/[. ]+$/, '').slice(0, 60).trim() || 'Workspace';
  if (!taken(base)) return base;
  for (let n = 2; n < 1000; n++) if (!taken(`${base} ${n}`)) return `${base} ${n}`;
  return `${base} ${Date.now()}`;
}

/** `child` is strictly inside `parent` */
function inside(child: string, parent: string): boolean {
  const r = relative(parent, child);
  return !!r && !r.startsWith('..') && !r.startsWith(sep) && r !== '.';
}

/**
 * Deletes a workspace's data folder and its bots folder, and nothing else: never Personal's, never anything outside
 * `workspaces/` and `Labib Workspaces/` (a bot's own working folder elsewhere stays). Returns what it removed.
 */
export function removeWorkspaceFolders(personal: PathsLike, item: Pick<WorkspaceItem, 'id' | 'folder' | 'kind'>): string[] {
  if (item.id === PERSONAL_ID || !validId(item.id)) throw new Error('Personal’s folders are never removed');
  if (item.kind !== 'local' || !item.folder) return [];
  const p = pathsFor(personal, item);
  const gone: string[] = [];
  for (const [dir, root] of [[p.dataDir, workspacesDataRoot(personal)], [p.botsRoot, workspacesBotsRoot(personal)]] as const) {
    if (!inside(dir, root) || dir === personal.dataDir || dir === personal.botsRoot) throw new Error(`refusing to remove ${dir}`);
    if (!existsSync(dir)) continue;
    rmSync(dir, { recursive: true, force: true });
    gone.push(dir);
  }
  return gone;
}

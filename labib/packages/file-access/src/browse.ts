/**
 * The folders of this computer, for the person to choose one from another screen (the New agent page on a cloud computer,
 * where the system's own folder window can't look). Names of folders only, never files, and only inside the home folder:
 * a hidden folder or a link isn't listed, and a path that leads out of home is refused.
 */
import { readdir, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { FolderRefused, inside } from './policy';

export const BROWSE_MAX = 500;

export interface FolderListing {
  path: string;
  /** the folder it is in; absent at the home folder, where browsing stops */
  parent?: string;
  folders: { name: string; path: string }[];
  /** there are more than `BROWSE_MAX` */
  more?: true;
}

/** The folders in `path` (the home folder when absent). Throws `FolderRefused` outside home, and the system's error for a folder that isn't there. */
export async function browseFolders(home: string, path?: string): Promise<FolderListing> {
  const root = await realpath(home);
  if (path !== undefined && !isAbsolute(path)) throw new FolderRefused(path);
  const at = path === undefined ? root : await realpath(path);
  if (!inside(at, root)) throw new FolderRefused(path ?? at);
  const all = (await readdir(at, { withFileTypes: true }))
    .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  return {
    path: at,
    ...(at === root ? {} : { parent: dirname(at) }),
    folders: all.slice(0, BROWSE_MAX).map((name) => ({ name, path: join(at, name) })),
    ...(all.length > BROWSE_MAX ? { more: true as const } : {}),
  };
}

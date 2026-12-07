/**
 * Whether an agent may open a folder on this computer, read from the rules the person set in Settings › Agent
 * capabilities › Folders (`Settings.fileAccess.folders`, the same rules the core enforces: labib/packages/file-access),
 * and the Downloads folder the "Tidy my Downloads" starter needs (wave 3, #3c). Pure, so the window asks before it sends
 * a starter that would only be refused, and offers to allow the folder instead.
 */
import type { FolderRule } from '@appubot/protocol';

/** the person's Downloads folder on this computer */
export function downloadsFolder(homeDir: string, platform: string): string {
  const sep = platform === 'win32' ? '\\' : '/';
  return `${homeDir.replace(/[\\/]+$/, '')}${sep}Downloads`;
}

/** a path compared as the system compares it: no trailing separator; Windows' either way round and in any case */
const same = (p: string, win: boolean): string => {
  const x = win ? p.replace(/\//g, '\\').toLowerCase() : p;
  return x.replace(/[\\/]+$/, '') || x.slice(0, 1);
};

/** whether `path` is a folder the person allowed for `botId` (for every agent, or for it), or inside one */
export function folderAllowedFor(rules: readonly FolderRule[], path: string, botId: string, platform: string): boolean {
  const win = platform === 'win32';
  const sep = win ? '\\' : '/';
  const target = same(path, win);
  return rules.some((r) => {
    if (r.botIds?.length && !r.botIds.includes(botId)) return false;
    const root = same(r.path, win);
    return target === root || target.startsWith(root.endsWith(sep) ? root : `${root}${sep}`);
  });
}

/** Settings › Folders opened with a folder ready to add (`ui.openSettings('folders', allowFolderTarget(path))`) */
const ALLOW = 'allow-folder:';
export const allowFolderTarget = (path: string): string => `${ALLOW}${path}`;
/** the folder a Settings target has ready to add, if any */
export const folderToAllow = (target: string | null | undefined): string | null => (target?.startsWith(ALLOW) ? target.slice(ALLOW.length) : null);

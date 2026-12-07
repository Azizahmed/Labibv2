// LABIB: the whole file is Labib's (wave 3, #3c). A starter that works in the person's Downloads ("Tidy my Downloads"
// at the end of setup, "Tidy up my Downloads folder" under a reply) checks the folders first: on this computer an agent
// opens only its own folders and the ones allowed in Settings › Agent capabilities › Folders. While Downloads isn't
// allowed for the agent, the starter opens that page with Downloads ready to add; one tap on Allow adds it, Settings
// goes back to where the person was, and the starter is sent as if it had been sent at first.
import { allowFolderTarget, downloadsFolder, folderAllowedFor } from '@labib/ui/folders';
import { sendMessage } from '../../../lib/actions';
import { activeComputer } from '../../../lib/gateway';
import { getState, ui, useStore, type AppState } from '../../../lib/store';
import { useCloudLink } from '../../cloud/cloudClient';

type Facts = Pick<AppState, 'settings' | 'system'>;

/** this computer's Downloads, when Labib keeps agents out of it (null: nothing to check) */
export function downloadsToAllow(s: Facts, botId: string, computer: string): string | null {
  // a cloud computer keeps each agent to its own space its own way; an older computer has no folder rules
  if (computer !== 'local') return null;
  const rules = s.settings?.fileAccess?.folders;
  const sys = s.system;
  if (!rules || !sys?.homeDir) return null;
  const path = downloadsFolder(sys.homeDir, sys.platform);
  return folderAllowedFor(rules, path, botId, sys.platform) ? null : path;
}

/** the Downloads folder still to allow for `botId`, kept current */
export function useDownloadsToAllow(botId: string | undefined): string | null {
  const computer = useCloudLink((c) => c.computer);
  return useStore((s) => (botId ? downloadsToAllow(s, botId, computer) : null));
}

interface Starter { botId: string; threadId: string | null; prompt: string; path: string }
let waiting: Starter | null = null;

/** the starter waiting on its folder (Settings › Folders names its agent) */
export const waitingStarter = (): Starter | null => waiting;

/**
 * Sends `prompt` to the agent, or, while Downloads isn't allowed for it here, opens Settings › Folders with Downloads
 * ready to add and keeps the starter until it is. True when it was sent now.
 */
export async function runDownloadsStarter(botId: string, threadId: string | null, prompt: string): Promise<boolean> {
  const path = downloadsToAllow(getState(), botId, activeComputer());
  if (path) {
    waiting = { botId, threadId, prompt, path };
    ui.openSettings('folders', allowFolderTarget(path));
    return false;
  }
  return !!(await sendMessage(botId, threadId, prompt));
}

/** Allow added the folder: back from Settings, and the starter goes to its agent */
export function carryOnStarter(path: string): void {
  const s = waiting;
  if (!s || s.path !== path) return;
  waiting = null;
  ui.closeSettings();
  if (!s.threadId) ui.selectBot(s.botId);
  void sendMessage(s.botId, s.threadId, s.prompt);
}

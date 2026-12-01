/**
 * The desktop app's side of workspaces, reached through `@labib/wiring/main` from two `// LABIB:` lines in
 * apps/desktop/src/main/index.ts:
 * - `workspacePaths(personal)` in `resolvePaths()`: the paths of the workspace the computer was last on (Personal's
 *   when the registry has nothing else), with the shared `systemDir` and `agentDir`;
 * - `workspaceCore(createCore, deps)` instead of `createCore(deps)`: the stand-in core the rest of main holds, and the
 *   in-process switch behind it. After a switch the window gets the new owner token (`keepOutOfBrowser`) and reloads.
 *
 * Electron is imported only when a switch runs, never with this module: the core's tests import the wiring under Node.
 */
import { writeFileSync } from 'node:fs';
import type { Core } from '../../../../apps/desktop/src/main/core/app';
import type { CoreDeps, CorePaths } from '../../../../apps/desktop/src/main/core/context';
import { officeWorkspacesOf, type OfficeWorkspacesView } from './office';
import { pathsFor, registryFile } from './paths';
import { PERSONAL_ID, Registry } from './registry';
import { WorkspaceSwitcher, type SwitchInfo } from './switcher';

let personalPaths: CorePaths | null = null;
let registry: Registry | null = null;
let switcher: WorkspaceSwitcher | null = null;

function registryOf(personal: CorePaths): Registry {
  if (!registry || registry.file !== registryFile(personal)) registry = new Registry(registryFile(personal));
  return registry;
}

/** The paths of the workspace to start in, from Personal's (what `resolvePaths()` worked out). */
export function workspacePaths(personal: CorePaths): CorePaths {
  personalPaths = personal;
  try {
    const reg = registryOf(personal);
    const item = reg.get(reg.current);
    // only an active local workspace opens here; anything else (archived, a team's, gone) opens Personal
    if (item && item.id !== PERSONAL_ID && item.kind === 'local' && item.state === 'active' && item.folder) return pathsFor(personal, item);
    if (reg.current !== PERSONAL_ID) reg.setCurrent(PERSONAL_ID);
  } catch { /* an unreadable registry: Personal, as before workspaces */ }
  return pathsFor(personal, { id: PERSONAL_ID });
}

/** `createCore(deps)`, behind the stand-in that follows each switch. */
export function workspaceCore(make: (deps: CoreDeps) => Core, deps: CoreDeps): Core {
  const personal = personalPaths ?? deps.paths;
  switcher = new WorkspaceSwitcher({ personal, registry: registryOf(personal), make, deps, afterSwitch: reconnectWindow });
  return switcher.core;
}

/** the switch behind the app's core (tests and the coordinator's checks) */
export function workspaceSwitcher(): WorkspaceSwitcher | null { return switcher; }

/** What the Office manager sees of the workspaces (`OfficeHostOptions.workspaces`): none until the core is made. */
export function officeWorkspaces(): OfficeWorkspacesView | undefined {
  return switcher ? officeWorkspacesOf(switcher) : undefined;
}

/** The window follows the new core: its token is the one kept out of the browser, and the page loads afresh. */
async function reconnectWindow(core: Core, info: SwitchInfo): Promise<void> {
  const [{ app }, win] = await Promise.all([import('electron'), import('../../../../apps/desktop/src/main/electron/window')]);
  win.keepOutOfBrowser(core.ownerToken);
  // dev scripts (scripts/rpc.mjs) read the gateway and token from this file: the new core's
  if (!app.isPackaged && process.env.APPUBOT_DEV_INFO) {
    writeFileSync(process.env.APPUBOT_DEV_INFO, JSON.stringify({ url: `http://127.0.0.1:${core.gateway.port}`, token: core.ownerToken, workspace: info.to, switchMs: info.totalMs }), { mode: 0o600 });
  }
  win.mainWindow()?.webContents.reload();
}

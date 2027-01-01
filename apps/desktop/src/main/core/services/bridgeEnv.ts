/** Builds the stdio MCP server spec the ACP agent launches: the AppuBot MCP bridge (bridge.mjs). */
// LABIB: less memory for the MCP bridge processes
import { execFileSync } from 'node:child_process';
import { posix, win32 } from 'node:path';
import { pathKey, whichSync, type McpServerStdio } from '@appubot/agent-runtime';

const MIN_NODE_MAJOR = 20;
const NODE_PROBE_TIMEOUT_MS = 2000;

export interface BridgeLauncher {
  command: string;
  env: Record<string, string>;
}

export interface BridgeOptions {
  bridgePath: string;
  port: number;
  token: string;
  threadId: string;
  botId: string;
  botName: string;
  computerUse: boolean;
  /** the bot may use connected apps (Composio): the bridge offers its apps tools */
  apps?: boolean;
  /** the bot may use some custom connector's tools: the bridge offers them (`APPUBOT_CONNECTORS=1`) */
  connectors?: boolean;
  /** LABIB: the bot has reference files: the bridge offers file_search, file_outline and file_read_section (`APPUBOT_KNOWLEDGE=1`) */
  knowledge?: boolean;
  /** LABIB: photos by API are set up for its agent: the bridge offers generate_photo (`APPUBOT_PHOTOS=1`) */
  photos?: boolean;
  /** one of the user's own computers lends this one its files: the bridge offers the `mac_files_*` tools (`APPUBOT_MAC_FILES`: its name) */
  macFiles?: string;
  /** LABIB: computer use is on the person's own computer, of this kind (`process.platform` there), not on this one */
  pcPlatform?: string;
  /** an AppuBot Cloud computer: the computer tools name the apps its image has (`APPUBOT_CLOUD=1`) */
  cloud?: boolean;
  // LABIB: less memory for the MCP bridge processes
  launcher?: BridgeLauncher;
}

export interface SystemNodeProbeDeps {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  execPath?: string;
  extraDirs?: string[];
  which?: (name: string, pathValue: string, platform: NodeJS.Platform, env: NodeJS.ProcessEnv) => string | undefined;
  readVersion?: (nodePath: string) => string | undefined;
}

export interface BridgeLauncherProbe {
  isElectron?: () => boolean;
  execPath?: () => string;
  env?: () => NodeJS.ProcessEnv;
  findNode?: () => string | undefined;
}

/** Parses the major version number from `node -v` output (e.g. `v22.22.1` -> `22`). */
export function parseNodeMajor(versionOutput: string): number | undefined {
  const m = /^v?(\d+)\./.exec(versionOutput.trim());
  return m ? Number(m[1]) : undefined;
}

// LABIB: less memory for the MCP bridge processes
function commonNodeDirs(platform: NodeJS.Platform, env: NodeJS.ProcessEnv): string[] {
  if (platform === 'win32') {
    const pf = env.ProgramFiles ?? env.PROGRAMFILES;
    return pf ? [win32.join(pf, 'nodejs')] : [];
  }
  if (platform === 'darwin') {
    return ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin'];
  }
  return ['/usr/local/bin', '/usr/bin', '/home/linuxbrew/.linuxbrew/bin'];
}

function readNodeVersion(nodePath: string): string | undefined {
  try {
    return execFileSync(nodePath, ['-v'], {
      encoding: 'utf8',
      timeout: NODE_PROBE_TIMEOUT_MS,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return undefined;
  }
}

/** Synchronously finds a system `node` binary >= v20 on PATH (plus common install dirs), or undefined. Never throws. */
export function findSystemNode(deps: SystemNodeProbeDeps = {}): string | undefined {
  const platform = deps.platform ?? process.platform;
  const env = deps.env ?? process.env;
  const execPath = deps.execPath ?? process.execPath;
  const which = deps.which ?? whichSync;
  const readVersion = deps.readVersion ?? readNodeVersion;
  const pathMod = platform === 'win32' ? win32 : posix;
  const envPath = env[pathKey(env, platform)] ?? '';
  const extra = deps.extraDirs ?? commonNodeDirs(platform, env);

  const seenDirs = new Set<string>();
  const dirs: string[] = [];
  for (const dir of [...envPath.split(pathMod.delimiter), ...extra]) {
    if (!dir) continue;
    const key = platform === 'win32' ? dir.toLowerCase() : dir;
    if (seenDirs.has(key)) continue;
    seenDirs.add(key);
    dirs.push(dir);
  }

  const seenBins = new Set<string>();
  for (const dir of dirs) {
    let candidate: string | undefined;
    try {
      candidate = which('node', dir, platform, env);
    } catch {
      continue;
    }
    if (!candidate || candidate === execPath) continue;
    const key = platform === 'win32' ? candidate.toLowerCase() : candidate;
    if (seenBins.has(key)) continue;
    seenBins.add(key);
    let out: string | undefined;
    try {
      out = readVersion(candidate);
    } catch {
      continue;
    }
    const major = out ? parseNodeMajor(out) : undefined;
    if (major !== undefined && major >= MIN_NODE_MAJOR) return candidate;
  }
  return undefined;
}

let cachedSystemNode: string | null | undefined;
let probeOverride: BridgeLauncherProbe | undefined;

/** Test helper: resets the cached system `node` lookup and optionally overrides the probe hooks. */
export function resetBridgeLauncherForTest(probe?: BridgeLauncherProbe): void {
  cachedSystemNode = undefined;
  probeOverride = probe;
}

/**
 * Picks the Node binary to launch the MCP bridge. Under Electron, prefers a system `node` >= v20
 * (cached lazily) so stdio bridge children avoid mapping the full Electron binary; falls back to
 * `process.execPath` with `ELECTRON_RUN_AS_NODE=1` when unavailable or when `APPUBOT_BRIDGE_USE_ELECTRON=1`.
 */
export function defaultBridgeLauncher(): BridgeLauncher {
  const isElectron = probeOverride?.isElectron ? probeOverride.isElectron() : Boolean(process.versions.electron);
  const execPath = probeOverride?.execPath ? probeOverride.execPath() : process.execPath;
  if (!isElectron) return { command: execPath, env: {} };

  const env = probeOverride?.env ? probeOverride.env() : process.env;
  if (env.APPUBOT_BRIDGE_USE_ELECTRON === '1') {
    return { command: execPath, env: { ELECTRON_RUN_AS_NODE: '1' } };
  }

  if (cachedSystemNode === undefined) {
    const findNode = probeOverride?.findNode ?? (() => findSystemNode({ env, execPath }));
    try {
      cachedSystemNode = findNode() ?? null;
    } catch {
      cachedSystemNode = null;
    }
  }

  if (cachedSystemNode) return { command: cachedSystemNode, env: {} };
  return { command: execPath, env: { ELECTRON_RUN_AS_NODE: '1' } };
}

export function buildBridgeServer(o: BridgeOptions): McpServerStdio {
  const launcher = o.launcher ?? defaultBridgeLauncher();
  return {
    name: 'appubot',
    command: launcher.command,
    args: [o.bridgePath],
    env: {
      ...launcher.env,
      APPUBOT_GATEWAY_URL: `http://127.0.0.1:${o.port}`,
      APPUBOT_TOKEN: o.token,
      APPUBOT_THREAD_ID: o.threadId,
      APPUBOT_BOT_ID: o.botId,
      APPUBOT_BOT_NAME: o.botName,
      APPUBOT_COMPUTER_USE: o.computerUse ? '1' : '0',
      APPUBOT_APPS: o.apps ? '1' : '0',
      ...(o.connectors ? { APPUBOT_CONNECTORS: '1' } : {}),
      ...(o.knowledge ? { APPUBOT_KNOWLEDGE: '1' } : {}), // LABIB: reference files
      ...(o.photos ? { APPUBOT_PHOTOS: '1' } : {}), // LABIB: photos by API
      ...(o.cloud ? { APPUBOT_CLOUD: '1' } : {}),
      ...(o.macFiles ? { APPUBOT_MAC_FILES: o.macFiles } : {}),
      ...(o.pcPlatform ? { APPUBOT_PC_PLATFORM: o.pcPlatform } : {}), // LABIB
    },
  };
}

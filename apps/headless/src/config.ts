/**
 * What `labib-headless` is told: the command line the image's start script gives (`--data`, `--bots`) and the environment
 * the backend created the computer with (docs/contracts/backend-api.md, section 5: `LABIB_CLOUD_CONTROL_TOKEN`,
 * `LABIB_CLOUD_BACKEND_URL`, `LABIB_CLOUD_BACKEND_TOKEN`, `LABIB_CLOUD_PORT`).
 */
import { homedir } from 'node:os';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export class ConfigError extends Error {}

export interface HeadlessConfig {
  /** the user's data: bots' settings, threads, routines, memory, files (the computer is the owner's record, PLAN section 2) */
  dataDir: string;
  /** the computer's own state (pairings, its identity, the backend's last word): apart, so clearing the data never unpairs it */
  systemDir: string;
  /** the bots' folders (`/workspace` on the image) */
  botsRoot: string;
  filesDir: string;
  logsDir: string;
  /** the home folder agents install into (`~/.local`, `cloudInstall.ts`) */
  home: string;
  /** the agents' own folders (`CorePaths.agentDir`): their programs, sign-in homes, profiles, scratch. Default `dataDir` */
  agentDir: string;
  /** the user every program this core starts runs as (`agentUser.ts`); none: the core's own */
  agentUser?: string;
  /** where the gateway listens: the one port published to the internet */
  port: number;
  host?: string;
  /** what the backend must send the control API */
  controlToken: string;
  backendUrl: string;
  backendToken: string;
  /** the public address, when the environment already knows it (the backend's bootstrap tells it otherwise) */
  publicUrl: string;
  /** Xvnc's display (`:1`) and the port it listens on (5900 + n) on localhost */
  display: string;
  vncPort: number;
  /** Xvnc's socket file, where it listens on one instead of a port (the image: nobody else on the machine opens it) */
  vncSocket?: string;
  /** voxl's port on localhost (the high-definition screen, `/screen/`); 0: none */
  voxlPort: number;
  /** the file with the key voxl asks for (the image makes a new one at every start) */
  screenKeyFile?: string;
  maxLiveSessions: number;
  /** the image's revision (`Fix your computer`: the backend compares it with its own) */
  revision: number;
  hostName: string;
  /** the MCP bridge the agents are started with */
  bridgePath: string;
  /** the process that hears voice notes; unset where it wasn't packed (the sources, tests) */
  voiceHostPath?: string;
  /** milliseconds between heartbeats */
  heartbeatMs: number;
  /** why this start happened, for the first heartbeat (`CloudWakeReason`) */
  wakeReason: string;
  /** start no background work (agent installs, Telegram, update checks): tests */
  quiet: boolean;
  /**
   * The network hold (docs/design/network-hold.md), where the agents run as their own user. It is on only while the
   * computer's start script has set up the agents' network groups and the egress and proved them (`readyPath`,
   * `/run/labib/net-ready`): the core watches for it, so a self-test that passes after the core started (the start
   * script tries again) still turns it on. Off, nothing changes: agents run with the user's own group and the
   * Full-access warning says what isn't held.
   */
  netHold?: {
    socketPath: string;
    /** the start script's proof; the hold is on once it exists */
    readyPath: string;
    /** the egress's group (`labib-net`), given the socket so the egress may connect */
    group?: number;
    /** where the egress writes Labib's certificate for agent sessions (level 2) */
    caDir: string;
  };
}

const HELP = `labib-headless: Labib's core on a cloud computer, without a window.

  labib-headless --data <dir> --bots <dir> [--system <dir>] [--agents <dir>] [--port <n>] [--bridge <file>] [--quiet]

Environment (set by the backend when it creates the computer; LABIB_ENV_FILE names a file of KEY=VALUE lines read once and
deleted, how the image's start script hands them over without leaving them in the process's environment):
  LABIB_CLOUD_CONTROL_TOKEN  required: what the backend sends the /control API
  LABIB_CLOUD_BACKEND_URL    the backend's address (heartbeats, relay passes)
  LABIB_CLOUD_BACKEND_TOKEN  what this computer sends the backend
  LABIB_CLOUD_PORT           the gateway's port (default 7890)
  LABIB_CLOUD_PUBLIC_URL     the public address, if known before the bootstrap
  LABIB_DISPLAY              the X display Xvnc serves (default :1)
  LABIB_VNC_PORT             Xvnc's port (default 5900 + the display number)
  LABIB_VNC_SOCKET           Xvnc's socket file, when it listens on one instead of the port
  LABIB_SCREEN_KEY_FILE      the file with the key voxl asks for, when it asks for one
  LABIB_MAX_SESSIONS         agent sessions kept up at once (default 3)
  LABIB_IMAGE_REVISION       the image's revision (default 1)
  LABIB_WAKE_REASON          why it started (boot, routine, telegram, client, backend, update, export)
  LABIB_HOST_NAME            the computer's name until the backend says one (default Labib Cloud)
  LABIB_HEARTBEAT_MS         milliseconds between heartbeats (default 60000)
  LABIB_QUIET=1              start no background work (agent installs, Telegram, update checks): tests
  LABIB_DEBUG=1              log the screen source's own notes too
  LABIB_AGENT_DIR            the agents' own folders (default: the data folder); --agents <dir> too
  LABIB_AGENT_USER           run every program this core starts as this user, through setpriv (the image sets it)
  LABIB_NET_READY            the file whose presence turns the network hold on, watched (default /run/labib/net-ready)
  LABIB_NET_HOLD             0: no network hold on this computer, whatever the start script proved
  LABIB_EGRESS_SOCKET        where the network hold's egress reaches the core (default /run/labib/egress.sock)
  LABIB_EGRESS_GROUP         the egress's group, which may open that socket (default: labib-net's, from /etc/group)
  LABIB_NET_CA_DIR           where the egress writes the certificate agent sessions trust (default /run/labib-net)
`;

export const usage = (): string => HELP;

const flag = (argv: string[], name: string): string | undefined => {
  const i = argv.indexOf(name);
  if (i < 0) return undefined;
  const v = argv[i + 1];
  if (!v || v.startsWith('--')) throw new ConfigError(`${name} needs a value`);
  return v;
};

const int = (raw: string | undefined, name: string, fallback: number, min = 0): number => {
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min) throw new ConfigError(`${name} must be a whole number${min ? ` of at least ${min}` : ''}`);
  return n;
};

/** the bridge beside the bundle (`lib/bridge.mjs`), else the workspace's own build (running from source) */
function defaultBridge(entryDir: string): string {
  const beside = join(entryDir, 'bridge.mjs');
  return existsSync(beside) ? beside : join(entryDir, '..', '..', '..', 'packages', 'mcp-bridge', 'dist', 'bridge.mjs');
}

/** `argv` without the program (`process.argv.slice(2)`), `env` as `process.env`; `entryDir` is where the program lives (the bridge sits beside it) */
export function parseConfig(argv: string[], env: Record<string, string | undefined>, entryDir: string): HeadlessConfig {
  const data = flag(argv, '--data') ?? env.LABIB_DATA_DIR;
  const bots = flag(argv, '--bots') ?? env.LABIB_BOTS_DIR;
  if (!data) throw new ConfigError('--data <dir> is required');
  if (!bots) throw new ConfigError('--bots <dir> is required');
  const controlToken = env.LABIB_CLOUD_CONTROL_TOKEN ?? '';
  if (controlToken.length < 16) throw new ConfigError('LABIB_CLOUD_CONTROL_TOKEN is required (at least 16 characters): the backend uses it to reach this computer');
  const dataDir = resolve(data);
  const display = env.LABIB_DISPLAY ?? ':1';
  const displayNum = Number(/^:(\d+)/.exec(display)?.[1] ?? 1);
  const home = env.HOME || homedir();
  const agentUser = env.LABIB_AGENT_USER || undefined;
  if (agentUser && !/^[a-z_][a-z0-9_-]{0,31}$/.test(agentUser)) throw new ConfigError('LABIB_AGENT_USER must be a user name');
  const backendUrl = (env.LABIB_CLOUD_BACKEND_URL ?? '').replace(/\/+$/, '');
  if (backendUrl && !/^https?:\/\//.test(backendUrl)) throw new ConfigError('LABIB_CLOUD_BACKEND_URL must be an http(s) address');
  return {
    dataDir,
    systemDir: resolve(flag(argv, '--system') ?? env.LABIB_SYSTEM_DIR ?? `${dataDir}-system`),
    botsRoot: resolve(bots),
    filesDir: join(dataDir, 'files'),
    logsDir: join(dataDir, 'logs'),
    home,
    agentDir: resolve(flag(argv, '--agents') ?? env.LABIB_AGENT_DIR ?? dataDir),
    ...(agentUser ? { agentUser } : {}),
    port: int(flag(argv, '--port') ?? env.LABIB_CLOUD_PORT, 'LABIB_CLOUD_PORT', 7890, 1),
    ...(env.LABIB_HOST ? { host: env.LABIB_HOST } : {}),
    controlToken,
    backendUrl,
    backendToken: env.LABIB_CLOUD_BACKEND_TOKEN ?? '',
    publicUrl: (env.LABIB_CLOUD_PUBLIC_URL ?? '').replace(/\/+$/, ''),
    display,
    vncPort: int(env.LABIB_VNC_PORT, 'LABIB_VNC_PORT', 5900 + displayNum, 1),
    ...(env.LABIB_VNC_SOCKET ? { vncSocket: env.LABIB_VNC_SOCKET } : {}),
    voxlPort: int(env.LABIB_VOXL_PORT, 'LABIB_VOXL_PORT', 7900, 0),
    ...(env.LABIB_SCREEN_KEY_FILE ? { screenKeyFile: env.LABIB_SCREEN_KEY_FILE } : {}),
    maxLiveSessions: int(env.LABIB_MAX_SESSIONS, 'LABIB_MAX_SESSIONS', 3, 1),
    revision: int(env.LABIB_IMAGE_REVISION, 'LABIB_IMAGE_REVISION', 1),
    hostName: env.LABIB_HOST_NAME || 'Labib Cloud',
    bridgePath: resolve(flag(argv, '--bridge') ?? env.LABIB_BRIDGE_PATH ?? defaultBridge(entryDir)),
    ...(existsSync(join(entryDir, 'voiceHost.cjs')) ? { voiceHostPath: join(entryDir, 'voiceHost.cjs') } : {}),
    heartbeatMs: int(env.LABIB_HEARTBEAT_MS, 'LABIB_HEARTBEAT_MS', 60_000, 50),
    wakeReason: env.LABIB_WAKE_REASON ?? 'boot',
    quiet: argv.includes('--quiet') || env.LABIB_QUIET === '1',
    ...(agentUser && env.LABIB_NET_HOLD !== '0' ? { netHold: netHoldConfig(env) } : {}),
  };
}

/** A group's id from the group file, if it has one. */
export function groupId(name: string, groupFile = '/etc/group'): number | undefined {
  try {
    for (const line of readFileSync(groupFile, 'utf8').split('\n')) {
      const [n, , id] = line.split(':');
      if (n === name && id && /^\d+$/.test(id)) return Number(id);
    }
  } catch { /* no group file */ }
  return undefined;
}

function netHoldConfig(env: Record<string, string | undefined>): NonNullable<HeadlessConfig['netHold']> {
  const group = env.LABIB_EGRESS_GROUP ? int(env.LABIB_EGRESS_GROUP, 'LABIB_EGRESS_GROUP', 0) : groupId('labib-net');
  return {
    socketPath: resolve(env.LABIB_EGRESS_SOCKET || '/run/labib/egress.sock'),
    readyPath: resolve(env.LABIB_NET_READY || '/run/labib/net-ready'),
    ...(group !== undefined ? { group } : {}),
    caDir: resolve(env.LABIB_NET_CA_DIR || '/run/labib-net'),
  };
}

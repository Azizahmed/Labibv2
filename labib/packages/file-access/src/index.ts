/**
 * File access for agents on the person's own computer (the owner's decision, 2026-12-07): by default an agent may use
 * only its own folder and its working folder, plus the folders the person allows in Settings, with no prompts.
 *
 * Every way an agent reaches files is covered, against the calling bot's id:
 * - the core's own tools that take a path from a bot (sending a file, hearing one, a page's pictures): `mayHandOver`;
 * - the ACP file and terminal requests an engine sends Labib: `SessionFolders.check`, and terminals run sandboxed;
 * - the engine's own tools and its shell: on Linux the whole engine runs in a bubblewrap sandbox (./sandbox.ts), and
 *   Claude Code and OpenCode get their own deny rules too (./engines.ts), which also hold on macOS and Windows.
 * The cloud computer is left as it is: gVisor and a user of the agents' own already keep them apart there.
 */
import { homedir, tmpdir } from 'node:os';
import { isAbsolute, join, normalize } from 'node:path';
import { claudeFileSettings, withOpenCodeFolders } from './engines';
import { FolderRefused, allowedFoldersFor, allows, privatePlaces, unique, type FolderPolicy, type FolderRule } from './policy';
import { ENGINE_HOME_ENTRIES, confineLaunch, engineDirs, programPaths, sandboxStatus, type Launch, type SandboxStatus } from './sandbox';

export { REFUSAL, FolderRefused, allowedFoldersFor, allows, inPersonFolders, inside, insideAny, mayHandOver, privatePlaces, realPath, refusalMessage, type FolderPolicy, type FolderRule } from './policy';
export { ENGINE_HOME_ENTRIES, confineLaunch, engineDirs, findBwrap, lockedFolders, programPaths, programRoot, sandboxArgs, sandboxStatus, type Launch, type SandboxStatus } from './sandbox';
export { BROWSE_MAX, browseFolders, type FolderListing } from './browse';
export { claudeFileSettings, openCodeExternalDirectory, withOpenCodeFolders } from './engines';

/** The folders Labib keeps for agents' own programs in its data folder (`CorePaths.agentDir`): never its settings or vault. */
export const AGENT_DATA_ENTRIES: readonly string[] = ['agents', 'free-agent', 'profiles', 'agent-homes', 'agent-tmp', 'login-links'];

export interface PolicyInput {
  /** the bot's own folder, its working folder, the chat's folder: what it always may use */
  own: string[];
  /** `Settings.fileAccess.folders` */
  rules?: readonly FolderRule[];
  botId: string;
  /** the home folders the agent runs with (its HOME, and this user's) */
  homes?: string[];
  /** Labib's folder for agents' programs (`agentDirOf`) */
  agentDir?: string;
  /** program files the agent starts (its command, an adapter's script, the MCP bridge) */
  programs?: string[];
  /** the PATH it runs with */
  path?: string;
  /** the environment to inspect for custom XDG folders (defaults to `process.env`) */
  env?: NodeJS.ProcessEnv;
}

/** The policy for one bot's agent (see ./policy.ts). */
export function folderPolicy(o: PolicyInput): FolderPolicy {
  const homes = unique((o.homes ?? [homedir()]).filter((h) => h && isAbsolute(h)).map((h) => normalize(h)));
  const hidden = privatePlaces(homes);
  const folders = unique([...o.own.filter((p) => p && isAbsolute(p)).map((p) => normalize(p)), ...allowedFoldersFor(o.rules, o.botId)]);
  const tools = [...engineDirs(homes, ENGINE_HOME_ENTRIES, o.env), ...(o.agentDir ? AGENT_DATA_ENTRIES.map((e) => join(o.agentDir!, e)) : [])];
  return { hidden, folders, tools, readOnly: programPaths(hidden, o.programs ?? [], o.path) };
}

/**
 * What the agent runtime asks of a session's folders (`CreateSessionOptions.folders` in `@appubot/agent-runtime`,
 * which declares the same shape so it needs nothing of Labib's).
 */
export interface SessionFolders {
  /** throws the refusal the agent passes on when it may not read (or change) `path` */
  check(path: string, write: boolean): void;
  /** a process the agent starts, in its sandbox (as it is where there is none) */
  wrap(launch: Launch, cwd: string): Launch;
  /** the engine's own settings for the folders: Claude Code's permission rules */
  claude?: { deny: string[]; additionalDirectories: string[] };
  /** the agent's environment, with the engine's own folder rules (OpenCode's inline config) */
  env(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
}

/** `policy` with what `files` need to run read-only too */
export function withPrograms(policy: FolderPolicy, files: readonly string[]): FolderPolicy {
  const more = programPaths(policy.hidden, files.filter((f) => isAbsolute(f)), undefined);
  return more.length ? { ...policy, readOnly: unique([...policy.readOnly, ...more]) } : policy;
}

/** `providerBase` of the agent: which engine's own rules apply */
export function sessionFolders(policy: FolderPolicy, engine: string, cwd: string, status: SandboxStatus = sandboxStatus()): SessionFolders {
  return {
    check(path, write) {
      if (!allows(policy, path, write)) throw new FolderRefused(path);
    },
    // the program it starts (an agent's, a terminal's command) is readable in its sandbox, wherever it is installed
    wrap: (launch, at) => confineLaunch(withPrograms(policy, [launch.command, ...launch.args]), launch, at, status),
    ...(engine === 'claude-code' ? { claude: claudeFileSettings(policy, cwd) } : {}),
    env(env) {
      if (engine !== 'opencode') return env;
      return { ...env, OPENCODE_CONFIG_CONTENT: withOpenCodeFolders(env.OPENCODE_CONFIG_CONTENT, policy) };
    },
  };
}

/** How confined agents are here, for Settings: `sandboxed` (Linux with bubblewrap) or `rules` (the engines' own and Labib's checks only). */
export function confinement(platform: NodeJS.Platform = process.platform): { level: 'sandboxed' | 'rules'; why?: 'platform' | 'missing' | 'blocked' } {
  const s = sandboxStatus(platform);
  return s.ok ? { level: 'sandboxed' } : { level: 'rules', why: s.why };
}

/** the temp folders a bot's files may also come from */
export const tempFolders = (): string[] => (process.platform === 'win32' ? [tmpdir()] : unique(['/tmp', '/private/tmp', tmpdir()]));

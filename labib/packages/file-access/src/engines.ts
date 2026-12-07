/**
 * Each agent engine's own rules for the same folders, given with its session: they refuse inside the engine's file
 * tools, before anything runs, with the engine's own words, on every system (the sandbox, ./sandbox.ts, is Linux's).
 *
 * - Claude Code: permission `deny` rules for its file tools (Read, Edit and the searches that follow Read's rules) on
 *   every locked folder, and the allowed folders as its `additionalDirectories`. Its shell (Bash) isn't covered by
 *   path rules: on Linux the sandbox does that, elsewhere nothing does.
 * - OpenCode: `permission.external_directory`, which every one of its tools (its shell included, for the paths a
 *   command names) asks before touching a path outside its working folder: denied, except the allowed folders.
 * - Codex, Cursor, Grok, Copilot and other ACP engines: no setting of theirs reaches what they read. On Linux the
 *   sandbox confines them; elsewhere only Labib's own tools are checked (Settings warns the person).
 */
import { tmpdir } from 'node:os';
import { isAbsolute, normalize } from 'node:path';
import { lockedFolders } from './sandbox';
import { realPath, unique, type FolderPolicy } from './policy';

/** a path in Claude Code's permission rules: absolute ones start with `//` */
const claudePath = (p: string): string => `/${normalize(p).replace(/\\/g, '/')}`;

/**
 * Claude Code's permission settings for `policy`: the locked folders denied to its file tools, the private places'
 * own entries too (a file beside the folders, like `~/.netrc`), and the allowed folders as extra working folders.
 */
export function claudeFileSettings(policy: FolderPolicy, cwd: string, list?: (dir: string) => string[]): { deny: string[]; additionalDirectories: string[] } {
  const kept = unique([...policy.folders, ...policy.tools, ...policy.readOnly].flatMap((p) => [normalize(p), realPath(p)]));
  const locked = lockedFolders(policy.hidden, kept, list);
  const deny = locked.flatMap((p) => [`Read(${claudePath(p)}/**)`, `Edit(${claudePath(p)}/**)`]);
  const cwdN = normalize(cwd);
  return { deny, additionalDirectories: unique(policy.folders.map((p) => normalize(p))).filter((p) => p !== cwdN) };
}

/**
 * OpenCode's `permission.external_directory` for `policy`: everything outside its working folder denied, but the
 * allowed folders and the temp folder (the last rule that matches wins, so the denial comes first).
 */
export function openCodeExternalDirectory(policy: Pick<FolderPolicy, 'folders'>): Record<string, 'allow' | 'deny'> {
  const temps = process.platform === 'win32' ? [tmpdir()] : unique(['/tmp', tmpdir()]);
  const rules: Record<string, 'allow' | 'deny'> = { '*': 'deny' };
  for (const f of unique([...policy.folders, ...temps].map((p) => normalize(p)))) {
    if (!isAbsolute(f)) continue;
    rules[f] = 'allow';
    rules[`${f.replace(/[\\/]+$/, '')}/**`] = 'allow';
  }
  return rules;
}

/**
 * OpenCode's inline config (`OPENCODE_CONFIG_CONTENT`, which Labib already gives it: its models and shell rules) with
 * the folder rules added; a config that can't be read is replaced by one with only them.
 */
export function withOpenCodeFolders(configContent: string | undefined, policy: Pick<FolderPolicy, 'folders'>): string {
  let config: Record<string, unknown> = {};
  try {
    const parsed = configContent ? JSON.parse(configContent) as unknown : {};
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) config = parsed as Record<string, unknown>;
  } catch { /* replaced */ }
  const permission = config.permission && typeof config.permission === 'object' ? config.permission as Record<string, unknown> : {};
  return JSON.stringify({ $schema: 'https://opencode.ai/config.json', ...config, permission: { ...permission, external_directory: openCodeExternalDirectory(policy) } });
}

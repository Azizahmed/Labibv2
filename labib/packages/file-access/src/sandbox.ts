/**
 * Linux: every process an agent runs (the agent itself, its shell commands, its terminals, the tools it starts) runs in
 * a bubblewrap sandbox built from the agent's `FolderPolicy`. The whole system is there as it is, except the private
 * places: each is an empty folder in memory, into which only what the policy keeps is mounted (the person's folders
 * for the agent and its program's own folders read and write, its programs read-only). Anything else the person keeps
 * there is a folder nobody may open (`ls ~/Downloads` says "Permission denied"), so the agent can tell the person why.
 *
 * Nothing the agent does inside can undo it: the mounts are the kernel's, made before its program starts, and the
 * sandbox ends with the agent (`--die-with-parent`). Where bubblewrap is missing or the system forbids it (user
 * namespaces turned off), `sandboxStatus` says so and the agent runs as before, the core's own checks and the
 * engines' rules (./engines.ts) still applying; Settings warns the person.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, statSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join, normalize, relative, sep } from 'node:path';
import { inside, insideAny, realPath, unique, type FolderPolicy } from './policy';

/** at most this many unopenable folders are made in each private place (beyond them the rest are kept out simply by their absence) */
const MAX_PLACEHOLDERS = 400;

/**
 * The folders under a home folder that the agent engines Labib runs keep their settings, sign-in, sessions and caches
 * in (Claude Code, Codex, OpenCode, Cursor, Grok, Copilot), and what git and npm read. They belong to the programs, not
 * to the person's files, and an engine can't start without its own.
 */
export const ENGINE_HOME_ENTRIES: readonly string[] = [
  '.claude', '.claude.json', '.claude.json.backup', '.config/claude', '.local/share/claude', '.local/state/claude', '.cache/claude', '.cache/claude-cli-nodejs',
  '.codex',
  '.config/opencode', '.local/share/opencode', '.local/state/opencode', '.cache/opencode',
  '.cursor', '.config/cursor', '.grok', '.copilot', '.config/github-copilot',
  '.gitconfig', '.config/git', '.npm', '.cache/node-gyp', '.cache/pip', '.cache/uv', '.cache/ms-playwright',
];

/** Default home-relative prefixes for each XDG base directory, paired with its standard and AppImage-host env vars. */
const XDG_BASES: readonly { prefix: string; vars: readonly [string, string] }[] = [
  { prefix: '.config/', vars: ['XDG_CONFIG_HOME', 'HOST_XDG_CONFIG_HOME'] },
  { prefix: '.local/share/', vars: ['XDG_DATA_HOME', 'HOST_XDG_DATA_HOME'] },
  { prefix: '.local/state/', vars: ['XDG_STATE_HOME', 'HOST_XDG_STATE_HOME'] },
  { prefix: '.cache/', vars: ['XDG_CACHE_HOME', 'HOST_XDG_CACHE_HOME'] },
];

/** `entries` under each home folder (plus matching subdirs under any custom XDG base inside `homes`), those that exist. */
export function engineDirs(
  homes: readonly string[],
  entries: readonly string[] = ENGINE_HOME_ENTRIES,
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const validHomes = unique(homes.filter((h) => h && isAbsolute(h)).map((h) => normalize(h)));
  const candidates = validHomes.flatMap((h) => entries.map((e) => join(h, e)));
  for (const { prefix, vars } of XDG_BASES) {
    const subdirs = entries.filter((e) => e.startsWith(prefix)).map((e) => e.slice(prefix.length));
    if (!subdirs.length) continue;
    for (const key of vars) {
      const raw = env[key];
      if (!raw || !isAbsolute(raw)) continue;
      const base = normalize(raw);
      if (!insideAny(base, validHomes)) continue;
      for (const sub of subdirs) candidates.push(join(base, sub));
    }
  }
  return unique(candidates).filter((p) => existsSync(p));
}

/**
 * The folder a program file needs whole: an npm package's own folder (its code beside it), the whole `node_modules`
 * when it is in a pnpm store (its dependencies are links to the store), else its folder.
 */
export function programRoot(file: string): string {
  const parts = normalize(file).split(sep);
  const nm = parts.indexOf('node_modules');
  if (nm >= 0) {
    if (parts[nm + 1] === '.pnpm') return parts.slice(0, nm + 1).join(sep);
    const scoped = parts[nm + 1]?.startsWith('@') ? 3 : 2;
    return parts.slice(0, Math.min(parts.length - 1, nm + scoped)).join(sep) || dirname(file);
  }
  // a CLI's own installer keeps each version in ~/.local/share/<name>/…
  const share = parts.indexOf('share');
  if (share > 0 && parts[share - 1] === '.local' && parts.length > share + 2) return parts.slice(0, share + 2).join(sep);
  return dirname(file);
}

/**
 * What the agent's programs need to read inside the private places: the program it starts and the absolute paths it
 * is given (an adapter's script, Labib's MCP bridge), the folders on its PATH, and where their links point.
 */
export function programPaths(hidden: readonly string[], files: readonly string[], path: string | undefined): string[] {
  const out: string[] = [];
  // never a private place itself or a folder right in one (a home folder on the PATH would open all of it)
  const tooWide = (p: string): boolean => hidden.some((h) => inside(p, h) && relative(h, p).split(sep).filter(Boolean).length < 2);
  const add = (p: string): void => { if (insideAny(p, hidden) && !tooWide(p)) out.push(p); };
  for (const f of files) {
    if (!f || !isAbsolute(f) || !existsSync(f)) continue;
    const real = realPath(f);
    for (const p of unique([f, real])) add(statSync(p).isDirectory() ? p : programRoot(p));
  }
  let links = 0;
  for (const dir of (path ?? '').split(delimiter)) {
    if (!dir || !isAbsolute(dir) || !insideAny(dir, hidden) || !existsSync(dir)) continue;
    add(dir);
    const real = realPath(dir);
    if (real !== dir) add(real);
    let names: string[] = [];
    try { names = readdirSync(dir); } catch { continue; }
    for (const n of names) {
      if (links >= 300) break;
      const p = join(dir, n);
      try { if (!lstatSync(p).isSymbolicLink()) continue; } catch { continue; }
      const target = realPath(p);
      if (target !== p && existsSync(target)) { links++; add(programRoot(target)); }
    }
  }
  return unique(out);
}

/** the folders in `parent`, by name (none when it can't be read) */
function folders(parent: string): string[] {
  try { return readdirSync(parent, { withFileTypes: true }).filter((d) => d.isDirectory() || d.isSymbolicLink()).map((d) => d.name); } catch { return []; }
}

/**
 * The folders the agent sees but may not open: in each private place, along the way down to every kept path, the
 * folders beside that way that hold nothing kept (`~/Downloads`, `~/Documents`, another bot's folder).
 */
export function lockedFolders(hidden: readonly string[], kept: readonly string[], list: (dir: string) => string[] = folders): string[] {
  const out: string[] = [];
  const keptIn = kept.filter((k) => insideAny(k, hidden));
  const seen = new Set<string>();
  for (const root of hidden) {
    // each private place has its own share, so a deep way down one (to a program in a home folder) leaves the others theirs
    const before = out.length;
    const full = (): boolean => out.length - before >= MAX_PLACEHOLDERS;
    const queue = [root];
    while (queue.length && !full()) {
      const dir = queue.shift()!;
      if (seen.has(dir)) continue;
      seen.add(dir);
      // a kept folder is mounted whole: nothing inside it is locked
      if (keptIn.some((k) => inside(dir, k))) continue;
      for (const name of list(dir)) {
        const p = join(dir, name);
        if (keptIn.some((k) => inside(k, p))) queue.push(p);
        else out.push(p);
        if (full()) break;
      }
    }
  }
  return out;
}

/** bubblewrap's arguments for `policy`, ending with `--` (the program and its arguments follow). */
export function sandboxArgs(policy: FolderPolicy, cwd: string, list?: (dir: string) => string[]): string[] {
  const rw = unique([...policy.folders, ...policy.tools].flatMap((p) => [normalize(p), realPath(p)])).filter((p) => insideAny(p, policy.hidden));
  const ro = unique(policy.readOnly.flatMap((p) => [normalize(p), realPath(p)])).filter((p) => insideAny(p, policy.hidden) && !insideAny(p, rw));
  const args = ['--dev-bind', '/', '/'];
  for (const h of policy.hidden) args.push('--tmpfs', h);
  for (const p of lockedFolders(policy.hidden, [...rw, ...ro], list)) args.push('--perms', '0000', '--dir', p);
  // a parent before what is inside it, so a folder kept read and write inside a read-only one is mounted over it
  const mounts = [...ro.map((p) => ({ p, w: false })), ...rw.map((p) => ({ p, w: true }))].sort((a, b) => a.p.length - b.p.length);
  for (const m of mounts) args.push(m.w ? '--bind-try' : '--ro-bind-try', m.p, m.p);
  args.push('--die-with-parent');
  if (cwd && isAbsolute(cwd)) args.push('--chdir', cwd);
  args.push('--');
  return args;
}

/** where bubblewrap is, or undefined */
export function findBwrap(path: string | undefined = process.env.PATH): string | undefined {
  for (const dir of ['/usr/bin', '/bin', '/usr/local/bin', ...(path ?? '').split(delimiter)]) {
    if (!dir || !isAbsolute(dir)) continue;
    const p = join(dir, 'bwrap');
    if (existsSync(p)) return p;
  }
  return undefined;
}

export type SandboxStatus = { ok: true; bwrap: string } | { ok: false; why: 'platform' | 'missing' | 'blocked' };

let cached: SandboxStatus | undefined;
/** Whether agents run sandboxed here: Linux with a bubblewrap that works (tried once: it may be blocked by the system). */
export function sandboxStatus(platform: NodeJS.Platform = process.platform): SandboxStatus {
  if (platform !== 'linux') return { ok: false, why: 'platform' };
  if (cached) return cached;
  const bwrap = findBwrap();
  if (!bwrap) return (cached = { ok: false, why: 'missing' });
  const r = spawnSync(bwrap, ['--dev-bind', '/', '/', '--tmpfs', '/mnt', '--die-with-parent', '--', 'true'], { timeout: 5000, stdio: 'ignore' });
  return (cached = r.status === 0 ? { ok: true, bwrap } : { ok: false, why: 'blocked' });
}

export interface Launch { command: string; args: string[] }

/** `launch` run inside the agent's sandbox, or as it is where there is none. */
export function confineLaunch(policy: FolderPolicy, launch: Launch, cwd: string, status: SandboxStatus = sandboxStatus()): Launch {
  if (!status.ok) return launch;
  return { command: status.bwrap, args: [...sandboxArgs(policy, cwd), launch.command, ...launch.args] };
}

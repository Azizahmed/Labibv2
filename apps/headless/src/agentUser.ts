/**
 * On a Labib computer the core and the agents are different users (docs/DEV-PLAN.md, B.4). The core runs as `labib-core`,
 * its data in /data/core (0700), with six capabilities the image's start script gives it and nothing more (setuid, setgid,
 * kill, dac_override, chown, fowner: labib/images/computer/labib-computer). Every program it starts runs as the agents'
 * user (`LABIB_AGENT_USER`, `labib`): the agents, the person's terminals, sign-ins, installs, version checks, git, the
 * speech host. Each one goes through `setpriv`, which takes that user and drops every capability before the program runs,
 * with no-new-privileges so nothing gets one back.
 *
 * It is done here, under `node:child_process` itself, so it holds for every caller, those not written yet included: nothing
 * is exempt, and nothing an agent can write (its programs, ~/.bashrc, a repository's git hooks) ever runs with the core's
 * rights. A call this cannot carry over (a `uid` or `gid` of its own) is refused.
 *
 * `agentGuard.ts` installs it before any other module loads.
 *
 * The network hold (docs/design/network-hold.md §2.1): an agent session's programs run with a group of their own from a
 * pool (`labib-n00` to `labib-n63`) as their primary group, so the egress can tell one chat's traffic from another's and
 * from the person's. The core asks for it with a lease key in the spawn's environment (`NET_LEASE_ENV`, `netHold.ts`),
 * which is taken out before the program starts, so no agent ever sees one. A key that names no live lease fails the
 * spawn: a session's program never runs outside its group.
 */
import cp from 'node:child_process';
import fs, { lchownSync, readFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { promisify } from 'node:util';
import { RUN_AS_ENV, type Person } from './people';

export const SETPRIV = '/usr/bin/setpriv';

type Opts = Record<string, unknown> & { shell?: boolean | string; execPath?: string; execArgv?: string[]; uid?: number; gid?: number };

/**
 * setpriv's arguments up to the program: the user, its groups, no capabilities, no new privileges. With `group` (an agent
 * session's, `labib-n07`), that is the primary group and the user's own the only other one, so files stay shared
 * through the user's group as before.
 */
export function setprivArgs(user: string, group?: string): string[] {
  const groups = group ? [`--regid=${group}`, `--groups=${user}`] : [`--regid=${user}`, '--init-groups'];
  return [`--reuid=${user}`, ...groups, '--inh-caps=-all', '--ambient-caps=-all', '--no-new-privs', '--'];
}

/** The spawn environment's lease key: a session's programs run in its network group (`netHold.ts`). */
export const NET_LEASE_ENV = 'LABIB_NET_LEASE';

let leaseGroup: ((key: string) => string | undefined) | undefined;

/** whose program a spawn is, on a company's computer (`people.ts`): the secret's person, and the homes nobody else's program may have */
let people: { byKey: (key: string) => Person | undefined; homes: string } | undefined;
export function resolvePeople(p: typeof people): void {
  people = p;
}

/**
 * The person a spawn is for, and its options without the secret. A secret that names nobody throws, and so does a
 * program with a person's home and no secret: it would run as someone else.
 */
export function personOf(options: Opts | undefined): { person?: Person; options: Opts | undefined } {
  const env = options?.env as Record<string, string | undefined> | undefined;
  if (!env) return { options };
  if (!Object.prototype.hasOwnProperty.call(env, RUN_AS_ENV)) {
    if (people && env.HOME && (env.HOME + '/').startsWith(people.homes + '/')) throw new Error('labib: this program is a person\'s and was started without saying whose, so it was not started');
    return { options };
  }
  const { [RUN_AS_ENV]: key, ...rest } = env;
  const person = key ? people?.byKey(key) : undefined;
  if (!person) throw new Error('labib: this program names a person this computer does not know, so it was not started');
  // the screen and its bus are the computer's shared ones: a person's agents have no part in them
  for (const k of ['DISPLAY', 'DBUS_SESSION_BUS_ADDRESS']) delete rest[k];
  return { person, options: { ...options, env: { ...rest, USER: person.name, LOGNAME: person.name, TMPDIR: person.tmp, XDG_RUNTIME_DIR: person.tmp } } };
}

/** a person's program leaves nothing open to the others: its files are its own unless it says so */
const PRIVATE = ['/bin/sh', '-c', 'umask 077; exec "$@"', 'sh'];

/**
 * What the program loader and libc read before `setpriv` has dropped the core's rights: an agent names its terminals'
 * environment (`terminal/create`), and a library it preloaded there would run as the core. They are taken out of
 * setpriv's own environment and given back to the program by `env`, which runs after the drop.
 */
const LOADER = /^(?:LD_.*|GLIBC_TUNABLES|GCONV_PATH|LOCPATH|NLSPATH|MALLOC_.*|GETCONF_DIR|HOSTALIASES|LOCALDOMAIN|RES_OPTIONS|RESOLV_.*|TZDIR|NIS_PATH|BASH_ENV|ENV|BASH_FUNC_.*)$/;
function afterDrop(options: Opts | undefined): { give: string[]; options: Opts | undefined } {
  const env = options?.env as Record<string, string | undefined> | undefined;
  const held = env ? Object.entries(env).filter(([k, v]) => LOADER.test(k) && v !== undefined) : [];
  if (!env || !held.length) return { give: [], options };
  const rest = { ...env };
  for (const [k] of held) delete rest[k];
  return { give: ['/usr/bin/env', ...held.map(([k, v]) => `${k}=${v}`)], options: { ...options, env: rest } };
}

/** How a lease key becomes a group (`GidPool.groupOf`); undefined: none, and every key fails its spawn. */
export function resolveNetLeases(fn: ((key: string) => string | undefined) | undefined): void {
  leaseGroup = fn;
}

/**
 * The session group a spawn asks for, and its options without the key. No key: no group, the options as they are. A key
 * that names no live lease, or a group outside the pool, throws: the program would otherwise run unheld.
 */
export function sessionGroup(options: Opts | undefined): { group?: string; options: Opts | undefined } {
  const env = options?.env as Record<string, string | undefined> | undefined;
  if (!env || !Object.prototype.hasOwnProperty.call(env, NET_LEASE_ENV)) return { options };
  const { [NET_LEASE_ENV]: key, ...rest } = env;
  const group = key && leaseGroup ? leaseGroup(key) : undefined;
  if (!group || !/^labib-n(?:[0-5]\d|6[0-3])$/.test(group)) throw new Error('labib: this program belongs to an agent session whose network group has ended, so it was not started');
  return { group, options: { ...options, env: rest } };
}

function refuseIds(o: Opts | undefined): void {
  if (o && (o.uid !== undefined || o.gid !== undefined)) throw new Error('labib: a child process may not choose its own uid or gid here: it runs as the agents\' user');
}

/** `file args…` (with `options.shell`, the line a shell runs) as `user`: what `spawn` / `execFile` are called with instead */
export function asUser(shared: string, file: string, args: readonly string[], opts?: Opts): { file: string; args: string[]; options: Opts | undefined } {
  refuseIds(opts);
  const who = personOf(opts);
  const user = who.person?.name ?? shared;
  const { group, options: held } = sessionGroup(who.options);
  const { give, options } = afterDrop(held);
  const own = [...give, ...(who.person ? PRIVATE : [])];
  if (options?.shell) {
    const shell = typeof options.shell === 'string' ? options.shell : '/bin/sh';
    return { file: SETPRIV, args: [...setprivArgs(user, group), ...own, shell, '-c', [file, ...args].join(' ')], options: { ...options, shell: false } };
  }
  return { file: SETPRIV, args: [...setprivArgs(user, group), ...own, file, ...args], options };
}

/** `exec`'s command line as `user`, through the shell `exec` would use */
export function shellAsUser(shared: string, command: string, opts?: Opts): { file: string; args: string[]; options: Opts } {
  refuseIds(opts);
  const who = personOf(opts);
  const user = who.person?.name ?? shared;
  const { group, options: held } = sessionGroup(who.options);
  const { give, options } = afterDrop(held);
  const shell = typeof options?.shell === 'string' ? options.shell : '/bin/sh';
  const { shell: _drop, ...rest } = options ?? {};
  return { file: SETPRIV, args: [...setprivArgs(user, group), ...give, ...(who.person ? PRIVATE : []), shell, '-c', command], options: rest };
}

/** `fork`'s options as `user`: setpriv runs node (`execPath`), which runs the module; the IPC channel passes through */
export function forkAsUser(shared: string, opts: Opts | undefined, nodePath: string, execArgv: string[]): Opts {
  refuseIds(opts);
  const who = personOf(opts);
  const user = who.person?.name ?? shared;
  const { group, options: held } = sessionGroup(who.options);
  const { give, options } = afterDrop(held);
  return { ...options, execPath: SETPRIV, execArgv: [...setprivArgs(user, group), ...give, ...(who.person ? PRIVATE : []), options?.execPath ?? nodePath, ...(options?.execArgv ?? execArgv)] };
}

/** `[args, options, callback]` from a call to execFile / spawn, whose args and options may each be left out */
function split(rest: unknown[]): { args: string[]; options: Opts | undefined; callback: unknown } {
  const r = [...rest];
  const args = Array.isArray(r[0]) ? (r.shift() as string[]) : [];
  const options = r[0] === undefined || r[0] === null || (typeof r[0] === 'object' && !Array.isArray(r[0])) ? ((r.shift() ?? undefined) as Opts | undefined) : undefined;
  return { args, options, callback: r[0] };
}

/** uid and gid of `user` from /etc/passwd */
export function userIds(user: string, passwd = readFileSync('/etc/passwd', 'utf8')): { uid: number; gid: number } {
  for (const line of passwd.split('\n')) {
    const f = line.split(':');
    if (f[0] === user && f.length >= 4) return { uid: Number(f[2]), gid: Number(f[3]) };
  }
  throw new Error(`labib: no user ${user}`);
}

/** hand a file or folder the core made for the agents to their user (`CoreDeps.agentOwn`); its mode stays */
export function giveToAgentUser(path: string, user: string): void {
  const { uid, gid } = userIds(user);
  lchownSync(path, uid, gid);
}

/** dac_override (bit 1) among this process's effective capabilities */
export function hasDacOverride(status = readFileSync('/proc/self/status', 'utf8')): boolean {
  const hex = /^CapEff:\s*([0-9a-f]+)/m.exec(status)?.[1];
  return !!hex && (BigInt(`0x${hex}`) & 2n) === 2n;
}

/**
 * What `access(path, mode)` answers for a process holding dac_override, from the file's `stat`: reading and writing
 * always, running when any execute bit is set (or it is a folder). Throws as access does.
 */
export function accessWithOverride(stat: (p: fs.PathLike) => fs.Stats, path: fs.PathLike, mode = fs.constants.F_OK): void {
  const s = stat(path);
  if (mode & fs.constants.X_OK && !s.isDirectory() && !(s.mode & 0o111)) throw Object.assign(new Error(`EACCES: permission denied, access '${String(path)}'`), { code: 'EACCES', errno: -13, syscall: 'access', path: String(path) });
}

let honoured = false;

/**
 * Linux's access() (what `fs.access`, `accessSync`, `existsSync` and `fs.promises.access` call) checks with the real
 * user's rights and leaves capabilities out for a user other than root, so the core, which opens the agents' files with
 * dac_override, would be told it can't see them (an agent's ~/.local/share is 0700: its programs, its sign-in). Where access
 * says EACCES these answer as the kernel does for an open: from the file's stat. Only when this process has dac_override.
 */
export function honourDacOverride(): void {
  if (honoured || !hasDacOverride()) return;
  const f = fs as unknown as Record<string, unknown>;
  const orig = { access: fs.access, accessSync: fs.accessSync, existsSync: fs.existsSync, paccess: fs.promises.access, stat: fs.statSync };
  const denied = (e: unknown) => (e as NodeJS.ErrnoException)?.code === 'EACCES';
  f.accessSync = function accessSync(path: fs.PathLike, mode?: number) {
    try { orig.accessSync(path, mode); } catch (e) { if (!denied(e)) throw e; accessWithOverride(orig.stat, path, mode); }
  };
  f.access = function access(path: fs.PathLike, ...rest: unknown[]) {
    const cb = rest.pop() as (e: NodeJS.ErrnoException | null) => void;
    const mode = rest[0] as number | undefined;
    orig.access(path, mode, (e) => {
      if (!e || !denied(e)) { cb(e); return; }
      try { accessWithOverride(orig.stat, path, mode); cb(null); } catch (e2) { cb(e2 as NodeJS.ErrnoException); }
    });
  };
  f.existsSync = function existsSync(path: fs.PathLike) {
    if (orig.existsSync(path)) return true;
    try { orig.stat(path); return true; } catch { return false; }
  };
  (fs.promises as unknown as Record<string, unknown>).access = async function access(path: fs.PathLike, mode?: number) {
    try { await orig.paccess(path, mode); } catch (e) { if (!denied(e)) throw e; accessWithOverride(orig.stat, path, mode); }
  };
  syncBuiltinESMExports();
  honoured = true;
}

let installed: string | undefined;

/**
 * Put every child process of this one under `user`. Checks first that setpriv really does it (fails closed: the core does
 * not start when it can't). `USER` and `LOGNAME` become the agents' user, so the programs see who they run as.
 */
export function runChildrenAs(user: string): void {
  if (installed) {
    if (installed !== user) throw new Error(`labib: children already run as ${installed}`);
    return;
  }
  const orig = { spawn: cp.spawn, spawnSync: cp.spawnSync, execFile: cp.execFile, execFileSync: cp.execFileSync, exec: cp.exec, execSync: cp.execSync, fork: cp.fork };
  const { uid } = userIds(user);
  let seen: string;
  try {
    seen = orig.execFileSync(SETPRIV, [...setprivArgs(user), '/bin/sh', '-c', 'id -u; grep ^CapEff /proc/self/status'], { encoding: 'utf8', timeout: 10_000 });
  } catch (e) {
    throw new Error(`labib: cannot start programs as ${user} (${SETPRIV}): ${e instanceof Error ? e.message : String(e)}`);
  }
  const [id, caps] = seen.trim().split('\n');
  if (Number(id) !== uid || !/^CapEff:\s*0+$/.test(caps ?? '')) throw new Error(`labib: setpriv did not run as ${user} without capabilities (${seen.trim()})`);

  const c = cp as unknown as Record<string, unknown>;
  c.spawn = function spawn(file: string, ...rest: unknown[]) {
    const { args, options } = split(rest);
    const r = asUser(user, file, args, options);
    return orig.spawn(r.file, r.args, (r.options ?? {}) as cp.SpawnOptions);
  };
  c.spawnSync = function spawnSync(file: string, ...rest: unknown[]) {
    const { args, options } = split(rest);
    const r = asUser(user, file, args, options);
    return orig.spawnSync(r.file, r.args, (r.options ?? {}) as cp.SpawnSyncOptions);
  };
  const execFile = function execFile(file: string, ...rest: unknown[]) {
    const { args, options, callback } = split(rest);
    const r = asUser(user, file, args, options);
    return (orig.execFile as (...a: unknown[]) => cp.ChildProcess)(r.file, r.args, r.options ?? {}, ...(callback ? [callback] : []));
  };
  c.execFile = execFile;
  c.execFileSync = function execFileSync(file: string, ...rest: unknown[]) {
    const { args, options } = split(rest);
    const r = asUser(user, file, args, options);
    return (orig.execFileSync as (...a: unknown[]) => unknown)(r.file, r.args, r.options ?? {});
  };
  const exec = function exec(command: string, ...rest: unknown[]) {
    const options = typeof rest[0] === 'function' ? undefined : (rest[0] as Opts | undefined);
    const callback = typeof rest[0] === 'function' ? rest[0] : rest[1];
    const r = shellAsUser(user, command, options ?? undefined);
    return (orig.execFile as (...a: unknown[]) => cp.ChildProcess)(r.file, r.args, r.options, ...(callback ? [callback] : []));
  };
  c.exec = exec;
  c.execSync = function execSync(command: string, options?: Opts) {
    const r = shellAsUser(user, command, options);
    return (orig.execFileSync as (...a: unknown[]) => unknown)(r.file, r.args, r.options);
  };
  c.fork = function fork(modulePath: string, ...rest: unknown[]) {
    const { args, options } = split(rest);
    return orig.fork(modulePath, args, forkAsUser(user, options, process.execPath, process.execArgv) as cp.ForkOptions);
  };
  // util.promisify(execFile / exec) resolves to { stdout, stderr } through these; the originals' own would skip the wrap
  for (const fn of [execFile, exec]) {
    Object.defineProperty(fn, promisify.custom, {
      value: (...a: unknown[]) => {
        let child: cp.ChildProcess | undefined;
        const p = new Promise((resolve, reject) => {
          child = (fn as (...x: unknown[]) => cp.ChildProcess)(...a, (err: (Error & { stdout?: unknown; stderr?: unknown }) | null, stdout: unknown, stderr: unknown) => {
            if (err) { err.stdout = stdout; err.stderr = stderr; reject(err); } else resolve({ stdout, stderr });
          });
        }) as Promise<unknown> & { child?: cp.ChildProcess };
        p.child = child;
        return p;
      },
    });
  }
  syncBuiltinESMExports();
  process.env.USER = user;
  process.env.LOGNAME = user;
  installed = user;
}

/**
 * Labib's side of labib-sleeper: where it is, where its files go, starting it as Labib quits, and finding a running one
 * when Labib starts (by the person, or woken by it) so it steps aside before Labib takes its port.
 *
 * Files, all in `<dataDir>/hibernate/` (0600, the folder 0700):
 *   wake-plan.json   written by Labib, read and deleted by the sleeper as it starts (Telegram tokens, the relay key)
 *   sleeper.json     the lock file: the sleeper's pid, control socket and port (the sleeper writes and removes it)
 *   sleeper.sock     the control socket (or one under $XDG_RUNTIME_DIR when the data folder's path is too long)
 *   woke.json        why it woke Labib (the "Labib was resting" notice); Labib reads and deletes it
 *   labib-sleeper    the copy that runs (an AppImage's own goes away with its mount); it deletes itself as it starts
 *   tray-icon.argb   the tray icon's picture, raw
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createConnection, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export const SLEEPER_NAME = 'labib-sleeper';
/** a Unix socket's path must fit in sun_path (108 bytes on Linux, 104 on macOS) */
const SOCKET_PATH_MAX = 100;

export interface RestPlaces {
  stateDir: string;
  plan: string;
  lock: string;
  woke: string;
  socket: string;
  binary: string;
  icon: string;
}

export function restPlaces(dataDir: string, env: Record<string, string | undefined> = process.env): RestPlaces {
  const stateDir = join(dataDir, 'hibernate');
  let socket = join(stateDir, 'sleeper.sock');
  if (Buffer.byteLength(socket) > SOCKET_PATH_MAX) {
    const tag = createHash('sha256').update(dataDir).digest('hex').slice(0, 12);
    socket = join(env.XDG_RUNTIME_DIR || tmpdir(), `labib-sleeper-${tag}.sock`);
  }
  return {
    stateDir,
    plan: join(stateDir, 'wake-plan.json'),
    lock: join(stateDir, 'sleeper.json'),
    woke: join(stateDir, 'woke.json'),
    socket,
    binary: join(stateDir, SLEEPER_NAME),
    icon: join(stateDir, 'tray-icon.argb'),
  };
}

export interface LocateSleeper {
  env?: Record<string, string | undefined>;
  resourcesPath?: string;
  execPath?: string;
  /** a checkout's labib/vmd folder (development builds) */
  devRoot?: string;
  platform?: string;
  exists?: (p: string) => boolean;
}

/** Where labib-sleeper is, best first: `LABIB_SLEEPER`, the package's `lib/labib/`, a development build. */
export function sleeperCandidates(o: LocateSleeper = {}): string[] {
  const env = o.env ?? process.env;
  const out: string[] = [];
  if (env.LABIB_SLEEPER) out.push(env.LABIB_SLEEPER);
  const resources = o.resourcesPath ?? (process as { resourcesPath?: string }).resourcesPath;
  const exec = o.execPath ?? process.execPath;
  if (resources) out.push(join(resources, 'lib', 'labib', SLEEPER_NAME));
  if (exec) out.push(join(dirname(exec), 'lib', 'labib', SLEEPER_NAME), join(dirname(exec), 'resources', 'lib', 'labib', SLEEPER_NAME));
  if (o.devRoot) {
    out.push(join(o.devRoot, 'dist', 'lib', 'labib', SLEEPER_NAME));
    for (const t of ['x86_64-unknown-linux-musl', 'aarch64-unknown-linux-musl']) out.push(join(o.devRoot, 'target', t, 'release', SLEEPER_NAME));
    out.push(join(o.devRoot, 'target', 'release', SLEEPER_NAME), join(o.devRoot, 'target', 'debug', SLEEPER_NAME));
  }
  return out;
}

/** The sleeper for this copy of Labib; undefined where there is none (macOS and Windows for now, a build without it). */
export function locateSleeper(o: LocateSleeper = {}): string | undefined {
  if ((o.platform ?? process.platform) !== 'linux') return undefined;
  const exists = o.exists ?? existsSync;
  return sleeperCandidates(o).find((p) => exists(p));
}

/**
 * How the sleeper starts Labib again: an AppImage by its own file (`$APPIMAGE`, never the mount, which is gone by then),
 * an installed Labib by its program, a development build as `electron <app>`; always `--hidden`.
 */
export function launchOf(o: { env?: Record<string, string | undefined>; execPath: string; packaged: boolean; appPath: string; home: string }): { command: string; args: string[]; cwd: string } {
  const env = o.env ?? process.env;
  if (env.APPIMAGE) return { command: env.APPIMAGE, args: ['--hidden'], cwd: o.home };
  if (o.packaged) return { command: o.execPath, args: ['--hidden'], cwd: o.home };
  return { command: o.execPath, args: [o.appPath, '--hidden'], cwd: o.home };
}

/**
 * The environment the sleeper (and so the next Labib) gets: this one without what the AppImage's runtime and Electron
 * set for this run (its mount goes away when Labib quits; the next AppImage sets its own).
 */
export function sleeperEnv(env: Record<string, string | undefined> = process.env): Record<string, string> {
  const mount = env.APPDIR;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) continue;
    if (['APPDIR', 'APPIMAGE', 'ARGV0', 'OWD', 'ELECTRON_RUN_AS_NODE', 'ORIGINAL_XDG_CURRENT_DESKTOP', 'CHROME_DESKTOP', 'GIO_LAUNCHED_DESKTOP_FILE_PID'].includes(k)) continue;
    if (mount && v.includes(mount)) {
      // a list of paths (PATH, LD_LIBRARY_PATH, XDG_DATA_DIRS): only the mount's entries go
      const kept = v.split(':').filter((p) => p && !p.includes(mount));
      if (kept.length) out[k] = kept.join(':');
      continue;
    }
    out[k] = v;
  }
  if (env.ORIGINAL_XDG_CURRENT_DESKTOP) out.XDG_CURRENT_DESKTOP = env.ORIGINAL_XDG_CURRENT_DESKTOP;
  return out;
}

/** Copies the sleeper out of the package (an AppImage's mount) and checks that the copy runs here. */
export function prepareSleeper(source: string, places: RestPlaces): string {
  mkdirSync(places.stateDir, { recursive: true, mode: 0o700 });
  copyFileSync(source, places.binary);
  chmodSync(places.binary, 0o700);
  const r = spawnSync(places.binary, ['--version'], { encoding: 'utf8', timeout: 5000 });
  if (r.status !== 0 || !r.stdout.startsWith(SLEEPER_NAME)) {
    rmSync(places.binary, { force: true });
    throw new Error(`labib-sleeper doesn't run here (${r.error?.message ?? (r.stderr || `exit ${r.status}`)})`);
  }
  return places.binary;
}

export function writePrivate(path: string, text: string | Uint8Array): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = `${path}.tmp`;
  rmSync(tmp, { force: true });
  writeFileSync(tmp, text, { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, path);
}

/** Starts the sleeper on the plan, in a session of its own; Labib quits right after. */
export function startSleeper(binary: string, places: RestPlaces, env: Record<string, string>): number | undefined {
  const child = spawn(binary, ['--plan', places.plan, '--unlink-self'], { detached: true, stdio: 'ignore', env, cwd: '/' });
  child.unref();
  return child.pid;
}

interface Lock { pid?: number; socket?: string; port?: number }

function readLock(path: string): Lock | null {
  try { return JSON.parse(readFileSync(path, 'utf8')) as Lock; } catch { return null; }
}

function alive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; }
}

/** The process is a labib-sleeper (a pid from an old lock file may be someone else's by now). */
function isSleeper(pid: number): boolean {
  try { return readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').some((a) => a.endsWith(SLEEPER_NAME)); } catch { return process.platform !== 'linux'; }
}

function ask(socket: string, line: string, ms: number): Promise<string | null> {
  return new Promise((resolve) => {
    let out = '';
    const c = createConnection(socket);
    const done = (v: string | null) => { clearTimeout(t); c.destroy(); resolve(v); };
    const t = setTimeout(() => done(null), ms);
    c.on('connect', () => c.write(`${line}\n`));
    c.on('data', (d) => { out += d.toString(); if (out.includes('\n')) done(out.trim()); });
    c.on('error', () => done(null));
    c.on('close', () => done(out.trim() || null));
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitGone(pid: number, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (!alive(pid)) return true; await sleep(25); }
  return !alive(pid);
}

/** Whether nothing listens on `port` now (a quick bind on every address). */
export function portFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = createServer();
    s.once('error', () => resolve(false));
    s.listen({ port, host: '::' }, () => s.close(() => resolve(true)));
  });
}

export interface StepAside {
  /** a sleeper was running and is gone now */
  stopped: boolean;
  /** why it woke Labib, when it did (`woke.json`) */
  woke?: string;
  /** what was left by one that was killed or crashed */
  stale: boolean;
}

/**
 * Before Labib takes its port: a sleeper still running is asked to exit (its control socket), then made to (SIGTERM,
 * SIGKILL), and its port waited for; what a dead one left behind goes. Returns whether Labib was resting.
 */
export async function stepAside(places: RestPlaces, o: { log?: (m: string) => void; portWaitMs?: number } = {}): Promise<StepAside> {
  const log = o.log ?? (() => undefined);
  let woke: string | undefined;
  try { woke = (JSON.parse(readFileSync(places.woke, 'utf8')) as { reason?: string }).reason; } catch { /* none */ }
  const lock = readLock(places.lock);
  let stopped = false;
  let stale = false;
  if (lock?.pid && alive(lock.pid) && isSleeper(lock.pid)) {
    const answer = await ask(lock.socket ?? places.socket, 'exit', 2000);
    if (!answer?.startsWith('ok')) log(`hibernate: the sleeper (pid ${lock.pid}) didn't answer; ending it`);
    if (!(await waitGone(lock.pid, answer ? 5000 : 500))) {
      try { process.kill(lock.pid, 'SIGTERM'); } catch { /* gone */ }
      if (!(await waitGone(lock.pid, 2000))) { try { process.kill(lock.pid, 'SIGKILL'); } catch { /* gone */ } await waitGone(lock.pid, 1000); }
    }
    stopped = true;
    log(`hibernate: the sleeper (pid ${lock.pid}) stepped aside`);
    if (lock.port) {
      const end = Date.now() + (o.portWaitMs ?? 5000);
      while (!(await portFree(lock.port)) && Date.now() < end) await sleep(50);
    }
  } else if (lock || existsSync(places.plan)) {
    stale = true;
    log('hibernate: a sleeper that is no longer running left its files; removing them');
  }
  for (const f of [places.lock, places.plan, places.woke, places.binary, places.icon, lock?.socket ?? places.socket]) rmSync(f, { force: true });
  return { stopped, stale, ...(woke ? { woke } : {}) };
}

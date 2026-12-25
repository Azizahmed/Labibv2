import { isIP } from 'node:net';
import { randomBytes, createHash } from 'node:crypto';
import { createReadStream, type ReadStream } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { HostdConfig } from './config';
import { DockerError, type ContainerInspect, type ContainerSpec, type Docker, type DockerEvent } from './docker';
import { HostdError } from './errors';
import * as offsite from './offsite';
import { Grants, Ops, ROOM_LEFT_BYTES, SHA_RE, hashFile, pull, roomFor, sourceUrl, type Op } from './transfer';

/**
 * The computers on this host. Docker is the only state: each computer is a container `lc-<id>` labelled with its id, its
 * host port and its idempotency key, with its files on the volume `labib-c-<id>` (mounted at /data: labib's home, the bots'
 * folders and the core's data; see labib/images/computer/setup.sh). Backups are tar archives of that volume under BACKUP_DIR/<id>/.
 */

export type Status = 'creating' | 'running' | 'paused' | 'stopped' | 'failed';
/** `diskGb`: the disk quota its volume was made with (null: no limit, DISK_LIMIT=none or a computer made before) */
export interface ComputerView { id: string; status: Status; publicUrl: string; cpu: number; memoryMb: number; diskGb: number | null }
export interface Backup { id: string; kind: 'nightly' | 'manual'; createdAt: number; sizeBytes: number }
export interface CreateRequest { idempotencyKey: string; cpu: number; memoryMb: number; /** the plan's disk (GB); omitted by an older backend: MAX_DISK_GB */ diskGb?: number; port: number; env: Record<string, string>;
  /** a computer moving here keeps the id it has on its old host, so that its old address differs by its domain only */
  id?: string;
  /** false: made but never started, for a computer moving here (an empty one must not run: it would tell the backend it has no devices) */
  start?: boolean;
  /** the full names it had on other hosts (`<id>.<their domain>`), answered here once their DNS points here */
  aliases?: string[];
}
/** an archive made for a move: what the receiving host is told to expect; `contentBytes`: what it takes unpacked */
export interface Export { backup: Backup; sizeBytes: number; sha256: string; contentBytes: number | null }

export { HostdError };

/** a copy off this server: what the backend sends for every piece of work on one (offsite.ts). `about`: its own id of the computer */
export interface OffsiteJob { key: string; about: string; secret: string; limitMs: number }
export interface OffsiteCopy extends OffsiteJob { url: string; storedBytes: number; sizeBytes: number; sha256: string }

const LABEL = { computer: 'labib.computer', port: 'labib.port', gateway: 'labib.gateway', idem: 'labib.idem', job: 'labib.job', disk: 'labib.disk', aliases: 'labib.aliases' } as const;
const ID_RE = /^[a-z][a-z0-9]{11}$/;
const BACKUP_RE = /^(nightly|manual)-(\d{8}T\d{6})(\d{3})?$/;
const ENV_KEY_RE = /^LABIB_[A-Z0-9_]{1,60}$/;
const OP_KEY_RE = /^[a-zA-Z0-9_-]{1,80}$/;
/** a computer's full name: its id under a domain (nginx and the certificates are given it as it is) */
const NAME_RE = /^[a-z][a-z0-9]{11}(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?){2,8}$/;
/** most old names one computer keeps (it moved that many times); the oldest go */
const ALIASES_MAX = 10;

/**
 * The only Linux capabilities a computer keeps (every other one is dropped): what `labib-computer start` needs as root to
 * set the machine up and hand each service its user (labib/images/computer/labib-computer):
 *  - CHOWN, FOWNER, DAC_OVERRIDE: give /data's folders to labib and labib-core and set their ACLs (on a gVisor volume, which
 *    has none: group labib and setgid, set with labib among root's groups, so no FSETID is needed);
 *  - SETUID, SETGID, SETPCAP: `setpriv` starts every service as labib or labib-core, with a bounding set of only the core's
 *    six (setuid, setgid, kill, dac_override, chown, fowner);
 *  - KILL: the core stops the agents' programs (another user's).
 */
export const COMPUTER_CAPS: readonly string[] = ['CHOWN', 'DAC_OVERRIDE', 'FOWNER', 'SETUID', 'SETGID', 'SETPCAP', 'KILL'];
/**
 * What a computer keeps as well under gVisor only: `labib-computer start` writes the network hold's rules with them
 * (docs/design/network-hold.md; gVisor's netstack wants both, and its runtime the `--net-raw` flag: README, "gVisor"), then
 * drops them from every service's bounding set. They act on gVisor's own netstack, inside the sandbox. Never under `runc`,
 * where they would reach the host kernel's network code (§9.6): the hold is then off and the app says what isn't held.
 */
export const NET_CAPS: readonly string[] = ['NET_ADMIN', 'NET_RAW'];
/** a gVisor runtime: `runsc`, or one registered under its own name with other flags (`runsc-net`) */
export const isGvisor = (runtime: string): boolean => /^runsc(?:[-_.]|$)/.test(runtime);
/** the capabilities a computer gets under `runtime` */
export const computerCaps = (runtime: string): string[] => [...COMPUTER_CAPS, ...(isGvisor(runtime) ? NET_CAPS : [])];
/** what a backup or restore job (tar as root on the volume, no network) keeps: read anything, and put owners and modes back */
export const JOB_CAPS: readonly string[] = ['CHOWN', 'DAC_OVERRIDE', 'FOWNER', 'FSETID'];
/** a computer's DNS servers when neither HOSTD_DNS nor the host names one it can use */
export const DEFAULT_DNS: readonly string[] = ['1.1.1.1', '9.9.9.9'];

/**
 * The DNS servers computers under gVisor get, and where they came from: `HOSTD_DNS` when set (every entry an IP address,
 * or it is refused), else the host's resolv.conf less loopback and link-local servers (a local stub such as
 * systemd-resolved's 127.0.0.53 isn't reachable from a computer), else `DEFAULT_DNS`. At most three (glibc reads three).
 */
export function computerDns(setting: string | undefined, resolvConf = ''): { servers: string[]; from: 'HOSTD_DNS' | 'host' | 'default' } {
  const usable = (a: string) => isIP(a) !== 0 && !/^127\./.test(a) && a !== '::1' && !/^0\./.test(a) && !/^fe80:/i.test(a) && !/^169\.254\./.test(a);
  if (setting?.trim()) {
    const list = setting.split(/[\s,]+/).filter(Boolean);
    const bad = list.filter((a) => isIP(a) === 0);
    if (bad.length) throw new Error(`Bad configuration:\n - HOSTD_DNS: not an IP address: ${bad.join(', ')}`);
    return { servers: [...new Set(list)].slice(0, 3), from: 'HOSTD_DNS' };
  }
  const host = [...resolvConf.matchAll(/^\s*nameserver\s+(\S+)/gm)].map((m) => m[1]!.replace(/%.*$/, '')).filter(usable);
  // IPv4 first: a computer often has no IPv6 route
  const sorted = [...new Set(host)].sort((a, b) => isIP(a) - isIP(b)).slice(0, 3);
  return sorted.length ? { servers: sorted, from: 'host' } : { servers: [...DEFAULT_DNS], from: 'default' };
}

/** the network option that stops containers on one bridge from reaching each other */
export const ICC_OPTION = 'com.docker.network.bridge.enable_icc';

/** after a wake on a knock fails (the host short of memory, the computer not answering), knocks wait this long before another try */
export const KNOCK_RETRY_MS = 30_000;

/**
 * The requests that wake a sleeping computer when they knock on its address: the apps' end-to-end channel (`/secure`, which
 * the desktop and the phone open straight to `https://<id>.c.labib.bot`) and Telegram's webhook deliveries (`/telegram/…`,
 * apps/desktop/src/main/core/services/telegramRunner.ts) and the other chat channels' (`/hooks/<platform>/<channel>`:
 * WhatsApp and Teams, gateway.ts `CHAT_HOOKS_PATH`). AppuBot's clients take it that opening these wakes the computer, as
 * Agent37's and CranL's public addresses do. A shared page's link (`/p/<key>`, labib/packages/share: exactly 43 base64url
 * characters) wakes it too, so a visitor finds the page a few seconds later; whether the key is real only the computer
 * knows, so a well-formed one is enough here, as `/secure` is (the knocks' own limit per computer still holds). Anything
 * else (a scanner asking for `/`, `/favicon.ico` or a short `/p/x`) leaves it asleep.
 */
export const SHARED_PAGE_PATH = /^\/p\/[A-Za-z0-9_-]{43}$/;
/** a knocked path as hostd logs it: a shared page's key is the link's whole secret, so it is never written */
export function loggedPath(path: string): string { return SHARED_PAGE_PATH.test(path) || path.startsWith('/p/') ? '/p/…' : path.slice(0, 40); }
export function wakesFor(path: string): boolean { return path === '/secure' || path.startsWith('/telegram/') || /^\/hooks\/[a-z]+\/[^/]+/.test(path) || SHARED_PAGE_PATH.test(path); }

/** what a knock on a computer's address found: `waking` (a start is under way), or why it does not wake */
export type Knock = 'waking' | 'asleep' | 'stopped' | 'not_ready' | 'unknown';

/**
 * What a backup leaves out: the agents' programs and caches, which the computer downloads again by itself (paths below
 * /data, as tar sees them with `-C /data .`). Sign-ins and the people's data are never in this list: /data/home/.claude,
 * .claude.json, .codex, .config, .labib/profiles, .labib/members, /data/workspace and /data/core stay in.
 *  - home/.local/share/claude: Claude Code's programs; the core installs it again at its start (`agentSetup.start()`,
 *    apps/desktop/src/main/core/services/agentSetup.ts, called from core/app.ts);
 *  - home/.claude/downloads: the program its installer is fetching or left behind when it was cut off (156 MB, seen 2026-12-25);
 *  - home/.labib/free-agent: OpenCode's programs; `freeAgent.start()` (services/freeAgent.ts) installs it again;
 *  - home/.local/share/opencode/{bin,log,snapshot,tool-output,node_modules,cache}: its downloaded tools and logs (its
 *    auth.json and opencode.db stay: sign-in and history);
 *  - home/.labib/agents: Codex, Copilot and the registry agents' programs (installed again from Settings > Agents);
 *  - home/.labib/{agent-tmp,agent-probe,login-links,voice-models}: scratch, probes, one-time links, downloaded voice models;
 *  - home/.cache, home/.npm: caches.
 */
export const BACKUP_EXCLUDES: readonly string[] = [
  './home/.local/share/claude',
  './home/.claude/downloads',
  './home/.labib/free-agent',
  './home/.local/share/opencode/bin',
  './home/.local/share/opencode/log',
  './home/.local/share/opencode/snapshot',
  './home/.local/share/opencode/tool-output',
  './home/.local/share/opencode/node_modules',
  './home/.local/share/opencode/cache',
  './home/.labib/agents',
  './home/.labib/agent-tmp',
  './home/.labib/agent-probe',
  './home/.labib/login-links',
  './home/.labib/voice-models',
  './home/.cache',
  './home/.npm',
  './home/.local/share/pnpm/store',
  './home/.config/chromium/Default/Cache',
  './home/.config/chromium/Default/Code Cache',
  './home/.config/chromium/Default/GPUCache',
  './core/.labib/logs',
  './core/.labib/files/.incoming',
  './core/.share-group-v1',
];

/** how a backup job says that it wrote nothing: the files might not fit, or they couldn't be measured (tar ends with 0 to 2, a killed job with 128 and more) */
export const EXIT_NO_ROOM = 75;
export const EXIT_NOT_MEASURED = 76;

/**
 * The script a backup job runs. tar's exit code 1 means "some file changed while it was read": normal on a computer that is
 * running, so the archive counts; anything higher (killed, disk full) removes the half-written `.part` and fails.
 */
export function backupScript(bid: string, o: { fast?: boolean; /** the most the archive may take (KiB): measured first, and nothing is written when it might take more */ roomKb?: number } = {}): string {
  const part = `/backups/${bid}.tar.gz.part`;
  const quote = (s: string) => (/[\s'"]/.test(s) ? `'${s.replace(/'/g, "'\\''")}'` : s);
  const excludes = BACKUP_EXCLUDES.map((e) => `--exclude=${quote(e)}`).join(' ');
  // du leaves out what tar does. An archive is at most what the files take on the disk, a little more when nothing in them packs
  const first = o.roomKb === undefined ? '' : `n=$(cd /data && du -sk ${excludes} . 2>/dev/null | cut -f1); case "$n" in ''|*[!0-9]*) exit ${EXIT_NOT_MEASURED};; esac; [ $((n + n / 20)) -le ${Math.floor(o.roomKb)} ] || exit ${EXIT_NO_ROOM}; `;
  return `${first}${o.fast ? `tar -I 'gzip -1' --totals -cf ${part}` : `tar -czf ${part}`} --anchored ${excludes} -C /data . ${o.fast ? `2> /backups/${bid}.totals.part ` : ''}; rc=$?; if [ "$rc" -le 1 ]; then mv ${part} /backups/${bid}.tar.gz; else rm -f ${part}; exit "$rc"; fi`;
}

/**
 * A computer that moved here holds still until the backend has told it what it may do: the core reads this file at its start
 * (apps/headless/src/start.ts) and, when it can't ask, keeps its agents, routines and channels off. Its old copy may not be
 * out of the way yet.
 */
export const HOLD_FILE = '/data/core/.labib/hold-until-told';
/**
 * The processor its programs were built for: on another one, or where backups leave programs out, the core installs them
 * again by itself (apps/desktop/src/main/core/services/agentSetup.ts, `comeBack`).
 */
export const PROGRAMS_FROM_FILE = '/data/core/.labib/programs-from';

/** the script that puts an archive into a new computer's empty volume, then reads both again and compares every file */
export function fillScript(bid: string, arch: string): string {
  const a = `/backups/${bid}.tar.gz`;
  return `find /data -mindepth 1 -delete && tar -xzf ${a} -C /data && tar -dzf ${a} -C /data && rm -f /data/core/.share-group-v1 && mkdir -p ${HOLD_FILE.slice(0, HOLD_FILE.lastIndexOf('/'))} && : > ${HOLD_FILE} && echo ${arch} > ${PROGRAMS_FROM_FILE}`;
}

export interface HostdDeps {
  /** the download of another host's archive (tests) */
  fetch?: typeof fetch;
  docker: Docker;
  /** does the computer's gateway answer (inside the Docker network)? */
  probe?: (url: string) => Promise<boolean>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** the host's MemAvailable in MiB (the watchdog) */
  memAvailableMb?: () => Promise<number | null>;
  /** does the host wait for a restart to finish a system update (`hostReboot`)? null: it doesn't say */
  rebootRequired?: () => Promise<boolean | null>;
  /** the bytes free on the disk of this folder (`roomFor`) */
  room?: (dir: string) => Promise<number>;
  log?: (line: string) => void;
  /** the DNS servers computers under gVisor get (`computerDns`; main.ts reads the host's resolv.conf for it) */
  dns?: string[];
  /** how long a store may stand still, and the first wait before another try (tests) */
  store?: { stallMs?: number; retryMs?: number };
}

const defaultProbe = async (url: string): Promise<boolean> => {
  try { return (await fetch(url, { signal: AbortSignal.timeout(5_000) })).ok; } catch { return false; }
};

/** what a computer opened only for a copy is counted as: Labib without agents takes about half of it (measured 2026-12-22), and the watchdog still guards the host */
const COPY_MEMORY_MB = 1024;

/**
 * What the host's own service leaves for hostd to read (deploy/labib-nginx-sync, HOST_DIR): `yes` or `no`, written again
 * every minute. Older than this, or not there (Alpine has no such mark, or the service isn't up to date): not known.
 */
const REBOOT_STALE_MS = 60 * 60_000;
export async function hostReboot(dir: string, now = Date.now()): Promise<boolean | null> {
  try {
    const file = join(dir, 'reboot-required');
    if (now - (await stat(file)).mtimeMs > REBOOT_STALE_MS) return null;
    const said = (await readFile(file, 'utf8')).trim();
    return said === 'yes' ? true : said === 'no' ? false : null;
  } catch { return null; }
}

/** how far back Docker's events are read again at each look, so one that came between two looks, or while hostd was updated, isn't missed */
const EVENTS_BACK_MS = 10 * 60_000;
/** a restart for want of memory: Docker tells `oom`, then `die` within a second (seen 2026-12-25), then `start` after a wait of at most a minute */
const OOM_DIE_MS = 10_000;
const OOM_START_MS = 2 * 60_000;
/** `/v1/info` names such a restart for this long: the backend asks every minute */
const OOM_KEPT_MS = 24 * 60 * 60_000;

/**
 * The computers that ran out of memory and were started again by Docker, and when they ended, from Docker's events (oldest
 * first). A crash, a `docker stop` and a kill end a container without `oom`; under runc one program can be killed for
 * memory while the computer goes on, which is an `oom` without `die`. Neither is counted.
 */
export function memoryRestarts(events: readonly DockerEvent[]): Map<string, number> {
  const out = new Map<string, number>();
  const last = new Map<string, { oom?: number; died?: number }>();
  for (const e of events) {
    const id = e.labels[LABEL.computer] ?? '';
    if (!ID_RE.test(id) || e.labels[LABEL.job] !== undefined) continue;
    const l = last.get(e.container) ?? {};
    if (e.action === 'oom') last.set(e.container, { oom: e.at });
    else if (e.action === 'die') last.set(e.container, l.oom !== undefined && e.at - l.oom <= OOM_DIE_MS ? { died: e.at } : {});
    else if (e.action === 'start') {
      if (l.died !== undefined && e.at - l.died <= OOM_START_MS) out.set(id, l.died);
      last.delete(e.container);
    }
  }
  return out;
}

export class Hostd {
  private docker: Docker;
  private probe: (url: string) => Promise<boolean>;
  private sleep: (ms: number) => Promise<void>;
  private now: () => number;
  private log: (line: string) => void;
  private dns: string[];
  /** one operation at a time per computer, and one create at a time (ports and the count) */
  private locks = new Map<string, Promise<unknown>>();
  /** the backup running now, per computer (a second request joins it) */
  private flights = new Map<string, Promise<Backup>>();
  /** the wake a knock started, per computer (later knocks join it), and when the last one failed */
  private wakes = new Map<string, Promise<void>>();
  private wakeFailedAt = new Map<string, number>();
  /** a move's long pieces of work (export, import, fill), and the downloads allowed */
  readonly ops: Ops;
  private grants: Grants;
  /** the copies going to or coming from the store now, so that a computer deleted meanwhile ends its own */
  private copying = new Set<{ id: string; stop: AbortController }>();
  /** the last time each computer ran out of memory and was started again (`memoryTick`) */
  private outOfMemory = new Map<string, number>();
  private eventsRefused = false;

  constructor(private c: HostdConfig, private d: HostdDeps) {
    this.docker = d.docker;
    this.probe = d.probe ?? defaultProbe;
    this.sleep = d.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.now = d.now ?? Date.now;
    this.log = d.log ?? ((l) => console.log(`${new Date().toISOString()} ${l}`));
    this.dns = d.dns ?? computerDns(c.HOSTD_DNS).servers;
    this.ops = new Ops(this.now);
    this.grants = new Grants(this.now);
  }

  private serial<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(key) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    const settled = next.then(() => undefined, () => undefined);
    this.locks.set(key, settled);
    void settled.then(() => { if (this.locks.get(key) === settled) this.locks.delete(key); });
    return next;
  }

  /* --------------------------------------------------------------- helpers */

  private name(id: string): string { return `lc-${id}`; }
  private volume(id: string): string { return `labib-c-${id}`; }
  publicUrl(id: string): string { return `https://${id}.${this.c.COMPUTER_DOMAIN}`; }

  /**
   * A computer in idle sleep (`pause`, or stopped by the watchdog) has a marker file `BACKUP_DIR/.asleep/<id>`: a knock on
   * its address may wake it. One stopped for its plan (`stop`: on hold, plan ended) has none and stays stopped until the
   * backend starts it. The marker outlives a restart of hostd; `start`, `stop`, `rebuild` and `delete` remove it.
   */
  private asleepFile(id: string): string { return join(this.c.BACKUP_DIR, '.asleep', id); }
  private async markAsleep(id: string, asleep: boolean): Promise<void> {
    if (!asleep) { await rm(this.asleepFile(id), { force: true }); return; }
    await mkdir(join(this.c.BACKUP_DIR, '.asleep'), { recursive: true });
    await writeFile(this.asleepFile(id), `${new Date(this.now()).toISOString()}\n`);
  }
  async isAsleep(id: string): Promise<boolean> {
    if (!ID_RE.test(id)) return false;
    try { await stat(this.asleepFile(id)); return true; } catch { return false; }
  }

  /**
   * A computer that moved to another host has a file `BACKUP_DIR/.moved/<id>` with its new address: this host never starts
   * the copy it keeps, and nginx passes what still comes to the old address on to the new one (`moved.map`). It outlives
   * the copy itself, and ends only when the backend says so (the move is undone).
   */
  private movedFile(id: string): string { return join(this.c.BACKUP_DIR, '.moved', id); }
  async movedTo(id: string): Promise<string | null> {
    if (!ID_RE.test(id)) return null;
    try { return (await readFile(this.movedFile(id), 'utf8')).trim() || null; } catch (e) {
      // unreadable is not "no": a copy that may live elsewhere must not start
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  }
  private async notMoved(id: string): Promise<void> {
    if (await this.movedTo(id)) throw new HostdError(409, 'moved', 'This computer moved to another host; the copy here is only kept.');
  }
  setMoved(id: string, to: string | null): Promise<void> {
    return this.serial(id, async () => {
      this.check(id);
      if (to === null) await rm(this.movedFile(id), { force: true });
      else {
        const name = to.startsWith('https://') ? to.slice(8) : '';
        if (!NAME_RE.test(name) || !name.startsWith(`${id}.`) || to === this.publicUrl(id)) throw new HostdError(400, 'invalid', 'to must be this computer’s https address on another host.');
        const i = await this.docker.inspect(this.name(id));
        if (i?.State.Running) throw new HostdError(409, 'running', 'The computer is running here: stop it first.');
        await mkdir(join(this.c.BACKUP_DIR, '.moved'), { recursive: true });
        const tmp = `${this.movedFile(id)}.tmp`;
        await writeFile(tmp, `${to}\n`);
        await rename(tmp, this.movedFile(id));
        await this.markAsleep(id, false);
      }
      await this.writeMap();
      this.log(to ? `${id} moved: its address here goes on to ${to}` : `${id}: no longer marked as moved`);
    });
  }

  private check(id: string): void { if (!ID_RE.test(id)) throw new HostdError(404, 'not_found', 'No such computer.'); }

  private async must(id: string): Promise<ContainerInspect> {
    this.check(id);
    const i = await this.docker.inspect(this.name(id));
    if (!i || i.Config.Labels?.[LABEL.computer] !== id) throw new HostdError(404, 'not_found', 'No such computer.');
    return i;
  }

  private view(id: string, i: ContainerInspect, status?: Status): ComputerView {
    const s = i.State.Status;
    const mapped: Status = s === 'running' || s === 'restarting' ? 'running' : s === 'created' ? 'creating' : s === 'dead' ? 'failed' : 'stopped';
    const disk = Number(i.Config.Labels?.[LABEL.disk] ?? 0);
    return {
      id, status: status ?? mapped, publicUrl: this.publicUrl(id), cpu: (i.HostConfig.NanoCpus ?? 0) / 1e9, memoryMb: Math.round((i.HostConfig.Memory ?? 0) / 1048576),
      diskGb: Number.isInteger(disk) && disk > 0 ? disk : null,
    };
  }

  /**
   * The size asked for, exactly: a computer is its plan's size (labib/server/src/plans.ts). Above one of this host's
   * safety caps it is refused, never cut down, so what the app shows is what the computer has.
   */
  private limits(cpu: number, memoryMb: number): { cpu: number; memoryMb: number } {
    if (!(cpu > 0) || !(memoryMb > 0)) throw new HostdError(400, 'invalid', 'cpu and memoryMb must be positive.');
    const mem = Math.max(256, Math.round(memoryMb));
    if (cpu > this.c.MAX_CPUS || mem > this.c.MAX_MEMORY_MB) {
      throw new HostdError(409, 'too_big', `This host gives a computer at most ${this.c.MAX_CPUS} CPU and ${this.c.MAX_MEMORY_MB} MB (MAX_CPUS, MAX_MEMORY_MB); ${cpu} CPU and ${mem} MB were asked for.`);
    }
    return { cpu, memoryMb: mem };
  }
  /** the disk quota a new computer gets (GB), or null with DISK_LIMIT=none */
  private disk(asked: number | undefined): number | null {
    if (this.c.DISK_LIMIT === 'none') return null;
    const gb = asked ?? this.c.MAX_DISK_GB;
    if (!Number.isInteger(gb) || gb < 1) throw new HostdError(400, 'invalid', 'diskGb must be a whole number of GB.');
    if (gb > this.c.MAX_DISK_GB) throw new HostdError(409, 'too_big', `This host gives a computer at most ${this.c.MAX_DISK_GB} GB of disk (MAX_DISK_GB); ${gb} GB was asked for.`);
    return gb;
  }
  /**
   * A computer of this size may start only if the host keeps MIN_AVAILABLE_MB free with all of it used: under that the
   * watchdog stops every computer. One rule for starting a computer and for making one that starts at once.
   */
  private async memoryFor(needMb: number): Promise<void> {
    if (this.c.MIN_AVAILABLE_MB <= 0) return;
    const avail = await this.d.memAvailableMb?.();
    if (avail == null || avail - needMb >= this.c.MIN_AVAILABLE_MB) return;
    throw new HostdError(503, 'low_memory', `The host has ${avail} MB free; starting a ${needMb} MB computer would leave less than ${this.c.MIN_AVAILABLE_MB} MB.`);
  }
  /** Docker's refusal of a volume quota, made clear */
  private quotaError(e: unknown): unknown {
    return e instanceof DockerError && /quota/i.test(e.message)
      ? new HostdError(503, 'no_disk_quota', 'Docker can\'t limit a computer\'s disk here: its data root needs XFS mounted with pquota (labib/hostd/README.md, "Disk"). DISK_LIMIT=none runs without a limit (development hosts).')
      : e;
  }

  private async computers() {
    return (await this.docker.listContainers(LABEL.computer)).filter((x) => ID_RE.test(x.Labels[LABEL.computer] ?? ''));
  }

  /**
   * Wait until the computer's gateway answers. hostd runs on the host's network (it is on no Docker network the computers
   * share), so it asks the gateway on the computer's own 127.0.0.1 port, as nginx does. Polls every 200 ms so wakes
   * don't pay up to a second of idle polling delay, inspecting Docker at most once per second to detect early exits.
   */
  private async waitReady(id: string, port: number): Promise<void> {
    const deadline = this.now() + this.c.READY_TIMEOUT_SECONDS * 1000;
    let lastInspect = -Infinity;
    while (this.now() < deadline) {
      if (await this.probe(`http://127.0.0.1:${port}/api/health`)) return;
      if (this.now() - lastInspect >= 1000) {
        lastInspect = this.now();
        const i = await this.docker.inspect(this.name(id));
        if (i && !i.State.Running && i.State.Status !== 'restarting' && i.State.Status !== 'created') {
          throw new HostdError(500, 'start_failed', `The computer stopped while starting (exit code ${i.State.ExitCode}).`);
        }
      }
      await this.sleep(200);
    }
    throw new HostdError(503, 'not_ready', `The computer did not answer within ${this.c.READY_TIMEOUT_SECONDS} s.`);
  }

  /** after a create: wait (bounded) until the public address answers, so the backend's first call finds it (nginx, the certificate) */
  private async waitPublic(id: string): Promise<boolean> {
    const deadline = this.now() + this.c.PUBLIC_TIMEOUT_SECONDS * 1000;
    while (this.now() < deadline) {
      if (await this.probe(`${this.publicUrl(id)}/api/health`)) return true;
      await this.sleep(3000);
    }
    return false;
  }

  /**
   * Rewrite the nginx maps: `computers.map` from Docker (every computer, running or not: `<id> 127.0.0.1:<port>;`, with
   * the names it had on other hosts as comments, which labib-nginx-sync gets certificates for), and `moved.map` beside it
   * (`<id> <its name on its new host>;`).
   */
  async writeMap(): Promise<void> {
    const all = await this.computers();
    const names = all.flatMap((x) => (x.Labels[LABEL.aliases] ?? '').split(',').filter((n) => NAME_RE.test(n) && n.startsWith(`${x.Labels[LABEL.computer]}.`))).sort();
    const lines = all
      .map((x) => ({ id: x.Labels[LABEL.computer]!, port: Number(x.Labels[LABEL.port]) }))
      .filter((x) => Number.isInteger(x.port) && x.port >= this.c.PORT_FIRST && x.port <= this.c.PORT_LAST)
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((x) => `${x.id} 127.0.0.1:${x.port};`);
    const body = `# written by labib-hostd: the computers on this host (do not edit)\n${[...lines, ...names.map((n) => `# also ${n}`)].map((l) => `${l}\n`).join('')}`;
    let ids: string[] = [];
    try { ids = (await readdir(join(this.c.BACKUP_DIR, '.moved'))).filter((f) => ID_RE.test(f)).sort(); } catch { /* none moved */ }
    const moved: string[] = [];
    for (const id of ids) { const to = (await this.movedTo(id))?.slice(8); if (to && NAME_RE.test(to)) moved.push(`${id} ${to};\n`); }
    await this.put(join(dirname(this.c.MAP_FILE), 'moved.map'), `# written by labib-hostd: computers that moved to another host (do not edit)\n${moved.join('')}`);
    await this.put(this.c.MAP_FILE, body);
  }
  private async put(file: string, body: string): Promise<void> {
    const tmp = `${file}.${randomBytes(3).toString('hex')}.tmp`;
    await writeFile(tmp, body, { mode: 0o644 });
    await rename(tmp, file);
  }

  private spec(id: string, port: number, gateway: number, env: Record<string, string>, idem: string, cpu: number, memoryMb: number, diskGb: number | null, aliases: readonly string[] = []): ContainerSpec {
    const memory = memoryMb * 1048576;
    const gvisor = isGvisor(this.c.HOSTD_RUNTIME);
    return {
      Image: this.c.IMAGE,
      Env: Object.entries({
        ...env, LABIB_CLOUD_PORT: String(gateway), LABIB_CLOUD_PUBLIC_URL: this.publicUrl(id),
        ...(this.c.CHROMIUM_NO_SANDBOX === '1' ? { LABIB_CHROMIUM_NO_SANDBOX: '1' } : {}),
        // under gVisor, the resolvers the start writes into resolv.conf: Docker's own (127.0.0.11) is out of gVisor's reach
        ...(gvisor && this.dns.length ? { LABIB_DNS: this.dns.join(' ') } : {}),
      }).map(([k, v]) => `${k}=${v}`),
      Labels: { [LABEL.computer]: id, [LABEL.port]: String(port), [LABEL.gateway]: String(gateway), [LABEL.idem]: idem, ...(diskGb ? { [LABEL.disk]: String(diskGb) } : {}), ...(aliases.length ? { [LABEL.aliases]: aliases.join(',') } : {}) },
      ExposedPorts: { [`${gateway}/tcp`]: {} },
      HostConfig: {
        Mounts: [{ Type: 'volume', Source: this.volume(id), Target: '/data' }],
        PortBindings: { [`${gateway}/tcp`]: [{ HostIp: '127.0.0.1', HostPort: String(port) }] },
        NanoCpus: Math.round(cpu * 1e9), Memory: memory, MemorySwap: memory, PidsLimit: this.c.PIDS_LIMIT, ShmSize: this.c.SHM_MB * 1048576,
        NetworkMode: this.c.NETWORK, RestartPolicy: { Name: 'unless-stopped' }, SecurityOpt: this.c.NO_NEW_PRIVILEGES === '1' ? ['no-new-privileges:true'] : [], Init: true,
        Runtime: this.c.HOSTD_RUNTIME, CapDrop: ['ALL'], CapAdd: computerCaps(this.c.HOSTD_RUNTIME),
        // the same servers for Docker's resolver, which forwards to them: `docker inspect` says what the computer uses
        ...(gvisor && this.dns.length ? { Dns: this.dns } : {}),
      },
    };
  }

  /**
   * Before a computer is made or made again: the runtime is installed and the network keeps computers apart. A runtime
   * hostd can't see (the proxy hides /info) is checked by Docker itself at create (`runtimeError`).
   */
  private async ready(): Promise<void> {
    const runtimes = await this.docker.runtimes();
    for (const rt of new Set([this.c.HOSTD_RUNTIME, this.jobRuntime()])) {
      if (runtimes && rt !== 'runc' && !(rt in runtimes)) throw this.noRuntime(rt);
    }
    const net = await this.docker.network(this.c.NETWORK);
    if (!net) {
      await this.docker.createNetwork(this.c.NETWORK, { [ICC_OPTION]: 'false' }, { 'labib.network': 'computers' });
      this.log(`made the network ${this.c.NETWORK} (computers can't reach each other on it)`);
    } else if (net.Options[ICC_OPTION] !== 'false') {
      throw new HostdError(503, 'network_shared', `The Docker network ${this.c.NETWORK} lets computers reach each other. Set NETWORK to a new name (hostd makes it isolated) or recreate it with -o ${ICC_OPTION}=false (README, "Isolation").`);
    }
  }
  /** backup and restore jobs: HOSTD_JOB_RUNTIME, else the computers' own */
  private jobRuntime(): string {
    return this.c.HOSTD_JOB_RUNTIME ?? this.c.HOSTD_RUNTIME;
  }
  private noRuntime(rt = this.c.HOSTD_RUNTIME): HostdError {
    const name = rt === this.c.HOSTD_RUNTIME ? 'HOSTD_RUNTIME' : 'HOSTD_JOB_RUNTIME';
    return new HostdError(503, 'no_runtime', `The OCI runtime "${rt}" (${name}) is not installed on this host. Install gVisor (labib/hostd/README.md, "gVisor"), or set HOSTD_RUNTIME=runc on a development host only.`);
  }
  /** Docker's own answer to a runtime it doesn't know, made clear */
  private runtimeError(e: unknown): unknown {
    return e instanceof DockerError && /runtime/i.test(e.message) && /unknown|invalid|not found/i.test(e.message) ? this.noRuntime() : e;
  }

  /* -------------------------------------------------------------- the API */

  /** `maxCpus`, `maxMemoryMb`, `maxDiskGb`: the largest computer this host takes (`limits`, `disk`), so the backend sends a bigger plan to another host */
  async info(): Promise<{ transfers: 1; offsite: 1; arch: string; diskFreeMb: number | null; computers: number; running: number; maxComputers: number; maxCpus: number; maxMemoryMb: number; maxDiskGb: number | null; memAvailableMb: number | null; minAvailableMb: number; image: string; imagePresent: boolean; /** null: this host doesn't say */ rebootRequired: boolean | null; /** the computers that ran out of memory and were started again within a day, each with its last time */ memoryRestarts: { id: string; at: number }[] }> {
    const all = await this.computers();
    return {
      // this hostd can send and take a computer (`exportBackup`, `importBackup`): the backend moves none to or from one that can't
      // `offsite`: and copy a backup to a store and back (`offsiteSend`, `offsiteFetch`)
      transfers: 1, offsite: 1, arch: process.arch, diskFreeMb: await mkdir(this.c.BACKUP_DIR, { recursive: true }).then(() => roomFor(this.c.BACKUP_DIR)).then((b) => Math.floor(b / 1048576), () => null),
      computers: all.length, running: all.filter((x) => x.State === 'running').length, maxComputers: this.c.MAX_COMPUTERS,
      maxCpus: this.c.MAX_CPUS, maxMemoryMb: this.c.MAX_MEMORY_MB, maxDiskGb: this.c.DISK_LIMIT === 'none' ? null : this.c.MAX_DISK_GB,
      memAvailableMb: (await this.d.memAvailableMb?.()) ?? null, minAvailableMb: this.c.MIN_AVAILABLE_MB, image: this.c.IMAGE, imagePresent: await this.docker.imageExists(this.c.IMAGE),
      rebootRequired: (await this.d.rebootRequired?.()) ?? null,
      memoryRestarts: [...this.outOfMemory].filter(([, at]) => this.now() - at < OOM_KEPT_MS).map(([id, at]) => ({ id, at })),
    };
  }

  private idem(key: string): string { return createHash('sha256').update(key).digest('hex').slice(0, 32); }

  /** the computer made with this idempotency key, if this host has it */
  async lookup(idempotencyKey: string): Promise<ComputerView | null> {
    const idem = this.idem(idempotencyKey);
    const same = (await this.computers()).find((x) => x.Labels[LABEL.idem] === idem);
    return same ? this.get(same.Labels[LABEL.computer]!) : null;
  }

  create(req: CreateRequest): Promise<ComputerView> {
    return this.serial('create', async () => {
      if (!req.idempotencyKey || req.idempotencyKey.length > 200) throw new HostdError(400, 'invalid', 'An idempotencyKey (at most 200 characters) is required.');
      if (!Number.isInteger(req.port) || req.port < 1 || req.port > 65535) throw new HostdError(400, 'invalid', 'port must be a TCP port.');
      const env: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.env ?? {})) {
        if (!ENV_KEY_RE.test(k) || typeof v !== 'string' || v.length > 4096 || /[\0\n]/.test(v)) throw new HostdError(400, 'invalid', `Environment variable ${k.slice(0, 60)} is not allowed.`);
        env[k] = v;
      }
      if (!env.LABIB_CLOUD_CONTROL_TOKEN || env.LABIB_CLOUD_CONTROL_TOKEN.length < 16) throw new HostdError(400, 'invalid', 'LABIB_CLOUD_CONTROL_TOKEN (16+ characters) is required.');
      if (req.id !== undefined && !ID_RE.test(req.id)) throw new HostdError(400, 'invalid', 'id is not a computer’s id.');
      const aliases = [...new Set(req.aliases ?? [])].slice(-ALIASES_MAX);
      if (aliases.length && (!req.id || aliases.some((n) => !NAME_RE.test(n) || !n.startsWith(`${req.id}.`)))) throw new HostdError(400, 'invalid', 'aliases must be this computer’s names on other hosts.');
      const idem = this.idem(req.idempotencyKey);
      const all = await this.computers();
      const same = all.find((x) => x.Labels[LABEL.idem] === idem);
      if (same) {
        const id = same.Labels[LABEL.computer]!;
        return this.view(id, await this.must(id));
      }
      if (req.id && (all.some((x) => x.Labels[LABEL.computer] === req.id) || await this.docker.inspect(this.name(req.id)))) throw new HostdError(409, 'exists', 'This host already has a computer with that id.');
      if (all.length >= this.c.MAX_COMPUTERS) throw new HostdError(409, 'host_full', `This host keeps at most ${this.c.MAX_COMPUTERS} computer(s).`);
      if (!(await this.docker.imageExists(this.c.IMAGE))) throw new HostdError(503, 'no_image', `The computer image ${this.c.IMAGE} is not on this host.`);
      const used = new Set(all.map((x) => Number(x.Labels[LABEL.port])));
      let port = 0;
      for (let p = this.c.PORT_FIRST; p <= this.c.PORT_LAST; p++) if (!used.has(p)) { port = p; break; }
      if (!port) throw new HostdError(409, 'host_full', 'No free port is left on this host.');
      const { cpu, memoryMb } = this.limits(req.cpu, req.memoryMb);
      const diskGb = this.disk(req.diskGb);
      // one made for a move isn't started, so it uses none: `start` looks when its time comes
      if (req.start !== false) await this.memoryFor(memoryMb);
      await this.ready();
      const id = req.id ?? `c${randomBytes(8).toString('hex').slice(0, 11)}`;
      return this.serial(id, async () => {
        try {
          // the disk: an XFS project quota on the computer's volume (Docker's local driver, `size`)
          await this.docker.createVolume(this.volume(id), { [LABEL.computer]: id, ...(diskGb ? { [LABEL.disk]: String(diskGb) } : {}) }, diskGb ? { size: `${diskGb}G` } : {});
        } catch (e) { throw this.quotaError(e); }
        try {
          await this.docker.create(this.name(id), this.spec(id, port, req.port, env, idem, cpu, memoryMb, diskGb, aliases)).catch((e) => { throw this.runtimeError(e); });
          if (req.start !== false) {
            await this.docker.start(this.name(id));
            await this.waitReady(id, port);
          }
        } catch (e) {
          this.log(`create ${id}: ${(e as Error).message}; removing it`);
          await this.docker.remove(this.name(id)).catch(() => undefined);
          await this.docker.removeVolume(this.volume(id)).catch(() => undefined);
          throw e;
        }
        await this.writeMap();
        if (req.start === false) {
          this.log(`made ${id} for a computer moving here, not started (port ${port}, ${cpu} CPU, ${memoryMb} MB, ${diskGb ? `${diskGb} GB disk` : 'no disk limit'})`);
          return this.view(id, await this.must(id));
        }
        const reachable = this.c.PUBLIC_TIMEOUT_SECONDS > 0 ? await this.waitPublic(id) : true;
        this.log(`created ${id} (port ${port}, ${cpu} CPU, ${memoryMb} MB, ${diskGb ? `${diskGb} GB disk` : 'no disk limit'})${reachable ? '' : '; its public address did not answer yet'}`);
        return this.view(id, await this.must(id));
      });
    });
  }

  async get(id: string): Promise<ComputerView | null> {
    try { return this.view(id, await this.must(id)); } catch (e) {
      if (e instanceof HostdError && e.status === 404) return null;
      throw e;
    }
  }

  /** `copy`: started only to be copied from (its plan is over): no agent runs, so it needs far less than its size */
  start(id: string, o: { copy?: boolean } = {}): Promise<ComputerView> {
    return this.serial(id, async () => {
      const i = await this.must(id);
      await this.notMoved(id);
      if (!i.State.Running) {
        await this.reattach(id, i);
        const size = Math.round((i.HostConfig.Memory ?? 0) / 1048576);
        await this.memoryFor(o.copy ? Math.min(size, COPY_MEMORY_MB) : size);
        await this.docker.start(this.name(id));
      }
      await this.waitReady(id, Number(i.Config.Labels?.[LABEL.port]));
      await this.markAsleep(id, false);
      return this.view(id, await this.must(id));
    });
  }

  /**
   * The idle sleep: the container stops (a computer boots in a few seconds, so its memory is not held while it sleeps) and
   * is marked asleep, so the next knock of the apps or Telegram on its address wakes it (`knock`).
   */
  pause(id: string): Promise<ComputerView> {
    return this.serial(id, async () => {
      await this.must(id);
      await this.docker.stop(this.name(id));
      await this.markAsleep(id, true);
      return this.view(id, await this.must(id), 'paused');
    });
  }

  /** on hold or the plan ended: stopped, and not woken by a knock (only the backend starts it again) */
  stop(id: string): Promise<ComputerView> {
    return this.serial(id, async () => {
      await this.must(id);
      await this.docker.stop(this.name(id));
      await this.markAsleep(id, false);
      return this.view(id, await this.must(id));
    });
  }

  /**
   * Someone opened the address of a computer whose gateway does not answer (nginx's 502 on `<id>.c.labib.bot` comes here,
   * `deploy/nginx/labib-computers.conf`). A computer in idle sleep is started when the request is one the apps or Telegram
   * make (`wakesFor`); the answer does not wait for it: the client tries again (the apps' backoff is at most 15 s, Telegram
   * redelivers) and finds it up, and its first heartbeat tells the backend it is awake. One wake at a time per computer;
   * after a failed one (no memory for it), knocks wait `KNOCK_RETRY_MS` before the next try.
   */
  async knock(id: string, path: string): Promise<Knock> {
    if (!ID_RE.test(id)) return 'unknown';
    if (this.wakes.has(id)) return 'waking';
    const i = await this.docker.inspect(this.name(id));
    // it lives on another host now, which nginx couldn't reach just now: the app tries again
    if (await this.movedTo(id)) return 'not_ready';
    if (!i || i.Config.Labels?.[LABEL.computer] !== id) return 'unknown';
    if (i.State.Running || i.State.Status === 'restarting') return 'not_ready';
    if (!(await this.isAsleep(id))) return 'stopped';
    if (!wakesFor(path)) return 'asleep';
    const failed = this.wakeFailedAt.get(id);
    if (failed !== undefined && this.now() - failed < KNOCK_RETRY_MS) return 'asleep';
    if (this.wakes.has(id)) return 'waking';
    const w = this.start(id).then(
      () => { this.wakeFailedAt.delete(id); this.log(`woke ${id} (a knock on ${loggedPath(path)})`); },
      (e) => { this.wakeFailedAt.set(id, this.now()); this.log(`waking ${id} on a knock failed: ${(e as Error).message}`); },
    ).finally(() => { if (this.wakes.get(id) === w) this.wakes.delete(id); });
    this.wakes.set(id, w);
    return 'waking';
  }

  /** the wake a knock started for this computer, if one is under way (tests) */
  wakeUnderWay(id: string): Promise<void> | undefined { return this.wakes.get(id); }

  /**
   * Wait up to `maxMs` for an in-flight knock wake to finish. Returns true if the wake completed without failing within
   * the window, so `/knock/:id` can answer 503 with `Retry-After: 1` right as the gateway opens instead of letting the
   * client burn through exponential backoff while the container is still starting.
   */
  async waitWake(id: string, maxMs: number): Promise<boolean> {
    const w = this.wakes.get(id);
    if (!w || maxMs <= 0) return false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        w.then(() => !this.wakeFailedAt.has(id)),
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(false), maxMs);
          timer.unref?.();
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private endCopies(id: string): void { for (const w of this.copying) if (w.id === id) w.stop.abort(new HostdError(409, 'deleted', 'The computer was deleted.')); }

  /** `kept`: only the copy left behind by a move, so a mistake about where a computer lives can't delete it */
  delete(id: string, o: { kept?: boolean } = {}): Promise<void> {
    // one arriving holds this computer's lock: it ends now, not hours later
    if (!o.kept) this.endCopies(id);
    return this.serial(id, async () => {
      this.check(id);
      if (o.kept && !(await this.movedTo(id))) {
        if (!(await this.docker.inspect(this.name(id)))) return;
        throw new HostdError(409, 'not_moved', 'This computer has not moved: it lives here.');
      }
      this.endCopies(id);
      await this.docker.remove(this.name(id));
      await this.docker.removeVolume(this.volume(id));
      await rm(join(this.c.BACKUP_DIR, id), { recursive: true, force: true });
      await this.markAsleep(id, false);
      this.outOfMemory.delete(id);
      await this.writeMap();
      this.log(`deleted ${id}`);
    });
  }

  /**
   * New CPU and memory, live. The disk can't grow through Docker (a volume's quota is set when it is made): the answer
   * keeps saying the disk the computer really has, so the backend shows that, and growing it is a step on the host
   * (README, "Disk").
   */
  resize(id: string, cpu: number, memoryMb: number, diskGb?: number): Promise<ComputerView> {
    return this.serial(id, async () => {
      await this.must(id);
      const l = this.limits(cpu, memoryMb);
      const memory = l.memoryMb * 1048576;
      await this.docker.update(this.name(id), { NanoCpus: Math.round(l.cpu * 1e9), Memory: memory, MemorySwap: memory });
      const v = this.view(id, await this.must(id));
      if (diskGb !== undefined && v.diskGb !== null && diskGb > v.diskGb) this.log(`resize ${id}: ${diskGb} GB of disk asked for; it stays ${v.diskGb} GB until it is grown on the host (README, "Disk")`);
      return v;
    });
  }

  /** a new container from the current image, the same volume, address and settings */
  rebuild(id: string): Promise<ComputerView> {
    return this.serial(id, async () => {
      const i = await this.must(id);
      await this.notMoved(id);
      const labels = i.Config.Labels ?? {};
      const env = Object.fromEntries((i.Config.Env ?? []).map((kv) => [kv.slice(0, kv.indexOf('=')), kv.slice(kv.indexOf('=') + 1)]).filter(([k]) => ENV_KEY_RE.test(k!)));
      const port = Number(labels[LABEL.port]);
      const gateway = Number(labels[LABEL.gateway]);
      const cpu = (i.HostConfig.NanoCpus ?? 1e9) / 1e9;
      const memoryMb = Math.round((i.HostConfig.Memory ?? 2048 * 1048576) / 1048576);
      // the new container gets this host's isolation (runtime, network, capabilities): a computer made before it moves over here
      await this.ready();
      await this.docker.remove(this.name(id));
      const disk = Number(labels[LABEL.disk] ?? 0);
      await this.docker.create(this.name(id), this.spec(id, port, gateway, env, labels[LABEL.idem] ?? '', cpu, memoryMb, disk > 0 ? disk : null, (labels[LABEL.aliases] ?? '').split(',').filter(Boolean))).catch((e) => { throw this.runtimeError(e); });
      await this.docker.start(this.name(id));
      await this.waitReady(id, port);
      await this.markAsleep(id, false);
      this.log(`rebuilt ${id} from ${this.c.IMAGE}`);
      return this.view(id, await this.must(id));
    });
  }

  /* -------------------------------------------------------------- backups */

  private backupDir(id: string): string { return join(this.c.BACKUP_DIR, id); }

  /** a short-lived container of the computer image with the volume at /data and this computer's backup folder at /backups */
  private async job(id: string, script: string, readOnly: boolean, cpus = 0.5, exits: Record<number, HostdError> = {}): Promise<void> {
    await mkdir(this.backupDir(id), { recursive: true });
    const name = `lc-${id}-job-${randomBytes(3).toString('hex')}`;
    await this.docker.create(name, {
      Image: this.c.IMAGE, Entrypoint: ['/bin/sh', '-c'], Cmd: [script], User: 'root', Labels: { [LABEL.job]: id },
      HostConfig: {
        Mounts: [{ Type: 'volume', Source: this.volume(id), Target: '/data', ReadOnly: readOnly }, { Type: 'bind', Source: this.backupDir(id), Target: '/backups' }],
        NetworkMode: 'none', Memory: 512 * 1048576, MemorySwap: 512 * 1048576, NanoCpus: Math.round(cpus * 1e9), SecurityOpt: this.c.NO_NEW_PRIVILEGES === '1' ? ['no-new-privileges:true'] : [],
        Runtime: this.jobRuntime(), CapDrop: ['ALL'], CapAdd: [...JOB_CAPS],
      },
    });
    try {
      await this.docker.start(name);
      const code = await this.docker.wait(name);
      if (code !== 0) throw exits[code] ?? new HostdError(500, 'job_failed', `The backup job exited with code ${code}.`);
    } finally {
      await this.docker.remove(name).catch(() => undefined);
    }
  }

  async listBackups(id: string): Promise<Backup[]> {
    await this.must(id);
    let names: string[] = [];
    try { names = await readdir(this.backupDir(id)); } catch { return []; }
    const out: Backup[] = [];
    for (const n of names) {
      const b = n.replace(/\.tar\.gz$/, '');
      const m = BACKUP_RE.exec(b);
      if (!m || !n.endsWith('.tar.gz')) continue;
      const s = await stat(join(this.backupDir(id), n));
      const t = m[2]!;
      const createdAt = Date.UTC(+t.slice(0, 4), +t.slice(4, 6) - 1, +t.slice(6, 8), +t.slice(9, 11), +t.slice(11, 13), +t.slice(13, 15), Number(m[3] ?? 0));
      out.push({ id: b, kind: m[1] as Backup['kind'], createdAt, sizeBytes: s.size });
    }
    return out.sort((a, b) => b.createdAt - a.createdAt);
  }

  /**
   * One backup at a time per computer: a request that arrives while one runs (a retried job whose first call failed or timed
   * out, a manual one during the nightly) joins it and gets its result, so no second archive is made behind the first.
   * And one at a time on this host, so that two never count on the same free disk; a computer isn't held while its backup waits.
   */
  createBackup(id: string, kind: 'nightly' | 'manual'): Promise<Backup> {
    const running = this.flights.get(id);
    if (running) { this.log(`backup ${id}: one is already running; this ${kind} request joins it`); return running; }
    const p = this.serial('backups', () => this.serial(id, () => this.runBackup(id, kind))).finally(() => { if (this.flights.get(id) === p) this.flights.delete(id); });
    this.flights.set(id, p);
    return p;
  }

  private async removeArchive(id: string, bid: string): Promise<void> {
    for (const end of ['.tar.gz', '.json']) await rm(join(this.backupDir(id), `${bid}${end}`), { force: true });
  }

  /**
   * What a backup may write and still leave `BACKUP_RESERVE_MB` free. Older backups are never removed to make room. A disk
   * that can't be measured gets no backup either: one missed night can be made up for, a full disk stops every computer here.
   */
  private async backupRoom(): Promise<{ roomKb: number; noRoom: HostdError }> {
    let free: number;
    try {
      await mkdir(this.c.BACKUP_DIR, { recursive: true });
      free = await (this.d.room ?? roomFor)(this.c.BACKUP_DIR);
      if (!Number.isFinite(free)) throw new Error('no number');
    } catch (e) { throw new HostdError(503, 'disk_unknown', `The free disk couldn't be measured, so no backup was begun: ${(e as Error).message}`); }
    const roomKb = Math.floor(free / 1024) - this.c.BACKUP_RESERVE_MB * 1024;
    const noRoom = new HostdError(503, 'backup_no_room', `The disk has ${Math.floor(free / 1048576)} MB free, and a backup must leave ${this.c.BACKUP_RESERVE_MB} MB. This computer's files might not fit in the rest, so nothing was written.`);
    if (roomKb <= 0) throw noRoom;
    return { roomKb, noRoom };
  }

  /**
   * `move`: an archive made of a computer that is stopped and will be waited for: quick to pack, with the processors the
   * computer itself isn't using. It isn't refused for the reserve: moving computers away is how a full disk gets room.
   */
  private async runBackup(id: string, kind: 'nightly' | 'manual', move = false): Promise<Backup> {
    const i = await this.must(id);
    const iso = new Date(this.now()).toISOString(); // 2026-11-27T10:15:00.123Z
    const bid = `${kind}-${iso.slice(0, 10).replace(/-/g, '')}T${iso.slice(11, 19).replace(/:/g, '')}${iso.slice(20, 23)}`;
    await this.removePartials(id); // nothing else runs for this computer now: any `.part` is a dead one
    try {
      if (move) await this.job(id, backupScript(bid, { fast: true }), true, this.jobCpus(i));
      else {
        const { roomKb, noRoom } = await this.backupRoom();
        await this.job(id, backupScript(bid, { roomKb }), true, undefined, {
          [EXIT_NO_ROOM]: noRoom, [EXIT_NOT_MEASURED]: new HostdError(503, 'size_unknown', "This computer's files couldn't be measured, so no backup was begun."),
        });
      }
    } catch (e) {
      this.log(`backup ${id}/${bid} failed: ${(e as Error).message}`);
      await this.removePartials(id);
      throw e;
    }
    const list = await this.listBackups(id);
    for (const old of list.filter((b) => b.kind === kind).slice(this.c.BACKUPS_KEPT)) await this.removeArchive(id, old.id);
    const made = list.find((b) => b.id === bid);
    if (!made) throw new HostdError(500, 'job_failed', 'The backup was not written.');
    this.log(`backup ${id}/${bid} (${made.sizeBytes} bytes)`);
    return made;
  }

  /** delete this computer's unfinished archives (`*.part`) */
  private async removePartials(id: string): Promise<number> {
    let names: string[] = [];
    try { names = await readdir(this.backupDir(id)); } catch { return 0; }
    let n = 0;
    for (const f of names) if (f.endsWith('.part')) { await rm(join(this.backupDir(id), f), { force: true }); n++; }
    return n;
  }

  /**
   * A stopped computer keeps the ID of the network it was on, not its name: if that network was removed meanwhile (host1
   * 2026-12-05: a hostd redeploy's `compose down` removed the old compose project's `labib-computers` while the owner's
   * computer slept, and it couldn't wake for 7 minutes: "network … not found"), Docker can't start it, even once a
   * network of that name is made again. hostd makes the network again when it is gone (inter-container traffic off),
   * drops the stale endpoint and joins the computer to it by name, as was done by hand on host1. True when it did.
   */
  private async reattach(id: string, i: ContainerInspect): Promise<boolean> {
    let fixed = false;
    for (const [name, ep] of Object.entries(i.NetworkSettings?.Networks ?? {})) {
      if (['none', 'host', 'bridge', 'default'].includes(name)) continue;
      const net = await this.docker.network(name);
      if (net && (!ep.NetworkID || !net.Id || net.Id === ep.NetworkID)) continue;
      if (!net) await this.docker.createNetwork(name, { [ICC_OPTION]: 'false' }, { 'labib.network': 'computers' });
      await this.docker.disconnectNetwork(name, this.name(id), true).catch(() => undefined);
      await this.docker.connectNetwork(name, this.name(id)).catch((e) => {
        if (!(e instanceof DockerError && /already exists/i.test(e.message))) throw e;
      });
      this.log(`${id}: its network ${name} was gone (removed while it was stopped); ${net ? 'joined it again' : 'made it again (computers kept apart) and joined it'}`);
      fixed = true;
    }
    return fixed;
  }

  /** At start: every computer whose network was removed while hostd was down (a redeploy) is joined to it again. */
  async reattachAtStart(): Promise<number> {
    let n = 0;
    for (const x of await this.computers()) {
      const id = x.Labels[LABEL.computer];
      if (!id || !ID_RE.test(id)) continue;
      const i = await this.docker.inspect(this.name(id));
      if (i && !i.State.Running && (await this.serial(id, () => this.reattach(id, i)))) n++;
    }
    return n;
  }

  /**
   * At start, before any request: nothing of ours is running, so a job container left by a hostd that died is removed, and
   * so is every unfinished archive in the backup folder.
   */
  async cleanupAtStart(): Promise<{ jobs: number; partials: number }> {
    let jobs = 0, partials = 0;
    for (const x of await this.docker.listContainers(LABEL.job)) {
      const name = x.Names[0]?.replace(/^\//, '');
      if (name) { await this.docker.remove(name).catch(() => undefined); jobs++; }
    }
    let ids: string[] = [];
    try { ids = await readdir(this.c.BACKUP_DIR); } catch { /* no backups yet */ }
    for (const id of ids) if (ID_RE.test(id)) partials += await this.removePartials(id);
    if (jobs || partials) this.log(`start: removed ${jobs} leftover backup job container(s) and ${partials} unfinished archive(s)`);
    return { jobs, partials };
  }

  deleteBackup(id: string, backupId: string): Promise<void> {
    return this.serial(id, async () => {
      await this.must(id);
      if (!BACKUP_RE.test(backupId)) throw new HostdError(404, 'not_found', 'No such backup.');
      await this.removeArchive(id, backupId);
    });
  }

  /* ---------------------------------------------------------- moving hosts */

  private jobCpus(i: ContainerInspect): number { return Math.min(2, Math.max(0.5, (i.HostConfig.NanoCpus ?? 0) / 1e9)); }

  /** `<bid>.json` beside an archive: which piece of work made it, so a hostd that restarted knows it is done */
  private async sidecar(id: string, key: string): Promise<(Export & { key: string }) | null> {
    for (const b of await this.listBackups(id)) {
      try {
        const x = JSON.parse(await readFile(join(this.backupDir(id), `${b.id}.json`), 'utf8')) as { key?: string; sha256?: string; sizeBytes?: number; contentBytes?: number | null };
        if (x.key === key && SHA_RE.test(x.sha256 ?? '') && x.sizeBytes === b.sizeBytes) return { key, backup: b, sizeBytes: b.sizeBytes, sha256: x.sha256!, contentBytes: x.contentBytes ?? null };
      } catch { /* none, or half written: not this one */ }
    }
    return null;
  }

  private opKey(id: string, what: string, key: string): string {
    if (!OP_KEY_RE.test(key)) throw new HostdError(400, 'invalid', 'key must be 1 to 80 letters, digits, - or _.');
    return `${id}/${what}/${key}`;
  }

  /** how a piece of work asked for before is going; null when this hostd knows nothing of it (it restarted: ask again) */
  async op(id: string, what: 'export' | 'import' | 'fill' | 'send' | 'check', key: string): Promise<Op | null> {
    await this.must(id);
    const o = this.ops.get(this.opKey(id, what, key));
    if (o || (what !== 'export' && what !== 'import')) return o;
    const had = await this.sidecar(id, key);
    return had ? { state: 'done', result: this.exported(had) } : null;
  }
  private exported(x: Export): Export { return { backup: x.backup, sizeBytes: x.sizeBytes, sha256: x.sha256, contentBytes: x.contentBytes }; }

  /**
   * A fresh archive of a computer that is stopped (so it is the last word on its data), with its SHA-256. It counts as one
   * of the manual backups the app lists.
   */
  async exportBackup(id: string, key: string): Promise<Op> {
    const k = this.opKey(id, 'export', key);
    const had = await this.op(id, 'export', key);
    if (had && had.state !== 'failed') return had;
    if ((await this.must(id)).State.Running) throw new HostdError(409, 'running', 'The computer is running: stop it first.');
    return this.ops.run(k, () => this.serial(id, async () => {
      if ((await this.must(id)).State.Running) throw new HostdError(409, 'running', 'The computer is running: stop it first.');
      const backup = await this.runBackup(id, 'manual', true);
      const file = join(this.backupDir(id), backup.id);
      const { sha256, sizeBytes } = await hashFile(`${file}.tar.gz`);
      // tar's own count ("Total bytes written: 1234 (…)"): what the files take unpacked, near enough
      const said = await readFile(`${file}.totals.part`, 'utf8').catch(() => '');
      await rm(`${file}.totals.part`, { force: true });
      const contentBytes = Number(/Total bytes written: (\d+)/.exec(said)?.[1] ?? 0) || null;
      const x: Export = { backup, sizeBytes, sha256, contentBytes };
      await this.put(`${file}.json`, JSON.stringify({ key, sha256, sizeBytes, contentBytes }));
      return x;
    }));
  }

  /** leave for one download of one archive, within two minutes (transfer.ts) */
  async grant(id: string, backupId: string): Promise<{ grant: string; expiresAt: number }> {
    if (!BACKUP_RE.test(backupId) || !(await this.listBackups(id)).some((b) => b.id === backupId)) throw new HostdError(404, 'not_found', 'No such backup.');
    return this.grants.give({ id, backupId });
  }
  /** the archive a grant opens, or null; the grant is used up */
  async download(grant: string): Promise<{ stream: ReadStream; sizeBytes: number } | null> {
    const g = this.grants.take(grant);
    if (!g) return null;
    const file = join(this.backupDir(g.id), `${g.backupId}.tar.gz`);
    try {
      const { size } = await stat(file);
      this.log(`sending ${g.id}/${g.backupId} (${size} bytes)`);
      return { stream: createReadStream(file, { highWaterMark: 1 << 18 }), sizeBytes: size };
    } catch { return null; }
  }

  /** fetch the archive of a computer moving here from its old host, into the backups of the one made for it */
  async importBackup(id: string, r: { key: string; from: string; grant: string; backupId: string; sizeBytes: number; sha256: string; contentBytes?: number | null }): Promise<Op> {
    const k = this.opKey(id, 'import', r.key);
    if (!BACKUP_RE.test(r.backupId)) throw new HostdError(400, 'invalid', 'backupId is not a backup’s id.');
    if (!SHA_RE.test(r.sha256)) throw new HostdError(400, 'invalid', 'sha256 must be 64 hexadecimal digits.');
    sourceUrl(r.from);
    const had = await this.op(id, 'import', r.key);
    if (had && had.state !== 'failed') return had;
    // gzip can make what doesn't pack a little longer
    const most = this.c.MAX_DISK_GB * 1.05 * 1024 ** 3;
    if (r.sizeBytes > most || (r.contentBytes ?? 0) > most) throw new HostdError(409, 'too_big', `This host takes at most ${this.c.MAX_DISK_GB} GB from one computer (MAX_DISK_GB).`);
    await mkdir(this.backupDir(id), { recursive: true });
    const need = r.sizeBytes + (r.contentBytes ?? r.sizeBytes) + ROOM_LEFT_BYTES;
    const free = await roomFor(this.backupDir(id));
    if (free < need) throw new HostdError(503, 'no_room', `The disk has ${Math.floor(free / 1048576)} MB free; this computer needs ${Math.ceil(need / 1048576)} MB.`);
    return this.ops.run(k, () => this.serial(id, async () => {
      await this.must(id);
      await this.removePartials(id);
      const file = join(this.backupDir(id), r.backupId);
      await pull({
        from: r.from, grant: r.grant, dest: `${file}.tar.gz`, sizeBytes: r.sizeBytes, sha256: r.sha256, fetch: this.d.fetch,
        sidecar: { path: `${file}.json`, body: JSON.stringify({ key: r.key, sha256: r.sha256, sizeBytes: r.sizeBytes, contentBytes: r.contentBytes ?? null }) },
      }).catch((e) => { this.log(`receiving ${id}/${r.backupId} failed: ${(e as Error).message}`); throw e; });
      this.log(`received ${id}/${r.backupId} (${r.sizeBytes} bytes, SHA-256 as sent)`);
      return this.exported((await this.sidecar(id, r.key))!);
    }));
  }

  /**
   * Put the archive that arrived into the new computer's volume, and compare them file by file. Only for a computer that has
   * never run: nothing here can be anybody's work yet.
   */
  async fill(id: string, key: string, backupId: string, arch: string): Promise<Op> {
    const k = this.opKey(id, 'fill', key);
    const fresh = (i: ContainerInspect) => { if (i.State.Status !== 'created') throw new HostdError(409, 'not_new', 'This computer has run already; restore its backup instead.'); };
    if (!/^[a-z0-9_]{1,16}$/.test(arch)) throw new HostdError(400, 'invalid', 'arch must be a processor’s name.');
    fresh(await this.must(id));
    if (!BACKUP_RE.test(backupId) || !(await this.listBackups(id)).some((b) => b.id === backupId)) throw new HostdError(404, 'not_found', 'No such backup.');
    return this.ops.run(k, () => this.serial(id, async () => {
      const i = await this.must(id);
      fresh(i);
      await this.job(id, fillScript(backupId, arch), false, this.jobCpus(i));
      this.log(`filled ${id} from ${backupId}, every file compared`);
      return null;
    }));
  }

  /* ------------------------------------------------- copies off this server */

  /**
   * Work on a copy in the store: with a time limit, ended when the computer is deleted, and never under the computer's own
   * lock while it only reads (starting, stopping, moving and backing up don't wait for it).
   */
  private async withStore<T>(id: string, j: OffsiteJob, rate: number, f: (p: offsite.Pace) => Promise<T>): Promise<T> {
    const w = { id, stop: new AbortController() };
    const limit = setTimeout(() => w.stop.abort(new HostdError(503, 'offsite_failed', 'It took too long.')), j.limitMs);
    this.copying.add(w);
    try { return await f({ rate, signal: w.stop.signal, ...this.d.store }); } finally { clearTimeout(limit); this.copying.delete(w); }
  }
  private get storeRate(): number { return this.c.OFFSITE_MB_PER_S * 1e6; }

  /** encrypt a backup and send it to the store, one computer at a time on this host and no faster than OFFSITE_MB_PER_S; the backup here stays as it is */
  async offsiteSend(id: string, r: OffsiteJob & { backupId: string; partBytes: number; urls: string[] }): Promise<Op> {
    const k = this.opKey(id, 'send', r.key);
    if (!BACKUP_RE.test(r.backupId) || !(await this.listBackups(id)).some((b) => b.id === r.backupId)) throw new HostdError(404, 'no_backup', 'No such backup.');
    r.urls.forEach(offsite.storeUrl);
    return this.ops.run(k, () => this.serial('offsite', () => this.withStore(id, r, this.storeRate, async (p) => {
      const began = this.now();
      try {
        const sent = await offsite.send({ ...p, path: join(this.backupDir(id), `${r.backupId}.tar.gz`), about: r.about, secret: r.secret, partBytes: r.partBytes, urls: r.urls });
        this.log(`copied ${id}/${r.backupId} off this server (${sent.storedBytes} bytes encrypted, ${sent.etags.length} part(s), ${Math.round((this.now() - began) / 1000)} s)`);
        return sent;
      } catch (e) {
        const gone = (e as NodeJS.ErrnoException).code === 'ENOENT';
        this.log(`copying ${id}/${r.backupId} off this server failed: ${gone ? 'the backup is gone' : e instanceof HostdError ? e.message : 'the archive couldn’t be read'}`);
        throw gone ? new HostdError(404, 'no_backup', 'No such backup.') : e;
      }
    })));
  }

  /** read a copy back from the store and compare it with what was sent */
  async offsiteCheck(id: string, r: OffsiteCopy): Promise<Op> {
    const k = this.opKey(id, 'check', r.key);
    await this.must(id);
    offsite.storeUrl(r.url);
    return this.ops.run(k, () => this.serial('offsite', () => this.withStore(id, r, this.storeRate, async (p) => {
      await offsite.check({ ...p, ...r }).catch((e: Error) => { this.log(`the copy of ${id} off this server couldn't be read back: ${e.message}`); throw e; });
      this.log(`the copy of ${id} off this server reads back as it was sent`);
      return null;
    })));
  }

  /**
   * Bring a copy back into the backups of a computer made for it here (README, "A server is lost"): the same as an archive
   * that came from another host (`importBackup`), so `fill` takes it from there. As fast as it goes: somebody waits for it.
   */
  async offsiteFetch(id: string, r: OffsiteCopy & { backupId: string }): Promise<Op> {
    const k = this.opKey(id, 'import', r.key);
    if (!BACKUP_RE.test(r.backupId)) throw new HostdError(400, 'invalid', 'backupId is not a backup’s id.');
    if (!SHA_RE.test(r.sha256)) throw new HostdError(400, 'invalid', 'sha256 must be 64 hexadecimal digits.');
    offsite.storeUrl(r.url);
    const had = await this.op(id, 'import', r.key);
    if (had && had.state !== 'failed') return had;
    if (r.sizeBytes > this.c.MAX_DISK_GB * 1.05 * 1024 ** 3) throw new HostdError(409, 'too_big', `This host takes at most ${this.c.MAX_DISK_GB} GB from one computer (MAX_DISK_GB).`);
    await mkdir(this.backupDir(id), { recursive: true });
    // a nightly backup doesn't say what its files take unpacked: twice the archive is what they usually do
    const need = r.sizeBytes * 3 + ROOM_LEFT_BYTES;
    const free = await (this.d.room ?? roomFor)(this.backupDir(id));
    if (free < need) throw new HostdError(503, 'no_room', `The disk has ${Math.floor(free / 1048576)} MB free; this computer needs ${Math.ceil(need / 1048576)} MB.`);
    return this.ops.run(k, () => this.withStore(id, r, 0, (p) => this.serial(id, async () => {
      await this.must(id);
      await this.removePartials(id);
      const file = join(this.backupDir(id), r.backupId);
      await offsite.fetchCopy({
        ...p, url: r.url, about: r.about, secret: r.secret, storedBytes: r.storedBytes, sizeBytes: r.sizeBytes, sha256: r.sha256, dest: `${file}.tar.gz`,
        sidecar: { path: `${file}.json`, body: JSON.stringify({ key: r.key, sha256: r.sha256, sizeBytes: r.sizeBytes, contentBytes: null }) },
      }).catch((e: Error) => { this.log(`bringing back the copy of ${id} failed: ${e.message}`); throw e; });
      this.log(`brought back ${id}/${r.backupId} from its copy off the server (${r.sizeBytes} bytes, SHA-256 as sent)`);
      return this.exported((await this.sidecar(id, r.key))!);
    })));
  }

  restoreBackup(id: string, backupId: string): Promise<void> {
    return this.serial(id, async () => {
      const i = await this.must(id);
      if (!BACKUP_RE.test(backupId) || !(await this.listBackups(id)).some((b) => b.id === backupId)) throw new HostdError(404, 'not_found', 'No such backup.');
      await this.notMoved(id);
      const wasRunning = i.State.Running;
      await this.docker.stop(this.name(id));
      await this.job(id, `find /data -mindepth 1 -delete && tar -xzf /backups/${backupId}.tar.gz -C /data && rm -f /data/core/.share-group-v1`, false);
      if (wasRunning) {
        await this.docker.start(this.name(id));
        await this.waitReady(id, Number(i.Config.Labels?.[LABEL.port]));
        await this.markAsleep(id, false);
      }
      this.log(`restored ${id} from ${backupId}`);
    });
  }

  /* ------------------------------------------------------------- watchdog */

  /**
   * One check: if the host is short of memory, stop every running computer (the host's other services come first). They are
   * marked asleep: the backend still has them as running, so only a knock on their address (when the memory is back:
   * `start` checks it) brings them up again.
   */
  async watchdogTick(): Promise<number> {
    if (this.c.MIN_AVAILABLE_MB <= 0) return 0;
    const avail = await this.d.memAvailableMb?.();
    if (avail == null || avail >= this.c.MIN_AVAILABLE_MB) return 0;
    const running = (await this.computers()).filter((x) => x.State === 'running');
    for (const x of running) {
      try { await this.docker.stop(`lc-${x.Labels[LABEL.computer]}`, 5); await this.markAsleep(x.Labels[LABEL.computer]!, true); } catch (e) { this.log(`watchdog: could not stop ${x.Labels[LABEL.computer]}: ${(e as Error).message}`); }
    }
    if (running.length) this.log(`ALERT watchdog: host MemAvailable ${avail} MB < ${this.c.MIN_AVAILABLE_MB} MB; stopped ${running.length} computer(s)`);
    return running.length;
  }

  /**
   * One look at Docker's events for computers that ran out of memory: under gVisor one program over the limit ends the whole
   * computer, and Docker starts it again. `inspect` can't tell: `OOMKilled` is false again at the next start. Docker keeps
   * its last 256 events in memory only, so one may be missed when Docker itself restarts; none is made up.
   */
  async memoryTick(): Promise<void> {
    const now = this.now();
    let events: DockerEvent[];
    try { events = await this.docker.containerEvents(now - EVENTS_BACK_MS, now, ['oom', 'die', 'start'], LABEL.computer); this.eventsRefused = false; } catch (e) {
      // said once: a proxy that hides /events (EVENTS=0), or a Docker that is down
      if (!this.eventsRefused) this.log(`Docker's events can't be read, so a computer that runs out of memory isn't noticed: ${(e as Error).message}`);
      this.eventsRefused = true;
      return;
    }
    for (const [id, at] of memoryRestarts(events)) {
      if (at <= (this.outOfMemory.get(id) ?? 0)) continue;
      this.outOfMemory.set(id, at);
      this.log(`${id} ran out of memory at ${new Date(at).toISOString()} and was started again`);
    }
    for (const [id, at] of this.outOfMemory) if (now - at >= OOM_KEPT_MS) this.outOfMemory.delete(id);
  }
}

export { DockerError };

import { z } from 'zod';

/**
 * Everything labib-hostd reads from its environment (README.md lists them). The token is the only secret; it comes from
 * the environment, never from a file in the repository.
 */
const int = (d: number, min = 0) => z.string().optional().transform((v) => (v === undefined || v === '' ? d : Number(v))).pipe(z.number().int().min(min));
const num = (d: number) => z.string().optional().transform((v) => (v === undefined || v === '' ? d : Number(v))).pipe(z.number().positive());

const EnvSchema = z.object({
  PORT: int(8787, 1),
  /** hostd runs on the host's network (deploy/compose.yml) and listens on loopback only: nginx and the backend's tunnel reach it there, the computers never */
  HOST: z.string().default('127.0.0.1'),
  /** the Bearer token the backend sends (>= 32 characters): one per host, kept in the backend's COMPUTE_HOSTS */
  HOSTD_TOKEN: z.string().min(32, 'HOSTD_TOKEN must be at least 32 characters'),
  /**
   * the secret nginx sends with a knock (`X-Labib-Knock`, from /etc/nginx/labib/knock-token.conf; >= 32 characters): a
   * knock wakes a computer, so only nginx may make one
   */
  KNOCK_TOKEN: z.string().min(32, 'KNOCK_TOKEN must be at least 32 characters'),
  /** the Docker Engine API, through docker-socket-proxy (never the raw socket), published on this host's loopback */
  DOCKER_URL: z.string().url().default('http://127.0.0.1:2375'),
  /**
   * the OCI runtime each computer runs under: gVisor's `runsc` (README, "gVisor"), so a computer's programs never reach the
   * host's kernel directly. `runc` (Docker's own) only on a development host; a missing runtime refuses to create computers
   */
  HOSTD_RUNTIME: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,40}$/).default('runsc'),
  /**
   * the runtime of backup and restore jobs, when not the computers' own: plain `runsc` while the computers run under
   * `runsc-net` (gVisor with `--net-raw`, which the network hold's rules need; README, "gVisor")
   */
  HOSTD_JOB_RUNTIME: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,40}$/).optional(),
  /**
   * 1: Chromium on the computers runs with --no-sandbox. Only a fallback for a host without gVisor, where the container
   * can't make the namespaces Chromium's sandbox needs; off by default (labib/images/computer/setup.sh)
   */
  CHROMIUM_NO_SANDBOX: z.enum(['0', '1']).default('0'),
  /**
   * the DNS servers a computer under gVisor uses (IP addresses, space- or comma-separated). gVisor's netstack can't reach
   * Docker's own resolver (127.0.0.11, reached through rules gVisor never passes through) on the computers' network, so
   * hostd gives them real ones (`LABIB_DNS`; labib-computer writes them into resolv.conf). Unset: the host's own (this
   * service runs on the host's network, so /etc/resolv.conf is the host's), less loopback ones; none: 1.1.1.1 and 9.9.9.9
   */
  HOSTD_DNS: z.string().optional(),
  /** the computer image, local to this host; the backend cannot choose another */
  IMAGE: z.string().default('labib-computer:latest'),
  /**
   * the Docker network the computers are on: a bridge with inter-container traffic off (`enable_icc=false`), so one
   * computer can't reach another. hostd makes it when it is missing and refuses to create computers on one that isn't so
   */
  NETWORK: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,60}$/).default('labib-computers-isolated'),
  /** a computer's address is https://<id>.<COMPUTER_DOMAIN> */
  COMPUTER_DOMAIN: z.string().regex(/^[a-z0-9.-]+$/).default('c.labib.bot'),
  /** host ports the computers' gateways are published on, on 127.0.0.1 only (nginx proxies to them) */
  PORT_FIRST: int(32100, 1024),
  PORT_LAST: int(32199, 1024),
  /** the nginx map this service writes (<id> 127.0.0.1:<port>;); the host reloads nginx when it changes */
  MAP_FILE: z.string().default('/nginx/computers.map'),
  /** what the host's own service leaves here for hostd to read, and hostd can't write: `reboot-required` (deploy/labib-nginx-sync) */
  HOST_DIR: z.string().default('/host'),
  /** where backups go: the same path on the host and inside this container (the helper containers bind it) */
  BACKUP_DIR: z.string().default('/srv/labib/backups'),
  /** backups kept per kind (nightly, manual) */
  BACKUPS_KEPT: int(7, 1),
  /**
   * the free disk a backup must leave (MiB): one that might leave less isn't begun (`503 backup_no_room`), because the
   * computers write to the same disk. 10 GB: the backend tells the owner at 30 GB free, and once more at 12
   */
  BACKUP_RESERVE_MB: int(10_240, 0),
  /**
   * how fast copies go to the store off this server and are read back (MB a second, 0: no limit). The store itself is the
   * backend's setting: this host gets signed addresses for each copy and holds no key of it (README, "Copies off the server")
   */
  OFFSITE_MB_PER_S: int(20, 0),
  /**
   * Each computer gets its plan's real size (labib/server/src/plans.ts). These are the host's safety caps, not a size:
   * a request above one is refused (`409 too_big`), never cut down, so a computer is always the size the app shows. The
   * defaults fit the largest plan (4 vCPU, 32 GB, 80 GB).
   */
  MAX_COMPUTERS: int(1, 0),
  MAX_CPUS: num(4),
  MAX_MEMORY_MB: int(32_768, 256),
  MAX_DISK_GB: int(80, 1),
  /**
   * how a computer's disk is held to its plan: `quota` (the default) makes its volume with Docker's `size` option, an XFS
   * project quota (Docker's data root must be on XFS mounted with `pquota`; README, "Disk"); `none` leaves it unlimited
   * (a development host), and the computer then says it has no disk limit
   */
  DISK_LIMIT: z.enum(['quota', 'none']).default('quota'),
  PIDS_LIMIT: int(2048, 64),
  SHM_MB: int(512, 64),
  /** run the computers with no-new-privileges (1, the default; 0 only where the Docker can't, e.g. a confined snap Docker) */
  NO_NEW_PRIVILEGES: z.enum(['0', '1']).default('1'),
  /** the host's MemAvailable under which every running computer is stopped (0: no watchdog) */
  MIN_AVAILABLE_MB: int(800, 0),
  WATCHDOG_SECONDS: int(15, 1),
  /** how long a start waits for the computer's /api/health, and a create for its public address */
  READY_TIMEOUT_SECONDS: int(120, 1),
  PUBLIC_TIMEOUT_SECONDS: int(240, 0),
  /** how long a /secure knock waits for an in-flight wake before answering 503 (keeps clients out of exponential backoff; must stay under nginx's 15 s proxy_read_timeout; 0 disables) */
  KNOCK_HOLD_SECONDS: int(10, 0),
  /** requests per minute per client address (the backend makes few) */
  RATE_LIMIT_PER_MIN: int(120, 1),
});

export type HostdConfig = ReturnType<typeof loadConfig>;

export function loadConfig(env: Record<string, string | undefined> = process.env) {
  const r = EnvSchema.safeParse(env);
  if (!r.success) throw new Error(`Bad configuration:\n - ${r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n - ')}`);
  const e = r.data;
  if (e.PORT_LAST < e.PORT_FIRST) throw new Error('Bad configuration:\n - PORT_LAST is below PORT_FIRST');
  return { ...e, DOCKER_URL: e.DOCKER_URL.replace(/\/+$/, '') };
}

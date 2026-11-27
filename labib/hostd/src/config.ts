import { z } from 'zod';

/**
 * Everything labib-hostd reads from its environment (README.md lists them). The token is the only secret; it comes from
 * the environment, never from a file in the repository.
 */
const int = (d: number, min = 0) => z.string().optional().transform((v) => (v === undefined || v === '' ? d : Number(v))).pipe(z.number().int().min(min));
const num = (d: number) => z.string().optional().transform((v) => (v === undefined || v === '' ? d : Number(v))).pipe(z.number().positive());

const EnvSchema = z.object({
  PORT: int(8787, 1),
  HOST: z.string().default('0.0.0.0'),
  /** the Bearer token the backend sends (>= 32 characters): one per host, kept in the backend's COMPUTE_HOSTS */
  HOSTD_TOKEN: z.string().min(32, 'HOSTD_TOKEN must be at least 32 characters'),
  /** the Docker Engine API, through docker-socket-proxy (never the raw socket) */
  DOCKER_URL: z.string().url().default('http://docker-proxy:2375'),
  /** the computer image, local to this host; the backend cannot choose another */
  IMAGE: z.string().default('labib-computer:latest'),
  /** the Docker network the computers (and this service, to reach them) are on */
  NETWORK: z.string().default('labib-computers'),
  /** a computer's address is https://<id>.<COMPUTER_DOMAIN> */
  COMPUTER_DOMAIN: z.string().regex(/^[a-z0-9.-]+$/).default('c.labib.bot'),
  /** host ports the computers' gateways are published on, on 127.0.0.1 only (nginx proxies to them) */
  PORT_FIRST: int(32100, 1024),
  PORT_LAST: int(32199, 1024),
  /** the nginx map this service writes (<id> 127.0.0.1:<port>;); the host reloads nginx when it changes */
  MAP_FILE: z.string().default('/nginx/computers.map'),
  /** where backups go: the same path on the host and inside this container (the helper containers bind it) */
  BACKUP_DIR: z.string().default('/srv/labib/backups'),
  /** backups kept per kind (nightly, manual) */
  BACKUPS_KEPT: int(7, 1),
  /** hard limits: no request gets more; a bigger one is cut down to these */
  MAX_COMPUTERS: int(1, 0),
  MAX_CPUS: num(1),
  MAX_MEMORY_MB: int(2500, 256),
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

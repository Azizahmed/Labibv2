/**
 * labib-hostd: `pnpm --filter @labib/hostd start` (settings from the environment, see README.md). Checks Docker, the
 * image and the network, writes the nginx map once, then serves the API and runs the memory watchdog.
 */
import { readFile } from 'node:fs/promises';
import { serve } from '@hono/node-server';
import { loadConfig } from './config';
import { Docker } from './docker';
import { Hostd, computerDns, hostReboot, isGvisor } from './hostd';
import { createApp } from './http';

const stamp = (line: string): void => console.log(`${new Date().toISOString()} ${line}`);

/** the host's MemAvailable: /proc/meminfo inside a container shows the host's (no lxcfs on these hosts) */
export async function memAvailableMb(path = '/proc/meminfo'): Promise<number | null> {
  try {
    const m = /^MemAvailable:\s+(\d+) kB/m.exec(await readFile(path, 'utf8'));
    return m ? Math.floor(Number(m[1]) / 1024) : null;
  } catch { return null; }
}

let config;
try { config = loadConfig(); } catch (e) { console.error(e instanceof Error ? e.message : e); process.exit(1); }

const docker = new Docker(config.DOCKER_URL);
let dns: ReturnType<typeof computerDns>;
try { dns = computerDns(config.HOSTD_DNS, await readFile('/etc/resolv.conf', 'utf8').catch(() => '')); } catch (e) { console.error((e as Error).message); process.exit(1); }
const hostd = new Hostd(config, { docker, memAvailableMb: () => memAvailableMb(), rebootRequired: () => hostReboot(config.HOST_DIR), log: stamp, dns: dns.servers });
if (isGvisor(config.HOSTD_RUNTIME)) stamp(`computers under gVisor resolve names through ${dns.servers.join(', ')} (${dns.from === 'HOSTD_DNS' ? 'HOSTD_DNS' : dns.from === 'host' ? "the host's resolv.conf" : 'the default; neither HOSTD_DNS nor the host named one'})`);

try {
  const runtimes = await docker.runtimes();
  if (runtimes && config.HOSTD_RUNTIME !== 'runc' && !(config.HOSTD_RUNTIME in runtimes)) stamp(`WARNING: the OCI runtime ${config.HOSTD_RUNTIME} (HOSTD_RUNTIME) is not installed; creating computers will fail until gVisor is (README, "gVisor")`);
  if (runtimes && config.HOSTD_JOB_RUNTIME && config.HOSTD_JOB_RUNTIME !== 'runc' && !(config.HOSTD_JOB_RUNTIME in runtimes)) stamp(`WARNING: the OCI runtime ${config.HOSTD_JOB_RUNTIME} (HOSTD_JOB_RUNTIME) is not installed; backups will fail until it is (README, "gVisor")`);
  if (config.HOSTD_RUNTIME === 'runc') stamp('WARNING: HOSTD_RUNTIME=runc: computers run without gVisor (development hosts only)');
  const net = await docker.network(config.NETWORK);
  if (net && net.Options['com.docker.network.bridge.enable_icc'] !== 'false') stamp(`WARNING: the Docker network ${config.NETWORK} lets computers reach each other; creating computers will fail (README, "Isolation")`);
  if (!(await docker.imageExists(config.IMAGE))) stamp(`WARNING: the image ${config.IMAGE} is not on this host; creating computers will fail`);
  await hostd.writeMap();
  await hostd.cleanupAtStart();
  await hostd.reattachAtStart();
} catch (e) {
  stamp(`WARNING: Docker check failed: ${(e as Error).message}`);
}

const app = createApp(hostd, config);
const server = serve({ fetch: app.fetch, port: config.PORT, hostname: config.HOST }, (i) =>
  stamp(`labib-hostd listening on ${i.address}:${i.port} (image ${config.IMAGE}, runtime ${config.HOSTD_RUNTIME}, at most ${config.MAX_COMPUTERS} computer(s), at most ${config.MAX_CPUS} CPU / ${config.MAX_MEMORY_MB} MB / ${config.MAX_DISK_GB} GB each (disk: ${config.DISK_LIMIT}), watchdog under ${config.MIN_AVAILABLE_MB} MB)`));

const tick = setInterval(() => {
  hostd.watchdogTick().catch((e) => stamp(`watchdog: ${(e as Error).message}`));
  void hostd.memoryTick();
}, config.WATCHDOG_SECONDS * 1000);

for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.on(sig, () => {
    clearInterval(tick);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5_000).unref();
  });
}
process.on('unhandledRejection', (e) => stamp(`unhandled rejection: ${e instanceof Error ? e.message : String(e)}`));

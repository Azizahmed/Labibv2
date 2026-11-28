/**
 * The two users of a Labib computer on a real Linux, in Docker (opt-in, needs the network for one apt package):
 *   LABIB_HEADLESS_DOCKER=1 pnpm --filter @labib/headless test
 * The image's own start script (`labib-computer prepare`, `as-core`) sets the folders up and starts a probe the way it
 * starts the core; the probe installs `agentUser.ts` and reports what its children can and cannot do.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { afterAll, describe, expect, it } from 'vitest';

const ON = process.env.LABIB_HEADLESS_DOCKER === '1';
const IMAGE = 'node:22-bookworm-slim';
const here = resolve(__dirname, '..');

const PROBE = `
import { execFile, execFileSync, exec, execSync, fork, spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { runChildrenAs, giveToAgentUser, honourDacOverride } from './agentUser.mjs';
import { access, accessSync, constants, existsSync } from 'node:fs';
import { access as paccess } from 'node:fs/promises';
const out = {};
const caps = (pid) => readFileSync('/proc/' + pid + '/status', 'utf8').match(/^CapEff:\\s*(\\w+)/m)[1];
out.coreUid = process.getuid();
out.coreCaps = caps('self');
runChildrenAs('labib');
out.childUid = execFileSync('id', ['-u'], { encoding: 'utf8' }).trim();
out.childCaps = execFileSync('sh', ['-c', 'grep ^CapEff /proc/self/status'], { encoding: 'utf8' }).trim();
out.childReadsCore = spawnSync('cat', ['/data/core/secret']).status;
out.childListsCore = spawnSync('ls', ['/data/core']).status;
out.shellLine = execSync('id -un', { encoding: 'utf8' }).trim();
out.promisified = (await promisify(execFile)('id', ['-u'], { encoding: 'utf8' })).stdout.trim();
out.execCallback = await new Promise((r) => exec('id -u', (e, so) => r(e ? 'error' : so.trim())));
out.spawnShell = await new Promise((r) => { const c = spawn('id', ['-un'], { shell: true }); let s = ''; c.stdout.on('data', (d) => (s += d)); c.on('close', () => r(s.trim())); });
out.regain = spawnSync('setpriv', ['--reuid=0', 'id', '-u']).status;
execFileSync('sh', ['-c', 'umask 077; echo signed-in > /data/home/cred.json']);
out.coreReadsAgent = readFileSync('/data/home/cred.json', 'utf8').trim();
execFileSync('sh', ['-c', 'mkdir -m 700 /data/home/locked && cp /bin/true /data/home/locked/tool && echo x > /data/home/locked/f && chmod 600 /data/home/locked/f']);
out.existsBefore = existsSync('/data/home/locked/tool');
honourDacOverride();
out.existsAfter = existsSync('/data/home/locked/tool');
out.missing = existsSync('/data/home/locked/none');
try { accessSync('/data/home/locked/tool', constants.X_OK); out.runnable = true; } catch { out.runnable = false; }
try { accessSync('/data/home/locked/f', constants.X_OK); out.plainRunnable = true; } catch (e) { out.plainRunnable = e.code; }
out.promiseAccess = await paccess('/data/home/locked/f', constants.R_OK).then(() => true, (e) => e.code);
out.cbAccess = await new Promise((r) => access('/data/home/locked/tool', constants.X_OK, (e) => r(e ? e.code : true)));
out.cbMissing = await new Promise((r) => access('/data/home/locked/none', (e) => r(e ? e.code : true)));
writeFileSync('/data/workspace/from-core.md', 'core\\n');
out.agentAppends = spawnSync('sh', ['-c', 'echo agent >> /data/workspace/from-core.md']).status;
mkdirSync('/data/home/.labib/profile', { recursive: true, mode: 0o700 });
out.beforeGive = spawnSync('touch', ['/data/home/.labib/profile/x']).status;
giveToAgentUser('/data/home/.labib/profile', 'labib');
out.afterGive = spawnSync('touch', ['/data/home/.labib/profile/x']).status;
const sleeper = spawn('sleep', ['300'], { detached: true, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 300));
out.sleeperUid = readFileSync('/proc/' + sleeper.pid + '/status', 'utf8').match(/^Uid:\\s*(\\d+)/m)[1];
out.killed = await new Promise((r) => { sleeper.on('exit', (code, sig) => r(sig)); process.kill(-sleeper.pid, 'SIGKILL'); });
writeFileSync('/tmp/child.mjs', 'process.send(process.getuid()); process.exit(0);');
out.forked = await new Promise((r) => { const c = fork('/tmp/child.mjs'); c.on('message', (m) => r(String(m))); c.on('error', () => r('error')); });
console.log('PROBE ' + JSON.stringify(out));
`;

const RUN = `set -e
apt-get update -qq >/dev/null && apt-get install -y -qq --no-install-recommends acl >/dev/null
useradd -d /data/home -s /bin/bash labib && useradd -r -M -d /data/core -s /usr/sbin/nologin labib-core
mkdir -p /data/core && echo top-secret > /data/core/secret && chmod 0644 /data/core/secret
/t/labib-computer prepare
cp /t/probe.mjs /t/agentUser.mjs /data/home/.labib/ && chmod 0644 /data/home/.labib/*.mjs
echo "labib=$(id -u labib)"
cd /data/home/.labib && /t/labib-computer as-core node /data/home/.labib/probe.mjs
`;

describe.skipIf(!ON)('the core and the agents as two users, in Docker', () => {
  const dir = ON ? mkdtempSync(join(homedir(), '.labib-agentuser-e2e-')) : '';
  afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

  it('runs every child as labib with no capabilities, keeps the core\'s folder shut to them, and still lets the core read, stop and hand over', async () => {
    await build({ entryPoints: [join(here, 'src/agentUser.ts')], bundle: true, platform: 'node', format: 'esm', target: 'node22', outfile: join(dir, 'agentUser.mjs'), logLevel: 'error' });
    writeFileSync(join(dir, 'probe.mjs'), PROBE);
    writeFileSync(join(dir, 'run.sh'), RUN);
    copyFileSync(join(here, '../../labib/images/computer/labib-computer'), join(dir, 'labib-computer'));
    const text = execFileSync('docker', ['run', '--rm', '-v', `${dir}:/t:ro`, IMAGE, 'bash', '/t/run.sh'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 280_000 });
    const labib = /labib=(\d+)/.exec(text)?.[1];
    const out = JSON.parse(/PROBE (.*)/.exec(text)?.[1] ?? '{}');
    if (process.env.LABIB_DEBUG) console.log(text);
    expect(out.coreUid).not.toBe(0);
    // setuid, setgid, kill, dac_override, chown, fowner: bits 7, 6, 5, 1, 0, 3
    expect(BigInt(`0x${out.coreCaps}`)).toBe((1n << 7n) | (1n << 6n) | (1n << 5n) | (1n << 1n) | (1n << 0n) | (1n << 3n));
    expect(out).toMatchObject({
      childUid: labib, childCaps: 'CapEff:\t0000000000000000', shellLine: 'labib', promisified: labib, execCallback: labib, spawnShell: 'labib',
      coreReadsAgent: 'signed-in', existsBefore: false, existsAfter: true, missing: false, runnable: true, plainRunnable: 'EACCES', promiseAccess: true, cbAccess: true, cbMissing: 'ENOENT', agentAppends: 0, afterGive: 0, sleeperUid: labib, killed: 'SIGKILL', forked: labib,
    });
    expect(out.childReadsCore).not.toBe(0);
    expect(out.childListsCore).not.toBe(0);
    expect(out.regain).not.toBe(0);
    expect(out.beforeGive).not.toBe(0);
  }, 300_000);
});

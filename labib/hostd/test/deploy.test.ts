import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { BASH } from './sh';

/** The host setup (deploy/setup-host.sh): the limits it gives hostd, from the machine it runs on, on either processor. */
const DEPLOY = join(__dirname, '../deploy');
const read = (f: string) => readFileSync(join(DEPLOY, f), 'utf8').replace(/\r\n/g, '\n');
/** bash reads the script on its input (a Windows checkout may have CRLF line endings) */
const limits = (...a: number[]) => {
  const [computers, cpus, memoryMb, diskGb, minAvailableMb] = execFileSync(BASH, ['-s', '--', 'limits', ...a.map(String)], { input: read('setup-host.sh'), encoding: 'utf8' }).trim().split(' ').map(Number);
  return { computers, cpus, memoryMb, diskGb, minAvailableMb };
};

describe('setup-host.sh', () => {
  it('sizes a host from its memory, processors and disk', () => {
    // Oracle A1.Flex, 2 OCPU / 12 GB with a 150 GB volume: Starter computers only
    expect(limits(11_900, 2, 150)).toEqual({ computers: 9, cpus: 2, memoryMb: 4096, diskGb: 12, minAvailableMb: 1190 });
    // 4 OCPU / 24 GB: up to Pro; the disk decides how many
    expect(limits(23_900, 4, 150)).toEqual({ computers: 10, cpus: 4, memoryMb: 8192, diskGb: 20, minAvailableMb: 2390 });
    // OVH SYS-GAME-2, 64 GB, 16 threads, 960 GB mirrored: up to Max
    expect(limits(64_000, 16, 890)).toEqual({ computers: 55, cpus: 4, memoryMb: 16_384, diskGb: 40, minAvailableMb: 6400 });
  });

  it('writes settings hostd accepts', () => {
    const names = [...read('setup-host.sh').matchAll(/echo "([A-Z_]+)=/g)].map((m) => m[1]!);
    expect(names).toEqual(expect.arrayContaining(['HOSTD_TOKEN', 'KNOCK_TOKEN', 'COMPUTER_DOMAIN', 'HOSTD_RUNTIME', 'MAX_COMPUTERS', 'DISK_LIMIT']));
    const known = loadConfig({ HOSTD_TOKEN: 't'.repeat(32), KNOCK_TOKEN: 'k'.repeat(32), HOSTD_JOB_RUNTIME: 'runsc', HOSTD_DNS: '1.1.1.1' });
    for (const n of names) expect(known).toHaveProperty(n);
  });

  it('leaves Chromium its sandbox under gVisor, lets computers start after a power cut, and keeps containers off the metadata service', () => {
    expect(read('setup-host.sh')).toMatch(/FLAGS="--platform=systrap --oci-seccomp=false --overlay2=root:dir=\$SCRATCH"/);
    expect(read('setup-host.sh').match(/runsc install .*\$FLAGS/g)).toHaveLength(2);
    expect(read('labib-host-firewall')).toMatch(/169\.254\.0\.0\/16.*DOCKER-USER -d "\$net" -j DROP/);
  });

  it('asks for a certificate key acme.sh still makes: it refuses ec-256 without --force', () => {
    for (const f of ['setup-host.sh', 'labib-nginx-sync']) expect([...read(f).matchAll(/--keylength (\S+)/g)].map((m) => m[1])).toEqual(['ec-384']);
  });
});

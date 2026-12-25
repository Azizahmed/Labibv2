import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { BASH, SH, shPath } from './sh';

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

  it('keeps containers off the host itself but for its web ports, and rotates its logs', () => {
    const fw = read('labib-host-firewall');
    expect(fw).toMatch(/for bridge in docker0 br-\+;/);
    expect(fw).toMatch(/INPUT -i "\$bridge" -p tcp -m multiport ! --dports 80,443 -m conntrack --ctstate NEW -j DROP/);
    expect(fw).toMatch(/INPUT -i "\$bridge" -p udp -m conntrack --ctstate NEW -j DROP/);
    expect(read('setup-host.sh')).toMatch(/apt-get install [^\n]*\blogrotate\b/);
  });

  it('keeps containers off the host by its public address too, where a provider’s NAT sends them back to it', () => {
    // the script itself, with an iptables that only writes down what it is asked: -C finds nothing, so every rule is added
    const at = mkdtempSync(join(tmpdir(), 'labib-firewall-'));
    const run = (conf: string) => {
      writeFileSync(join(at, 'conf'), conf);
      const fake = 'iptables() { [ "$2" != -C ] || return 1; echo "$*"; }; ip6tables() { return 1; }\n';
      return execFileSync(SH, ['-s'], { input: fake + read('labib-host-firewall'), encoding: 'utf8', env: { ...process.env, CONF: shPath(join(at, 'conf')) } }).split('\n');
    };
    const rules = run('PUBLIC_IP=203.0.113.7\n');
    const tcp = rules.indexOf('-w -I DOCKER-USER -d 203.0.113.7 -p tcp -m multiport ! --dports 80,443 -j DROP');
    expect(tcp).toBeGreaterThan(-1);
    expect(rules).toContain('-w -I DOCKER-USER -d 203.0.113.7 -p udp -j DROP');
    // each goes in at the top: the answers to connections from outside are let through last, so before every drop
    expect(rules.indexOf('-w -I DOCKER-USER -m conntrack --ctstate RELATED,ESTABLISHED -j RETURN')).toBeGreaterThan(tcp);
    // a host with no address known keeps the other rules
    expect(run('').filter((r) => /DOCKER-USER -d/.test(r))).toHaveLength(5);
    rmSync(at, { recursive: true, force: true });
    expect(read('setup-host.sh')).toMatch(/printf 'PUBLIC_IP=%s\\n' "\$public" > \/etc\/conf\.d\/labib-host-firewall/);
  });

  it('answers a computer by its names under any host’s domain, and sends one that moved to its new host', () => {
    const conf = read('nginx/labib-computers.conf');
    const names = [...conf.matchAll(/server_name "~(\S+)";/g)].map((m) => new RegExp(m[1]!));
    expect(names).toHaveLength(2);
    for (const re of names) {
      for (const n of ['c0123456789a.c.labib.bot', 'c0123456789a.oci1.c.labib.bot', 'c0123456789a.a.oci1.c.labib.bot']) expect(re.test(n)).toBe(true);
      for (const n of ['oci1.c.labib.bot', 'c0123456789a.labib.bot', 'c0123456789a.xc.labib.bot', 'c0123456789a.c.labib.bot.evil.com', 'c0123.c.labib.bot']) expect(re.test(n)).toBe(false);
    }
    // the upstream is one variable, so a moved computer never reaches the copy kept here; a file that isn't there yet is fine
    expect([...conf.matchAll(/proxy_pass (\S+);/g)].map((m) => m[1])).toEqual(['$labib_upstream', '$labib_upstream', 'http://127.0.0.1:8787/knock/$labib_cid']);
    expect(conf).toMatch(/include \/etc\/nginx\/labib\/map\/moved\.ma\[p\];/);
    expect(conf).toMatch(/proxy_ssl_verify on;/);
    // setup-host.sh gives the sites its host's name only
    expect(read('setup-host.sh')).toMatch(/s\/host1\\\.labib\\\.bot\/\$FQDN\/g/);
  });

  it('asks each nginx `if` about one variable: nginx refuses two joined, and the whole configuration with it', () => {
    for (const f of ['nginx/labib-computers.conf', 'nginx/labib-hostd.conf']) for (const [, about] of read(f).matchAll(/\bif \((\S+) /g)) expect(about, f).toMatch(/^\$\w+$/);
  });

  it('leaves nothing of a deleted computer’s certificate: acme.sh keeps the folder with its key', () => {
    const sync = read('labib-nginx-sync');
    expect(sync.indexOf('rm -rf "$ACME_HOME/${name}_ecc"')).toBeGreaterThan(sync.indexOf('--remove -d "$name"'));
    // the name comes from a file name matched by c*.c.labib.bot.crt or c*.<domain>.crt, never empty
    expect(sync).toMatch(/for f in "\$CERTS"\/c\*\.c\.labib\.bot\.crt "\$CERTS"\/c\*\."\$DOMAIN"\.crt; do/);
  });

  it('leaves a note for hostd: does this host wait for a restart (Ubuntu, Debian); a host without apt gets none', () => {
    const sync = read('labib-nginx-sync');
    const note = /^reboot_note\(\) \{\n[\s\S]*?\n\}\n/m.exec(sync)![0];
    const at = mkdtempSync(join(tmpdir(), 'labib-reboot-'));
    const run = () => {
      execFileSync(SH, ['-s'], { input: `${note}reboot_note\n`, env: { ...process.env, HOST_DIR: shPath(join(at, 'host')), REBOOT_MARK: shPath(join(at, 'mark')), APT_ETC: shPath(join(at, 'apt')) } });
      return existsSync(join(at, 'host', 'reboot-required')) ? readFileSync(join(at, 'host', 'reboot-required'), 'utf8').trim() : null;
    };
    expect(run()).toBeNull();
    mkdirSync(join(at, 'apt'));
    expect(run()).toBe('no');
    writeFileSync(join(at, 'mark'), '');
    expect(run()).toBe('yes');
    rmSync(join(at, 'mark'));
    expect(run()).toBe('no');
    rmSync(at, { recursive: true, force: true });
    // from a folder of root's that hostd can only read: never the host's /run, where Docker's socket is
    expect(sync).toMatch(/HOST_DIR=\$\{HOST_DIR:-\/var\/lib\/labib-host\}/);
    const code = read('compose.yml').split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
    expect(code).toMatch(/- \/var\/lib\/labib-host:\/host:ro/);
    expect(code).not.toMatch(/- \/(var\/)?run:/);
    expect(loadConfig({ HOSTD_TOKEN: 't'.repeat(32), KNOCK_TOKEN: 'k'.repeat(32) }).HOST_DIR).toBe('/host');
  });

  it('lets hostd read Docker’s events, which tell why a computer restarted', () => {
    expect(read('compose.yml')).toMatch(/^ +EVENTS: 1$/m);
  });

  it('asks for a certificate key acme.sh still makes: it refuses ec-256 without --force', () => {
    for (const f of ['setup-host.sh', 'labib-nginx-sync']) expect([...read(f).matchAll(/--keylength (\S+)/g)].map((m) => m[1])).toEqual(['ec-384']);
  });
});

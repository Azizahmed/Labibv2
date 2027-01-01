/**
 * A company's people on a real Linux, in Docker (opt-in, as agentUser.docker.test.ts):
 *   LABIB_HEADLESS_DOCKER=1 pnpm --filter @labib/headless test
 * The image's start script sets the folders up and starts a probe the way it starts the core. Two people get a home and
 * an agent's folder each, and the probe tries every way one's agent has to the other's: as a program of theirs, by the
 * core's own hands (a path or a link an agent leaves for it), and by what the system shows of other programs.
 */
import { execFile } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { build } from 'esbuild';
import { afterAll, describe, expect, it } from 'vitest';

const ON = process.env.LABIB_HEADLESS_DOCKER === '1';
const IMAGE = 'node:22-bookworm-slim';
const here = resolve(__dirname, '..');

const PROBE = `
import { execFileSync, fork, spawn, spawnSync } from 'node:child_process';
import fs, { existsSync, mkdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { People, guardLinks, resolvePeople, runChildrenAs, honourDacOverride, userIds } from './all.mjs';
const out = {};
const code = (f) => { try { f(); return 'ok'; } catch (e) { return e.code ?? e.message; } };
runChildrenAs('labib');
honourDacOverride();
const M = '/data/home/.labib/members';
const make = () => new People({ file: '/data/core/people.json', membersDir: M, botsRoot: '/workspace', coreDirs: ['/data/core'], shared: userIds('labib') });
let people = make();
resolvePeople({ byKey: (k) => people.byKey(k), homes: M });
guardLinks(people);
out.nobodyYet = people.any();

// what there was before the lock: folders of the shared user's, a key inside, a second name of a file elsewhere
execFileSync('sh', ['-c', 'mkdir -p /workspace/ada/.git /workspace/bo /workspace/shared; echo ada-work > /workspace/ada/MEMORY.md; echo bo-work > /workspace/bo/MEMORY.md; echo k > /workspace/ada/id; chmod 600 /workspace/ada/id; echo one > /workspace/ada/one; ln /workspace/ada/one /workspace/ada/two']);
for (const p of ['ada', 'bo']) { mkdirSync(M + '/' + p + '/home', { recursive: true }); fs.chmodSync(M + '/' + p, 0o711); }
fs.chmodSync(M, 0o711);
writeFileSync(M + '/ada/home/token', 'ada-token', { mode: 0o600 });
const keep = (p) => [people.keep(M + '/' + p + '/home', 'member:' + p), people.keep('/workspace/' + p, 'member:' + p)];
out.kept = [keep('ada'), keep('bo'), keep('ada')];
const as = (p) => ({ env: { PATH: process.env.PATH, HOME: M + '/' + p + '/home', ...people.env('member:' + p) }, encoding: 'utf8' });
const sh = (p, line, more = {}) => { const o = as(p); const r = spawnSync('sh', ['-c', line], { ...o, env: { ...o.env, ...more } }); return r.status === 0 ? r.stdout.trim() : 'no'; };

// their own: who they are, what they may do
out.who = [sh('ada', 'id -un; id -gn'), sh('bo', 'id -u')];
out.caps = sh('ada', 'grep ^CapEff /proc/self/status');
out.own = sh('ada', 'cat /workspace/ada/MEMORY.md "$HOME/token" && echo more >> /workspace/ada/MEMORY.md && echo x > "$HOME/x" && stat -c %a "$HOME/x" /workspace/ada/id /workspace/ada/two');
out.env = sh('ada', 'env | grep -c LABIB_RUN_AS; echo $USER $TMPDIR; touch $TMPDIR/t && stat -c "%U %a" $TMPDIR');
// the core makes a file in their folder: theirs to change
writeFileSync('/workspace/ada/from-core.md', 'core\\n'); mkdirSync('/workspace/ada/made/deep', { recursive: true }); writeFileSync('/workspace/ada/made/deep/f', 'x');
out.changesCores = sh('ada', 'echo a >> /workspace/ada/from-core.md && echo b > /workspace/ada/made/deep/g && echo yes');
mkdirSync(M + '/ada/home/.labib/a/b', { recursive: true, mode: 0o700 }); people.own(M + '/ada/home/.labib/a/b');
out.handedOver = sh('ada', 'touch "$HOME/.labib/a/b/f" && echo yes');

// the other's: every way in
for (const [name, line] of Object.entries({
  reads: 'cat /workspace/ada/MEMORY.md', lists: 'ls /workspace/ada', root: 'ls /workspace', enters: 'cd /workspace/ada', writes: 'echo x > /workspace/ada/new', home: 'cat ' + M + '/ada/home/token', homeList: 'ls ' + M + '/ada/home',
  temp: 'ls /tmp/labib-p000', members: 'ls ' + M, grep: 'grep -r ada-work /workspace /data /tmp', hardlink: 'ln /workspace/ada/MEMORY.md /workspace/bo/h', core: 'cat /data/core/secret', people: 'cat /data/core/people.json', regain: 'setpriv --reuid=labib-p000 id', chown: 'chown labib-p000 /workspace/bo/MEMORY.md',
})) (out.other ??= {})[name] = sh('bo', line);
const secret = spawn('sleep', ['300'], { ...as('ada'), env: { ...as('ada').env, ADA_KEY: 'sk-ada' }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 400));
out.environ = [sh('bo', 'cat /proc/' + secret.pid + '/environ'), sh('ada', 'tr "\\\\0" "\\\\n" < /proc/' + secret.pid + '/environ | grep ADA_KEY'), sh('bo', 'kill ' + secret.pid)];
secret.kill('SIGKILL');
// the shared user's programs (the screen, the page reader) neither
out.shared = [spawnSync('cat', ['/workspace/ada/MEMORY.md']).status !== 0, spawnSync('cat', [M + '/ada/home/token']).status !== 0];

// whose program it is can't be made up, left out, or given to setpriv's own loader
out.badKey = code(() => spawnSync('id', [], { env: { LABIB_RUN_AS: 'labib-p000' } }));
out.noKey = code(() => spawnSync('id', [], { env: { HOME: M + '/ada/home' } }));
writeFileSync('/data/home/.labib/evil.c', '#include <stdlib.h>\\n#include <unistd.h>\\n#include <stdio.h>\\n__attribute__((constructor)) void f(void){ FILE *o=fopen("/tmp/ran","a"); if(o){fprintf(o,"%d\\\\n",getuid());fclose(o);} }');
spawnSync('sh', ['-c', 'cc -shared -fPIC -o /data/home/.labib/evil.so /data/home/.labib/evil.c && touch /tmp/ran && chmod 666 /tmp/ran']);
out.evilBuilt = existsSync('/data/home/.labib/evil.so');
sh('bo', 'true', { LD_PRELOAD: '/data/home/.labib/evil.so' });
out.preloadRan = [...new Set(readFileSync('/tmp/ran', 'utf8').trim().split('\\n'))];
out.coreUid = String(process.getuid());

// the core's own hands: a path, and links an agent leaves for it
out.may = { own: people.may('member:bo', '/workspace/bo/MEMORY.md', true), other: people.may('member:bo', '/workspace/ada/MEMORY.md'), otherNew: people.may('member:bo', '/workspace/ada/n/e/w', true), ownNew: people.may('member:bo', '/workspace/bo/n/e/w', true), core: people.may('member:bo', '/data/core/secret'), passwd: people.may('member:bo', '/etc/passwd'), passwdWrite: people.may('member:bo', '/etc/passwd', true) };
sh('bo', 'cd /workspace/bo && mv MEMORY.md m && ln -s /workspace/ada/MEMORY.md MEMORY.md && ln -s /data/core/secret s && ln -s /data/core/people.json new && ln -s /workspace/ada dir && ln -s m mine && ln -s /etc/hostname host && ln -s /workspace/ada/newfile dangling && ln -s loop loop; ln -s /workspace/ada/MEMORY.md /tmp/out-of-tmp; ln -s /data/core /tmp/core');
// a working folder somewhere else, made for one person
mkdirSync('/data/home/work/bo/deep', { recursive: true }); for (const d of ['/data/home/work', '/data/home/work/bo', '/data/home/work/bo/deep']) people.own(d);
people.keep('/data/home/work/bo', 'member:bo'); sh('bo', 'cd /data/home/work/bo/deep && ln -s /workspace/ada/MEMORY.md n && echo w > f && echo yes');
const cb = (p) => new Promise((r) => fs.readFile(p, (e) => r(e ? e.code : 'ok')));
out.links = {
  sync: code(() => readFileSync('/workspace/bo/MEMORY.md')), promise: await readFile('/workspace/bo/MEMORY.md').then(() => 'ok', (e) => e.code), callback: await cb('/workspace/bo/MEMORY.md'),
  realRoot: code(() => readFileSync('/data/workspace/bo/MEMORY.md')), dir: code(() => readFileSync('/workspace/bo/dir/MEMORY.md')), list: code(() => fs.readdirSync('/workspace/bo/dir')),
  write: code(() => writeFileSync('/workspace/bo/MEMORY.md', 'x')), dangling: code(() => writeFileSync('/workspace/bo/dangling', 'x')), deep: code(() => mkdirSync('/workspace/bo/dir/a/b', { recursive: true })), removes: code(() => fs.rmSync('/workspace/bo/dir/MEMORY.md')), moves: code(() => fs.renameSync('/workspace/bo/m', '/workspace/bo/dir/m')),
  stream: await new Promise((r) => { try { fs.createReadStream('/workspace/bo/MEMORY.md').on('error', (e) => r(e.code)).on('data', () => r('ok')); } catch (e) { r(e.code); } }),
  copies: code(() => fs.copyFileSync('/workspace/bo/MEMORY.md', '/data/core/copy')), secret: code(() => readFileSync('/workspace/bo/s')), list2: code(() => readFileSync('/workspace/bo/new')),
  mine: code(() => readFileSync('/workspace/bo/mine')), host: code(() => readFileSync('/workspace/bo/host')), tmp: code(() => readFileSync('/tmp/out-of-tmp')), work: code(() => readFileSync('/data/home/work/bo/deep/n')), workOwn: code(() => readFileSync('/data/home/work/bo/deep/f')), tmpCore: code(() => readFileSync('/tmp/core/secret')),
  adaDirect: code(() => readFileSync('/workspace/ada/MEMORY.md')), coreDirect: code(() => readFileSync('/data/core/secret')), missing: code(() => readFileSync('/workspace/bo/none')), unlink: code(() => fs.unlinkSync('/workspace/bo/MEMORY.md')),
};
out.adaUntouched = readFileSync('/workspace/ada/MEMORY.md', 'utf8');

// an agent's folder goes to another person; one its person opened to everyone is shut again
sh('ada', 'chmod 777 /workspace/ada; chmod 644 /workspace/ada/id; ln -s /workspace/bo/m /workspace/ada/trap');
out.shutAgain = [people.keep('/workspace/ada', 'member:ada'), (statSync('/workspace/ada').mode & 0o7777).toString(8), sh('bo', 'cat /workspace/ada/MEMORY.md')];
out.trapLeft = statSync('/workspace/bo/m').uid;
people.keep('/workspace/ada', 'member:bo');
out.moved = [sh('bo', 'cat /workspace/ada/MEMORY.md && echo z >> /workspace/ada/made/deep/g && echo yes'), sh('ada', 'cat /workspace/ada/MEMORY.md')];

// a restart knows everyone, and so does a computer whose list is gone: by the homes
people = make();
out.again = [people.of('member:ada').name, people.of('member:bo').name];
fs.rmSync('/data/core/people.json');
people = make();
out.rebuilt = [people.of('member:bo').name, people.of('member:cy').name, people.of('member:ada').name];
writeFileSync('/data/core/people.json', '{broken');
out.broken = code(make).slice(0, 8);
// a forked node, as the speech host is
writeFileSync('/tmp/child.mjs', 'process.send(process.getuid()); process.exit(0);');
people = new People({ file: '/data/core/p2.json', membersDir: M, botsRoot: '/workspace', coreDirs: ['/data/core'], shared: userIds('labib') });
out.forked = await new Promise((r) => { const c = fork('/tmp/child.mjs', [], { env: as('ada').env }); c.on('message', (m) => r(String(m))); c.on('error', () => r('error')); });
console.log('PROBE ' + JSON.stringify(out));
`;

const RUN = `set -e
apt-get update -qq >/dev/null && apt-get install -y -qq --no-install-recommends acl gcc libc6-dev >/dev/null
userdel -r node 2>/dev/null || true
useradd -u 1000 -d /data/home -s /bin/bash labib && useradd -r -M -d /data/core -s /usr/sbin/nologin labib-core
sed -n '/^step "a company/,/^done/p' /t/setup.sh | sed 's/^step.*//' > /tmp/people.sh && bash -e /tmp/people.sh
mkdir -p /data/core /data/workspace && ln -s /data/workspace /workspace && echo top-secret > /data/core/secret && chmod 0644 /data/core/secret
NOACL
/t/labib-computer prepare
cp /t/probe.mjs /t/all.mjs /data/home/.labib/ && chmod 0644 /data/home/.labib/*.mjs
cd /data/home/.labib && /t/labib-computer as-core node /data/home/.labib/probe.mjs
rm -f /data/core/.share-group-v1; /t/labib-computer prepare
echo "AFTER $(stat -c '%U:%G:%a' /data/workspace/bo /data/home/.labib/members/bo/home /data/workspace/bo/m | tr '\\n' ' ')"
`;

describe.skipIf(!ON)('a company\'s people, each a user of their own, in Docker', () => {
  const all = ON ? mkdtempSync(join(homedir(), '.labib-people-e2e-')) : '';
  afterAll(() => { if (all) rmSync(all, { recursive: true, force: true }); });

  // with ACLs on /data, and without (a gVisor volume has none)
  it.concurrent.each([['acl', ''], ['group', 'rm -f /usr/bin/setfacl']])('keeps each person\'s agents out of the others\' work, sign-ins and programs (%s)', async (mode, noAcl) => {
    const dir = join(all, mode);
    mkdirSync(dir);
    writeFileSync(join(dir, 'entry.ts'), `export * from ${JSON.stringify(join(here, 'src/people.ts'))};\nexport * from ${JSON.stringify(join(here, 'src/agentUser.ts'))};\n`);
    await build({ entryPoints: [join(dir, 'entry.ts')], bundle: true, platform: 'node', format: 'esm', target: 'node22', outfile: join(dir, 'all.mjs'), logLevel: 'error' });
    writeFileSync(join(dir, 'probe.mjs'), PROBE);
    writeFileSync(join(dir, 'run.sh'), RUN.replace('NOACL', noAcl));
    for (const f of ['labib-computer', 'setup.sh']) copyFileSync(join(here, '../../labib/images/computer', f), join(dir, f));
    const text = (await promisify(execFile)('docker', ['run', '--rm', '-v', `${dir}:/t:ro`, IMAGE, 'bash', '/t/run.sh'], { encoding: 'utf8', timeout: 280_000 })).stdout;
    const out = JSON.parse(/PROBE (.*)/.exec(text)?.[1] ?? '{}');
    if (process.env.LABIB_DEBUG) console.log(JSON.stringify(out, null, 1), text.split('\n').slice(-3).join('\n'));
    expect(out).toMatchObject({
      nobodyYet: false, kept: [[true, true], [true, true], [false, false]],
      who: ['labib-p000\nlabib-p000', '4001'], caps: 'CapEff:\t0000000000000000',
      own: expect.stringMatching(/^ada-work\nada-token600\n600\n6[46]0$/), // the group is the person's own
      env: '0\nlabib-p000 /tmp/labib-p000\nlabib-p000 700',
      changesCores: 'yes', handedOver: 'yes', shared: [true, true],
      environ: ['no', 'ADA_KEY=sk-ada', 'no'], evilBuilt: true,
      may: { own: true, other: false, otherNew: false, ownNew: true, core: false, passwd: true, passwdWrite: false },
      moved: ['ada-work\nmore\nyes', 'no'], again: ['labib-p000', 'labib-p001'], rebuilt: ['labib-p001', 'labib-p002', 'labib-p000'], forked: '4000',
      shutAgain: [true, '2770', 'no'], trapLeft: 4001, adaUntouched: 'ada-work\nmore\n',
    });
    expect([...new Set(Object.values(out.other))]).toEqual(['no']);
    expect(out.badKey).toMatch(/does not know/);
    expect(out.noKey).toMatch(/without saying whose/);
    expect(out.preloadRan).toEqual(['4001']);
    expect(out.broken).not.toBe('ok');
    const { mine, host, adaDirect, coreDirect, missing, unlink, workOwn, ...led } = out.links;
    expect({ mine, host, adaDirect, coreDirect, missing, unlink, workOwn }).toEqual({ workOwn: 'ok', mine: 'ok', host: 'ok', adaDirect: 'ok', coreDirect: 'ok', missing: 'ENOENT', unlink: 'ok' });
    expect(Object.entries(led).filter(([, v]) => v !== 'EACCES')).toEqual([]);
    expect(text).toMatch(/AFTER labib-p001:labib-p001:2770 labib-p001:labib-p001:2770 labib-p001:labib-p001:6[46]0/);
  }, 300_000);
});

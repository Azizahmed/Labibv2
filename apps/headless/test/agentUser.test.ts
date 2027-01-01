import { describe, expect, it } from 'vitest';
import { parseConfig } from '../src/config';
import { constants, type Stats } from 'node:fs';
import { SETPRIV, accessWithOverride, asUser, forkAsUser, hasDacOverride, resolveNetLeases, resolvePeople, setprivArgs, shellAsUser, userIds } from '../src/agentUser';

const PRE = setprivArgs('labib');

describe('running every child as the agents\' user', () => {
  it('starts a program through setpriv: the user, its groups, no capabilities, no new privileges', () => {
    expect(PRE).toEqual(['--reuid=labib', '--regid=labib', '--init-groups', '--inh-caps=-all', '--ambient-caps=-all', '--no-new-privs', '--']);
    expect(asUser('labib', 'claude', ['--version'], { cwd: '/w' })).toEqual({ file: SETPRIV, args: [...PRE, 'claude', '--version'], options: { cwd: '/w' } });
    expect(asUser('labib', 'git', [])).toEqual({ file: SETPRIV, args: [...PRE, 'git'], options: undefined });
  });

  it('runs a shell line (spawn with shell, exec) through the shell under setpriv, not setpriv under a shell', () => {
    expect(asUser('labib', 'echo', ['a', 'b'], { shell: true })).toEqual({ file: SETPRIV, args: [...PRE, '/bin/sh', '-c', 'echo a b'], options: { shell: false } });
    expect(asUser('labib', 'echo a', [], { shell: '/bin/bash' }).args).toEqual([...PRE, '/bin/bash', '-c', 'echo a']);
    expect(shellAsUser('labib', 'ls | wc -l', { cwd: '/w', shell: '/bin/bash' })).toEqual({ file: SETPRIV, args: [...PRE, '/bin/bash', '-c', 'ls | wc -l'], options: { cwd: '/w' } });
    expect(shellAsUser('labib', 'true').args).toEqual([...PRE, '/bin/sh', '-c', 'true']);
  });

  it('forks node through setpriv, keeping the caller\'s node flags', () => {
    expect(forkAsUser('labib', { env: {} }, '/usr/bin/node', ['--no-warnings'])).toEqual({ env: {}, execPath: SETPRIV, execArgv: [...PRE, '/usr/bin/node', '--no-warnings'] });
    expect(forkAsUser('labib', { execPath: '/opt/node', execArgv: [] }, '/usr/bin/node', ['--x'])).toMatchObject({ execPath: SETPRIV, execArgv: [...PRE, '/opt/node'] });
  });

  it('keeps what the program loader reads out of setpriv, and gives it to the program after the drop', () => {
    const env = { PATH: '/bin', LD_PRELOAD: '/workspace/x.so', LD_LIBRARY_PATH: '/w', GLIBC_TUNABLES: 't', LANG: 'C' };
    const give = ['/usr/bin/env', 'LD_PRELOAD=/workspace/x.so', 'LD_LIBRARY_PATH=/w', 'GLIBC_TUNABLES=t'];
    const rest = { PATH: '/bin', LANG: 'C' };
    expect(asUser('labib', 'git', ['status'], { env })).toEqual({ file: SETPRIV, args: [...PRE, ...give, 'git', 'status'], options: { env: rest } });
    expect(asUser('labib', 'git status', [], { env, shell: true })).toEqual({ file: SETPRIV, args: [...PRE, ...give, '/bin/sh', '-c', 'git status'], options: { env: rest, shell: false } });
    expect(shellAsUser('labib', 'ls', { env })).toEqual({ file: SETPRIV, args: [...PRE, ...give, '/bin/sh', '-c', 'ls'], options: { env: rest } });
    expect(forkAsUser('labib', { env }, '/usr/bin/node', [])).toEqual({ env: rest, execPath: SETPRIV, execArgv: [...PRE, ...give, '/usr/bin/node'] });
  });

  it('runs a program with a person\'s secret as that person, with nothing of the secret left, and refuses one it can\'t place', () => {
    const who = { name: 'labib-p003', uid: 4003, gid: 4003, tmp: '/tmp/labib-p003' };
    const sh = ['/bin/sh', '-c', 'umask 077; exec "$@"', 'sh'];
    resolvePeople({ byKey: (k) => (k === 'ada' ? who : undefined), homes: '/data/home/.labib/members' });
    try {
      const env = { HOME: '/data/home/.labib/members/ada/home', DISPLAY: ':1', DBUS_SESSION_BUS_ADDRESS: 'x', USER: 'labib', LABIB_RUN_AS: 'ada' };
      const as = { HOME: env.HOME, USER: 'labib-p003', LOGNAME: 'labib-p003', TMPDIR: who.tmp, XDG_RUNTIME_DIR: who.tmp };
      expect(asUser('labib', 'opencode', ['acp'], { env, cwd: '/w' })).toEqual({ file: SETPRIV, args: [...setprivArgs('labib-p003'), ...sh, 'opencode', 'acp'], options: { cwd: '/w', env: as } });
      expect(shellAsUser('labib', 'id', { env })).toEqual({ file: SETPRIV, args: [...setprivArgs('labib-p003'), ...sh, '/bin/sh', '-c', 'id'], options: { env: as } });
      expect(forkAsUser('labib', { env }, '/n', [])).toEqual({ env: as, execPath: SETPRIV, execArgv: [...setprivArgs('labib-p003'), ...sh, '/n'] });
      // an agent session's network group stays the primary one
      resolveNetLeases((k) => (k === 'lease' ? 'labib-n07' : undefined));
      expect(asUser('labib', 'id', [], { env: { ...env, LABIB_NET_LEASE: 'lease' } })).toEqual({ file: SETPRIV, args: [...setprivArgs('labib-p003', 'labib-n07'), ...sh, 'id'], options: { env: as } });
      for (const key of ['', 'bo', 'labib-p003']) expect(() => asUser('labib', 'id', [], { env: { LABIB_RUN_AS: key } })).toThrow(/does not know/);
      expect(() => asUser('labib', 'id', [], { env: { HOME: env.HOME } })).toThrow(/without saying whose/);
      expect(asUser('labib', 'id', [], { env: { HOME: '/data/home' } }).args).toEqual([...PRE, 'id']);
    } finally { resolvePeople(undefined); resolveNetLeases(undefined); }
    expect(() => asUser('labib', 'id', [], { env: { LABIB_RUN_AS: 'ada' } })).toThrow(/does not know/);
  });

  it('refuses a call that picks its own uid or gid', () => {
    expect(() => asUser('labib', 'id', [], { uid: 0 })).toThrow(/uid or gid/);
    expect(() => shellAsUser('labib', 'id', { gid: 0 })).toThrow(/uid or gid/);
  });

  it('reads the user\'s ids from /etc/passwd', () => {
    expect(userIds('labib', 'root:x:0:0::/root:/bin/bash\nlabib:x:1000:1000::/data/home:/bin/bash\n')).toEqual({ uid: 1000, gid: 1000 });
    expect(() => userIds('nobody-here', 'root:x:0:0::/root:/bin/bash\n')).toThrow(/no user/);
  });

  it('takes the agents\' folder and user from the environment the image sets', () => {
    const env = { LABIB_CLOUD_CONTROL_TOKEN: 'a-control-token-of-sixteen-plus', HOME: '/data/home' };
    const args = ['--data', '/data/core/.labib', '--bots', '/workspace'];
    expect(parseConfig(args, env, '/x')).toMatchObject({ agentDir: '/data/core/.labib' });
    expect(parseConfig(args, env, '/x').agentUser).toBeUndefined();
    expect(parseConfig([...args, '--agents', '/data/home/.labib'], { ...env, LABIB_AGENT_USER: 'labib' }, '/x')).toMatchObject({ agentDir: '/data/home/.labib', agentUser: 'labib' });
    expect(() => parseConfig(args, { ...env, LABIB_AGENT_USER: 'x y' }, '/x')).toThrow(/user name/);
  });

  it('answers access the way dac_override does: read and write always, run with an execute bit or a folder', () => {
    const st = (mode: number, dir = false) => () => ({ mode, isDirectory: () => dir }) as unknown as Stats;
    expect(() => accessWithOverride(st(0o600), '/f', constants.R_OK | constants.W_OK)).not.toThrow();
    expect(() => accessWithOverride(st(0o700), '/f', constants.X_OK)).not.toThrow();
    expect(() => accessWithOverride(st(0o700, true), '/d', constants.X_OK)).not.toThrow();
    expect(() => accessWithOverride(st(0o600), '/f', constants.X_OK)).toThrow(/EACCES/);
    expect(() => accessWithOverride(() => { throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); }, '/none')).toThrow(/ENOENT/);
    expect(hasDacOverride('CapEff:\t00000000000000eb\n')).toBe(true);
    expect(hasDacOverride('CapEff:\t0000000000000000\n')).toBe(false);
  });
});

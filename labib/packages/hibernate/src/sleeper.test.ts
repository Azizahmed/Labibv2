import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { launchOf, locateSleeper, portFree, restPlaces, sleeperEnv, stepAside, writePrivate } from './sleeper';

const dirs: string[] = [];
const temp = (): string => { const d = mkdtempSync(join(tmpdir(), 'rest-')); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

describe('where things go', () => {
  it('keeps the files in <dataDir>/hibernate, and the socket short enough for a Unix socket', () => {
    const p = restPlaces('/home/a/.config/Labib', {});
    expect(p).toMatchObject({ stateDir: '/home/a/.config/Labib/hibernate', socket: '/home/a/.config/Labib/hibernate/sleeper.sock', plan: '/home/a/.config/Labib/hibernate/wake-plan.json' });
    const long = restPlaces(`/home/a/${'x'.repeat(120)}`, { XDG_RUNTIME_DIR: '/run/user/1000' });
    expect(long.socket).toMatch(/^\/run\/user\/1000\/labib-sleeper-[0-9a-f]{12}\.sock$/);
  });

  it('finds the sleeper in the package, by LABIB_SLEEPER, and only on Linux', () => {
    const seen = new Set(['/opt/Labib/resources/lib/labib/labib-sleeper']);
    expect(locateSleeper({ env: {}, resourcesPath: '/opt/Labib/resources', execPath: '/opt/Labib/labib', platform: 'linux', exists: (p) => seen.has(p) })).toBe('/opt/Labib/resources/lib/labib/labib-sleeper');
    expect(locateSleeper({ env: { LABIB_SLEEPER: '/x/s' }, platform: 'linux', exists: (p) => p === '/x/s' })).toBe('/x/s');
    expect(locateSleeper({ env: { LABIB_SLEEPER: '/x/s' }, platform: 'darwin', exists: () => true })).toBeUndefined();
  });
});

describe('starting Labib again', () => {
  it('starts an AppImage by its file, never by its mount, and always hidden', () => {
    expect(launchOf({ env: { APPIMAGE: '/home/a/Labib.AppImage', APPDIR: '/tmp/.mount_LabibX' }, execPath: '/tmp/.mount_LabibX/labib', packaged: true, appPath: '/tmp/.mount_LabibX/resources/app.asar', home: '/home/a' }))
      .toEqual({ command: '/home/a/Labib.AppImage', args: ['--hidden'], cwd: '/home/a' });
    expect(launchOf({ env: {}, execPath: '/opt/Labib/labib', packaged: true, appPath: '', home: '/h' }).command).toBe('/opt/Labib/labib');
    expect(launchOf({ env: {}, execPath: '/r/node_modules/electron/dist/electron', packaged: false, appPath: '/r/apps/desktop', home: '/h' }).args).toEqual(['/r/apps/desktop', '--hidden']);
  });

  it('gives the sleeper an environment without the AppImage mount', () => {
    const env = sleeperEnv({
      APPDIR: '/tmp/.mount_LabibX', APPIMAGE: '/a/Labib.AppImage', ARGV0: 'Labib', OWD: '/w', HOME: '/home/a',
      PATH: '/tmp/.mount_LabibX/usr/bin:/usr/bin', LD_LIBRARY_PATH: '/tmp/.mount_LabibX/usr/lib', APPUBOT_DATA_DIR: '/d',
      ORIGINAL_XDG_CURRENT_DESKTOP: 'ubuntu:GNOME', XDG_CURRENT_DESKTOP: 'Unity',
    });
    expect(env).toEqual({ HOME: '/home/a', PATH: '/usr/bin', APPUBOT_DATA_DIR: '/d', XDG_CURRENT_DESKTOP: 'ubuntu:GNOME' });
  });

  it('writes private files', () => {
    const f = join(temp(), 'a', 'plan.json');
    writePrivate(f, '{}');
    expect(statSync(f).mode & 0o777).toBe(0o600);
  });
});

describe('stepAside', () => {
  it('removes what a sleeper that is gone left behind', async () => {
    const p = restPlaces(temp(), {});
    writePrivate(p.lock, JSON.stringify({ pid: 2 ** 22 + 12345, socket: p.socket, port: 1 }));
    writePrivate(p.plan, '{"secret":true}');
    const r = await stepAside(p);
    expect(r).toEqual({ stopped: false, stale: true });
    expect(existsSync(p.lock) || existsSync(p.plan)).toBe(false);
  });

  it('reads why it woke Labib', async () => {
    const p = restPlaces(temp(), {});
    writePrivate(p.woke, JSON.stringify({ reason: 'a routine is due', at: 1 }));
    expect(await stepAside(p)).toEqual({ stopped: false, stale: false, woke: 'a routine is due' });
    expect(existsSync(p.woke)).toBe(false);
  });

  // the real sleeper, when it is built (labib/vmd: cargo build -p labib-sleeper)
  const built = [resolve(__dirname, '../../../vmd/target/debug/labib-sleeper'), resolve(__dirname, '../../../vmd/target/release/labib-sleeper')].find((f) => existsSync(f));
  it.skipIf(!built)('asks a running sleeper to exit and waits until its port is free', async () => {
    const dir = temp();
    const p = restPlaces(dir, {});
    const port = await new Promise<number>((r) => { const s = createServer().listen(0, () => { const a = s.address() as { port: number }; s.close(() => r(a.port)); }); });
    writePrivate(p.plan, JSON.stringify({ version: 1, stateDir: p.stateDir, controlSocket: p.socket, logFile: join(dir, 'log'), launch: { command: '/bin/sh', args: ['-c', `touch ${join(dir, 'launched')}`] }, gateway: { port, allow: 'loopback', bindWaitMs: 0 } }));
    const child = spawn(built!, ['--plan', p.plan], { stdio: 'ignore' });
    const end = Date.now() + 5000;
    while ((!existsSync(p.lock) || (await portFree(port))) && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
    expect(await portFree(port)).toBe(false);
    const r = await stepAside(p);
    expect(r.stopped).toBe(true);
    expect(await portFree(port)).toBe(true);
    expect(existsSync(join(dir, 'launched'))).toBe(false);
    expect(existsSync(p.lock) || existsSync(p.socket) || existsSync(p.plan)).toBe(false);
    expect(readFileSync(join(dir, 'log'), 'utf8')).toMatch(/ending: Labib was started again/);
    child.kill();
  });
});

describe('the sleeper file', () => {
  it('a missing one makes nothing rest', () => {
    writeFileSync(join(temp(), 'x'), '');
    expect(locateSleeper({ env: {}, resourcesPath: '/nope', execPath: '/nope/x', platform: 'linux' })).toBeUndefined();
  });
});

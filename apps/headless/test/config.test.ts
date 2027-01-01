import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ConfigError, parseConfig } from '../src/config';
import { SECRET_ENV, applyEnvironment, takeEnvFile } from '../src/env';
import { LocaleState, posixLocale } from '../src/locale';

const TOKEN = 'a-control-token-of-sixteen-plus';
const ARGS = ['--data', '/home/labib/.labib', '--bots', '/workspace'];
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

describe('the configuration', () => {
  it('reads the folders from the command line the image starts it with and the rest from the environment the backend made', () => {
    const c = parseConfig(ARGS, {
      LABIB_CLOUD_CONTROL_TOKEN: TOKEN, LABIB_CLOUD_BACKEND_URL: 'https://run.labib.bot/', LABIB_CLOUD_BACKEND_TOKEN: 'bk_cmp_1.abc', LABIB_CLOUD_PORT: '3000', HOME: '/home/labib',
    }, '/opt/labib/headless/lib');
    expect(c).toMatchObject({
      dataDir: '/home/labib/.labib', systemDir: '/home/labib/.labib-system', botsRoot: '/workspace', filesDir: '/home/labib/.labib/files', logsDir: '/home/labib/.labib/logs', home: '/home/labib',
      port: 3000, controlToken: TOKEN, backendUrl: 'https://run.labib.bot', backendToken: 'bk_cmp_1.abc',
      display: ':1', vncPort: 5901, maxLiveSessions: 3, revision: 1, heartbeatMs: 60_000, wakeReason: 'boot', quiet: false, publicUrl: '',
    });
    expect(c.bridgePath).toMatch(/bridge\.mjs$/);
  });

  it('follows the display Xvnc serves, and takes the optional settings', () => {
    const c = parseConfig([...ARGS, '--port', '4000', '--system', '/var/lib/labib', '--quiet'], {
      LABIB_CLOUD_CONTROL_TOKEN: TOKEN, LABIB_DISPLAY: ':3', LABIB_MAX_SESSIONS: '5', LABIB_IMAGE_REVISION: '7', LABIB_WAKE_REASON: 'telegram', LABIB_CLOUD_PUBLIC_URL: 'https://x.sandbox.cranl.net/', LABIB_HOST_NAME: 'Labib of Aziz',
    }, '/x');
    expect(c).toMatchObject({ port: 4000, systemDir: '/var/lib/labib', display: ':3', vncPort: 5903, maxLiveSessions: 5, revision: 7, wakeReason: 'telegram', publicUrl: 'https://x.sandbox.cranl.net', hostName: 'Labib of Aziz', quiet: true });
  });

  it('takes the screen’s private doors when the image names them, and none otherwise', () => {
    const env = { LABIB_CLOUD_CONTROL_TOKEN: TOKEN };
    expect(parseConfig(ARGS, { ...env, LABIB_VNC_SOCKET: '/run/labib/vnc.sock', LABIB_SCREEN_KEY_FILE: '/run/labib/screen.key' }, '/x')).toMatchObject({ vncSocket: '/run/labib/vnc.sock', screenKeyFile: '/run/labib/screen.key' });
    const plain = parseConfig(ARGS, env, '/x');
    expect(plain.vncSocket).toBeUndefined();
    expect(plain.screenKeyFile).toBeUndefined();
  });

  it('refuses a start it cannot do: no folders, no or a weak control token, a port or address that is not one', () => {
    const env = { LABIB_CLOUD_CONTROL_TOKEN: TOKEN };
    expect(() => parseConfig(['--bots', '/w'], env, '/x')).toThrow(/--data/);
    expect(() => parseConfig(['--data', '/d'], env, '/x')).toThrow(/--bots/);
    expect(() => parseConfig(ARGS, {}, '/x')).toThrow(/CONTROL_TOKEN/);
    expect(() => parseConfig(ARGS, { LABIB_CLOUD_CONTROL_TOKEN: 'short' }, '/x')).toThrow(ConfigError);
    expect(() => parseConfig(ARGS, { ...env, LABIB_CLOUD_PORT: 'abc' }, '/x')).toThrow(/LABIB_CLOUD_PORT/);
    expect(() => parseConfig(ARGS, { ...env, LABIB_CLOUD_PORT: '0' }, '/x')).toThrow(/at least 1/);
    expect(() => parseConfig(ARGS, { ...env, LABIB_CLOUD_BACKEND_URL: 'ftp://x' }, '/x')).toThrow(/http/);
    expect(() => parseConfig(['--data'], env, '/x')).toThrow(/needs a value/);
  });
});

describe('the environment', () => {
  it('puts ~/.local/bin first on PATH once, points npm at ~/.local, names the display, and takes the backend’s tokens out', () => {
    const home = mkdtempSync(join(tmpdir(), 'labib-env-'));
    dirs.push(home);
    const cfg = parseConfig(ARGS, { LABIB_CLOUD_CONTROL_TOKEN: TOKEN, HOME: home }, '/x');
    const env: NodeJS.ProcessEnv = { PATH: `/usr/bin${delimiter}${join(home, '.local', 'bin')}`, LABIB_CLOUD_CONTROL_TOKEN: TOKEN, LABIB_CLOUD_BACKEND_TOKEN: 'bk' };
    applyEnvironment(cfg, env);
    expect(env.PATH).toBe([join(home, '.local', 'bin'), '/usr/bin'].join(delimiter));
    expect(env.NPM_CONFIG_PREFIX).toBe(join(home, '.local'));
    expect(env.DISPLAY).toBe(':1');
    expect(env.HOME).toBe(home);
    for (const k of SECRET_ENV) expect(env[k]).toBeUndefined();
    // a prefix or display already set is the image's choice
    const set: NodeJS.ProcessEnv = { NPM_CONFIG_PREFIX: '/opt/npm', DISPLAY: ':9' };
    applyEnvironment(cfg, set);
    expect(set).toMatchObject({ NPM_CONFIG_PREFIX: '/opt/npm', DISPLAY: ':9' });
  });
});

describe('the environment file', () => {
  it('is read once, deleted, and fills only what the environment does not already say', () => {
    const dir = mkdtempSync(join(tmpdir(), 'labib-envfile-'));
    dirs.push(dir);
    const file = join(dir, 'headless.env');
    writeFileSync(file, 'LABIB_CLOUD_CONTROL_TOKEN=abc=def==\nLABIB_CLOUD_PORT=3000\nLABIB_CLOUD_BACKEND_URL=https://api.labib.test\nPATH=/evil\nnot a line\nlabib_lower=1\n');
    const env: NodeJS.ProcessEnv = { LABIB_ENV_FILE: file, LABIB_CLOUD_PORT: '4000' };
    expect(takeEnvFile(env)).toBe(2);
    expect(env).toEqual({ LABIB_CLOUD_PORT: '4000', LABIB_CLOUD_CONTROL_TOKEN: 'abc=def==', LABIB_CLOUD_BACKEND_URL: 'https://api.labib.test' });
    expect(existsSync(file)).toBe(false);
    // nothing to take, or a file that is gone: no change, no error
    expect(takeEnvFile({})).toBe(0);
    expect(takeEnvFile({ LABIB_ENV_FILE: join(dir, 'gone') })).toBe(0);
  });
});

describe('the owner’s locale', () => {
  it('makes a POSIX locale of a language tag', () => {
    expect(posixLocale('ar-SA')).toBe('ar_SA.UTF-8');
    expect(posixLocale('en-GB')).toBe('en_GB.UTF-8');
    expect(posixLocale('ar')).toBe('ar_SA.UTF-8');
    expect(posixLocale('en')).toBe('en_US.UTF-8');
    expect(posixLocale('zh-Hans-CN')).toBe('zh_CN.UTF-8');
  });

  it('sets TZ and LANG where it is told to, keeps them, and refuses an unknown zone without changing anything', () => {
    const dir = mkdtempSync(join(tmpdir(), 'labib-locale-'));
    dirs.push(dir);
    const env: NodeJS.ProcessEnv = {};
    const l = new LocaleState(dir, env);
    expect(l.get()).toEqual({ timeZone: 'UTC', locale: 'en-US' });
    l.apply();
    expect(env).toMatchObject({ TZ: 'UTC', LANG: 'en_US.UTF-8' });
    l.set({ timeZone: 'Asia/Riyadh', locale: 'ar-SA' });
    // programs stay in English for an Arabic speaker: in ar_SA they print Arabic-Indic digits and dates
    expect(env).toMatchObject({ TZ: 'Asia/Riyadh', LANG: 'en_US.UTF-8', LANGUAGE: 'en_US' });
    expect(() => l.set({ timeZone: 'Nowhere/Land' })).toThrow(/time zone/);
    expect(env.TZ).toBe('Asia/Riyadh');
    // the next start reads it back
    expect(new LocaleState(dir, {}).get()).toEqual({ timeZone: 'Asia/Riyadh', locale: 'ar-SA' });
  });
});

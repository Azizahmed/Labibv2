import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildBridgeServer,
  defaultBridgeLauncher,
  findSystemNode,
  parseNodeMajor,
  resetBridgeLauncherForTest,
  type BridgeOptions,
} from './bridgeEnv';

const baseBridgeOptions: BridgeOptions = {
  bridgePath: '/app/resources/bridge/bridge.mjs',
  port: 7890,
  token: 'tok-123',
  threadId: 'thread-1',
  botId: 'bot-1',
  botName: 'Labib',
  computerUse: true,
};

afterEach(() => {
  resetBridgeLauncherForTest();
});

describe('parseNodeMajor', () => {
  it('parses standard and prerelease node -v outputs', () => {
    expect(parseNodeMajor('v20.0.0\n')).toBe(20);
    expect(parseNodeMajor('v22.22.1\r\n')).toBe(22);
    expect(parseNodeMajor('v24.1.0-rc.1')).toBe(24);
    expect(parseNodeMajor('18.19.0')).toBe(18);
  });

  it('returns undefined for empty or non-version output', () => {
    expect(parseNodeMajor('')).toBeUndefined();
    expect(parseNodeMajor('not-a-version')).toBeUndefined();
  });
});

describe('findSystemNode', () => {
  it('returns the resolved node path when version is >= v20', () => {
    const which = vi.fn((_name: string, dir: string) => (dir === '/usr/bin' ? '/usr/bin/node' : undefined));
    const readVersion = vi.fn(() => 'v22.22.1\n');
    const found = findSystemNode({
      platform: 'linux',
      env: { PATH: '/usr/bin' },
      execPath: '/opt/labib/labib',
      extraDirs: [],
      which,
      readVersion,
    });
    expect(found).toBe('/usr/bin/node');
    expect(readVersion).toHaveBeenCalledWith('/usr/bin/node');
  });

  it('rejects node < v20 and continues searching later PATH entries', () => {
    const which = vi.fn((_name: string, dir: string) => `${dir}/node`);
    const readVersion = vi.fn((p: string) => (p === '/old/bin/node' ? 'v18.20.4\n' : 'v20.11.0\n'));
    const found = findSystemNode({
      platform: 'linux',
      env: { PATH: '/old/bin:/new/bin' },
      execPath: '/opt/labib/labib',
      extraDirs: [],
      which,
      readVersion,
    });
    expect(found).toBe('/new/bin/node');
    expect(readVersion).toHaveBeenCalledTimes(2);
  });

  it('returns undefined when node is missing, fails to execute, or is < v20', () => {
    expect(findSystemNode({
      platform: 'linux',
      env: { PATH: '/empty' },
      execPath: '/opt/labib/labib',
      extraDirs: [],
      which: () => undefined,
      readVersion: () => 'v22.0.0',
    })).toBeUndefined();

    expect(findSystemNode({
      platform: 'linux',
      env: { PATH: '/usr/bin' },
      execPath: '/opt/labib/labib',
      extraDirs: [],
      which: () => '/usr/bin/node',
      readVersion: () => { throw new Error('ENOENT'); },
    })).toBeUndefined();

    expect(findSystemNode({
      platform: 'linux',
      env: { PATH: '/usr/bin' },
      execPath: '/opt/labib/labib',
      extraDirs: [],
      which: () => '/usr/bin/node',
      readVersion: () => 'v19.9.0\n',
    })).toBeUndefined();
  });

  it('skips candidates that match execPath', () => {
    const readVersion = vi.fn(() => 'v22.0.0\n');
    const found = findSystemNode({
      platform: 'linux',
      env: { PATH: '/opt/labib' },
      execPath: '/opt/labib/node',
      extraDirs: [],
      which: () => '/opt/labib/node',
      readVersion,
    });
    expect(found).toBeUndefined();
    expect(readVersion).not.toHaveBeenCalled();
  });
});

describe('defaultBridgeLauncher', () => {
  it('uses system node >= v20 under Electron without ELECTRON_RUN_AS_NODE', () => {
    const findNode = vi.fn(() => '/usr/bin/node');
    resetBridgeLauncherForTest({
      isElectron: () => true,
      execPath: () => '/opt/labib/labib',
      env: () => ({ PATH: '/usr/bin' }),
      findNode,
    });

    const first = defaultBridgeLauncher();
    const second = defaultBridgeLauncher();
    expect(first).toEqual({ command: '/usr/bin/node', env: {} });
    expect(first.env).not.toHaveProperty('ELECTRON_RUN_AS_NODE');
    expect(second).toEqual({ command: '/usr/bin/node', env: {} });
    // Lazily cached: probed once.
    expect(findNode).toHaveBeenCalledTimes(1);
  });

  it('falls back to Electron with ELECTRON_RUN_AS_NODE=1 when system node is missing', () => {
    const findNode = vi.fn(() => undefined);
    resetBridgeLauncherForTest({
      isElectron: () => true,
      execPath: () => '/opt/labib/labib',
      env: () => ({}),
      findNode,
    });

    expect(defaultBridgeLauncher()).toEqual({
      command: '/opt/labib/labib',
      env: { ELECTRON_RUN_AS_NODE: '1' },
    });
    // Miss is cached too so we do not re-probe every session.
    expect(defaultBridgeLauncher()).toEqual({
      command: '/opt/labib/labib',
      env: { ELECTRON_RUN_AS_NODE: '1' },
    });
    expect(findNode).toHaveBeenCalledTimes(1);
  });

  it('falls back to Electron when probing throws or finds node < v20', () => {
    resetBridgeLauncherForTest({
      isElectron: () => true,
      execPath: () => '/opt/labib/labib',
      env: () => ({}),
      findNode: () => { throw new Error('boom'); },
    });
    expect(defaultBridgeLauncher()).toEqual({
      command: '/opt/labib/labib',
      env: { ELECTRON_RUN_AS_NODE: '1' },
    });

    resetBridgeLauncherForTest({
      isElectron: () => true,
      execPath: () => '/opt/labib/labib',
      env: () => ({ PATH: '/usr/bin' }),
      findNode: () => findSystemNode({
        platform: 'linux',
        env: { PATH: '/usr/bin' },
        execPath: '/opt/labib/labib',
        extraDirs: [],
        which: () => '/usr/bin/node',
        readVersion: () => 'v18.19.0\n',
      }),
    });
    expect(defaultBridgeLauncher()).toEqual({
      command: '/opt/labib/labib',
      env: { ELECTRON_RUN_AS_NODE: '1' },
    });
  });

  it('forces Electron when APPUBOT_BRIDGE_USE_ELECTRON=1 without probing', () => {
    const findNode = vi.fn(() => '/usr/bin/node');
    resetBridgeLauncherForTest({
      isElectron: () => true,
      execPath: () => '/opt/labib/labib',
      env: () => ({ APPUBOT_BRIDGE_USE_ELECTRON: '1' }),
      findNode,
    });

    expect(defaultBridgeLauncher()).toEqual({
      command: '/opt/labib/labib',
      env: { ELECTRON_RUN_AS_NODE: '1' },
    });
    expect(findNode).not.toHaveBeenCalled();
  });

  it('returns process.execPath with empty env outside Electron without probing', () => {
    const findNode = vi.fn(() => '/other/node');
    resetBridgeLauncherForTest({
      isElectron: () => false,
      execPath: () => '/custom/node',
      env: () => ({}),
      findNode,
    });

    expect(defaultBridgeLauncher()).toEqual({ command: '/custom/node', env: {} });
    expect(findNode).not.toHaveBeenCalled();
  });
});

describe('buildBridgeServer', () => {
  it('respects explicit launcher override without probing', () => {
    const findNode = vi.fn(() => '/usr/bin/node');
    resetBridgeLauncherForTest({
      isElectron: () => true,
      execPath: () => '/opt/labib/labib',
      env: () => ({}),
      findNode,
    });

    const spec = buildBridgeServer({
      ...baseBridgeOptions,
      launcher: { command: '/explicit/node', env: { CUSTOM_FLAG: 'yes' } },
    });

    expect(spec.command).toBe('/explicit/node');
    expect(spec.args).toEqual([baseBridgeOptions.bridgePath]);
    expect(spec.env).toMatchObject({
      CUSTOM_FLAG: 'yes',
      APPUBOT_GATEWAY_URL: 'http://127.0.0.1:7890',
      APPUBOT_TOKEN: 'tok-123',
      APPUBOT_THREAD_ID: 'thread-1',
      APPUBOT_BOT_ID: 'bot-1',
      APPUBOT_BOT_NAME: 'Labib',
      APPUBOT_COMPUTER_USE: '1',
      APPUBOT_APPS: '0',
    });
    expect(spec.env).not.toHaveProperty('ELECTRON_RUN_AS_NODE');
    expect(findNode).not.toHaveBeenCalled();
  });

  it('uses defaultBridgeLauncher when o.launcher is omitted', () => {
    resetBridgeLauncherForTest({
      isElectron: () => true,
      execPath: () => '/opt/labib/labib',
      env: () => ({}),
      findNode: () => '/usr/local/bin/node',
    });

    const spec = buildBridgeServer(baseBridgeOptions);
    expect(spec.command).toBe('/usr/local/bin/node');
    expect(spec.env).not.toHaveProperty('ELECTRON_RUN_AS_NODE');
  });
});

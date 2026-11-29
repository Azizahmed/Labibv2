import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultOfficeLauncher, resetOfficeLauncherForTest } from '../src/host';

afterEach(() => {
  resetOfficeLauncherForTest();
});

describe('defaultOfficeLauncher', () => {
  it('uses system node >= v20 under Electron without ELECTRON_RUN_AS_NODE and caches the probe', () => {
    const findNode = vi.fn(() => '/usr/bin/node');
    resetOfficeLauncherForTest({
      isElectron: () => true,
      execPath: () => '/opt/labib/labib',
      env: () => ({ PATH: '/usr/bin' }),
      findNode,
    });

    expect(defaultOfficeLauncher()).toEqual({ command: '/usr/bin/node', env: {} });
    expect(defaultOfficeLauncher()).toEqual({ command: '/usr/bin/node', env: {} });
    expect(findNode).toHaveBeenCalledTimes(1);
  });

  it('falls back to Electron with ELECTRON_RUN_AS_NODE=1 when system node is missing or fails', () => {
    const findNode = vi.fn(() => undefined);
    resetOfficeLauncherForTest({
      isElectron: () => true,
      execPath: () => '/opt/labib/labib',
      env: () => ({}),
      findNode,
    });

    expect(defaultOfficeLauncher()).toEqual({ command: '/opt/labib/labib', env: { ELECTRON_RUN_AS_NODE: '1' } });
    expect(defaultOfficeLauncher()).toEqual({ command: '/opt/labib/labib', env: { ELECTRON_RUN_AS_NODE: '1' } });
    expect(findNode).toHaveBeenCalledTimes(1);

    resetOfficeLauncherForTest({
      isElectron: () => true,
      execPath: () => '/opt/labib/labib',
      env: () => ({}),
      findNode: () => { throw new Error('probe failed'); },
    });
    expect(defaultOfficeLauncher()).toEqual({ command: '/opt/labib/labib', env: { ELECTRON_RUN_AS_NODE: '1' } });
  });

  it('respects APPUBOT_BRIDGE_USE_ELECTRON=1 and non-Electron environments', () => {
    const findNode = vi.fn(() => '/usr/bin/node');
    resetOfficeLauncherForTest({
      isElectron: () => true,
      execPath: () => '/opt/labib/labib',
      env: () => ({ APPUBOT_BRIDGE_USE_ELECTRON: '1' }),
      findNode,
    });
    expect(defaultOfficeLauncher()).toEqual({ command: '/opt/labib/labib', env: { ELECTRON_RUN_AS_NODE: '1' } });
    expect(findNode).not.toHaveBeenCalled();

    resetOfficeLauncherForTest({
      isElectron: () => false,
      execPath: () => '/usr/bin/node',
      env: () => ({}),
      findNode,
    });
    expect(defaultOfficeLauncher()).toEqual({ command: '/usr/bin/node', env: {} });
    expect(findNode).not.toHaveBeenCalled();
  });
});

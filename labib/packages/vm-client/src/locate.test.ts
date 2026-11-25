import { describe, expect, it } from 'vitest';
import { locateVmd, locateVz, vmdCandidates, vzCandidates } from './locate';

describe('locateVmd', () => {
  const base = { env: {}, execPath: '/opt/labib/labib', resourcesPath: '/opt/labib/resources', platform: 'linux' };

  it('looks beside the app in lib/labib, never in $PATH', () => {
    const c = vmdCandidates(base);
    expect(c).toContain('/opt/labib/resources/lib/labib/labib-vmd');
    expect(c).toContain('/opt/labib/lib/labib/labib-vmd');
    expect(c).toContain('/opt/lib/labib/labib-vmd');
    expect(c.every((p) => p.startsWith('/'))).toBe(true);
  });

  it('takes an explicit path, then LABIB_VMD, first', () => {
    const c = vmdCandidates({ ...base, binary: '/x/vmd', env: { LABIB_VMD: '/y/vmd' } });
    expect(c.slice(0, 2)).toEqual(['/x/vmd', '/y/vmd']);
  });

  it('finds the first one that exists', () => {
    expect(locateVmd({ ...base, exists: (p) => p === '/opt/labib/lib/labib/labib-vmd' })).toBe('/opt/labib/lib/labib/labib-vmd');
    expect(locateVmd({ ...base, exists: () => false })).toBeUndefined();
  });

  it('names the program .exe on Windows and falls back to a development build', () => {
    expect(vmdCandidates({ ...base, platform: 'win32' })[0]).toMatch(/labib-vmd\.exe$/);
    const dev = vmdCandidates({ ...base, devRoot: '/repo/labib/vmd' });
    expect(dev.slice(-2)).toEqual(['/repo/labib/vmd/target/release/labib-vmd', '/repo/labib/vmd/target/debug/labib-vmd']);
  });
});

describe('locateVz (the macOS helper)', () => {
  const base = { env: {}, execPath: '/Applications/Labib.app/Contents/MacOS/Labib', resourcesPath: '/Applications/Labib.app/Contents/Resources', platform: 'darwin' };

  it('looks beside the app in lib/labib on a Mac, never in $PATH', () => {
    const c = vzCandidates(base);
    expect(c).toContain('/Applications/Labib.app/Contents/Resources/lib/labib/labib-vz');
    expect(c).toContain('/Applications/Labib.app/Contents/MacOS/lib/labib/labib-vz');
    expect(c.every((p) => p.startsWith('/'))).toBe(true);
  });

  it('is empty anywhere but a Mac', () => {
    for (const platform of ['linux', 'win32']) expect(vzCandidates({ ...base, platform })).toEqual([]);
    expect(locateVz({ ...base, platform: 'linux', exists: () => true })).toBeUndefined();
  });

  it('takes LABIB_VZ first, finds the first that exists, and falls back to a development build', () => {
    expect(vzCandidates({ ...base, env: { LABIB_VZ: '/y/labib-vz' } })[0]).toBe('/y/labib-vz');
    expect(locateVz({ ...base, exists: (p) => p === '/Applications/Labib.app/Contents/MacOS/lib/labib/labib-vz' })).toBe('/Applications/Labib.app/Contents/MacOS/lib/labib/labib-vz');
    expect(locateVz({ ...base, exists: () => false })).toBeUndefined();
    const dev = vzCandidates({ ...base, devRoot: '/repo/labib/vmd' });
    expect(dev.slice(-2)).toEqual(['/repo/labib/vmd/macos/labib-vz/.build/labib-vz', '/repo/labib/vmd/macos/labib-vz/.build/release/labib-vz']);
  });
});

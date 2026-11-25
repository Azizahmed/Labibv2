import { describe, expect, it } from 'vitest';
import { locateVmd, vmdCandidates } from './locate';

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

/** The Windows taskbar showed Electron's atom for the installed Labib: a development shortcut had taken its id. */
import { describe, expect, it } from 'vitest';
import { devAppId, pinWindowsIdentity, strayShortcuts, WINDOWS_APP_ID, type WinIdentityDeps } from '../src/winIdentity';

const PROGRAMS = 'C:\\Users\\you\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs';
const EXE = 'C:\\Users\\you\\AppData\\Local\\Programs\\Labib\\Labib.exe';
const DEV = 'C:\\src\\Labibv2\\node_modules\\.pnpm\\electron@45.6.0\\node_modules\\electron\\dist\\electron.exe';
const SHORTCUTS: Record<string, { target: string; appUserModelId?: string }> = {
  'Labib.lnk': { target: EXE, appUserModelId: WINDOWS_APP_ID },
  'Electron.lnk': { target: DEV, appUserModelId: WINDOWS_APP_ID },
  'Other Electron.lnk': { target: DEV, appUserModelId: 'electron.app.Other' },
  'Notes.lnk': { target: 'C:\\Apps\\notes.exe' },
};

function deps(over: Partial<WinIdentityDeps> = {}) {
  const removed: string[] = [];
  const d: WinIdentityDeps = {
    appId: WINDOWS_APP_ID, exe: EXE, packaged: true, platform: 'win32', programsDirs: [PROGRAMS],
    list: () => [...Object.keys(SHORTCUTS), 'desktop.ini'],
    readShortcut: (p) => SHORTCUTS[p.slice(PROGRAMS.length + 1)] ?? null,
    remove: (p) => { removed.push(p); },
    log: { info: () => undefined, warn: () => undefined },
    ...over,
  };
  return { d, removed };
}

describe('Labib’s identity on the Windows taskbar', () => {
  it('a development run takes an id of its own', () => {
    expect(devAppId(WINDOWS_APP_ID, true)).toBe('sa.labib.desktop');
    expect(devAppId(WINDOWS_APP_ID, false)).toBe('sa.labib.desktop.dev');
  });

  it('picks only a shortcut with Labib’s id that starts a development electron.exe', () => {
    const found = Object.entries(SHORTCUTS).map(([n, s]) => ({ path: `${PROGRAMS}\\${n}`, ...s }));
    expect(strayShortcuts(found, WINDOWS_APP_ID, EXE).map((s) => s.path)).toEqual([`${PROGRAMS}\\Electron.lnk`]);
    // the ids and paths are compared without case, as Windows does
    expect(strayShortcuts([{ path: 'x.lnk', target: EXE.toUpperCase(), appUserModelId: 'SA.LABIB.DESKTOP' }], WINDOWS_APP_ID, EXE)).toEqual([]);
  });

  it('the installed app removes that shortcut, and only that one', () => {
    const { d, removed } = deps();
    pinWindowsIdentity(d);
    expect(removed).toEqual([`${PROGRAMS}\\Electron.lnk`]);
  });

  it('does nothing in a development run or off Windows', () => {
    for (const over of [{ packaged: false }, { platform: 'linux' as const }]) {
      const { d, removed } = deps(over);
      pinWindowsIdentity(d);
      expect(removed).toEqual([]);
    }
  });
});

/**
 * Windows shows a running app's taskbar button (and its notifications) under the Start-menu shortcut that carries the
 * app's AppUserModelID, with that shortcut's icon and name. A development run of Labib (plain `electron.exe`) once
 * took the same id, `sa.labib.desktop`, and left `Electron.lnk` beside the installer's `Labib.lnk`; Windows picked it,
 * so the installed app showed Electron's atom and the name "Electron" on the taskbar (owner, 2026-12-15).
 *
 * Here, for the installed app only: such a shortcut (Labib's id, a development `electron.exe` as its target) is
 * removed, so the id leads to `Labib.lnk` and its logo again (the window keeps following Settings › Appearance's app
 * icon, which a per-window icon would override). Development runs take an id of their own (`devAppId`).
 */
import { win32 } from 'node:path';

/** a Windows path is read by Windows' rules, wherever this runs (the tests run on Linux too) */
const { basename } = win32;

export interface ShortcutInfo { path: string; target: string; appUserModelId?: string }

/** electron-builder's `appId`, which the installer gives its Start-menu shortcut and the app gives itself */
export const WINDOWS_APP_ID = 'sa.labib.desktop';

/** the id a run takes: the installed app's own, or `.dev` after it for a development run */
export const devAppId = (appId: string, packaged: boolean): string => (packaged ? appId : `${appId}.dev`);

/**
 * Shortcuts that claim `appId` but start a development Electron (never this app's own executable): only these are
 * removed. A shortcut to `Labib.exe` (wherever it is installed), or to anything that isn't `electron.exe`, is kept.
 */
export function strayShortcuts(found: ShortcutInfo[], appId: string, exe: string): ShortcutInfo[] {
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  return found.filter((s) => !!s.appUserModelId && same(s.appUserModelId, appId)
    && same(basename(s.target), 'electron.exe') && !same(s.target, exe));
}

export interface WinIdentityDeps {
  appId: string; exe: string; packaged: boolean; platform: NodeJS.Platform;
  /** the Start menu's Programs folders (the person's own; the machine's is left alone, it needs an administrator) */
  programsDirs: string[];
  list(dir: string): string[];
  readShortcut(path: string): { target: string; appUserModelId?: string } | null;
  remove(path: string): void;
  log: { info(m: string): void; warn(m: string, d?: unknown): void };
}

export function pinWindowsIdentity(d: WinIdentityDeps): void {
  if (d.platform !== 'win32' || !d.packaged) return;
  const found: ShortcutInfo[] = [];
  for (const dir of d.programsDirs) {
    let names: string[] = [];
    try { names = d.list(dir); } catch { continue; }
    for (const n of names) {
      if (!n.toLowerCase().endsWith('.lnk')) continue;
      const path = `${dir}\\${n}`;
      try { const s = d.readShortcut(path); if (s) found.push({ path, ...s }); } catch { /* not a shortcut we can read */ }
    }
  }
  for (const s of strayShortcuts(found, d.appId, d.exe)) {
    try { d.remove(s.path); d.log.info(`windows: removed a development shortcut that took Labib's taskbar icon (${basename(s.path)})`); } catch (e) { d.log.warn('windows: could not remove a development shortcut', e instanceof Error ? e.message : String(e)); }
  }
}

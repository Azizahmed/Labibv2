/**
 * What belongs to the computer and the person rather than to one workspace, but AppuBot's core keeps in its `dataDir`:
 * the Labib account's sign-in on this computer (`cloud-account.json`, the pairing id `cloud-device.json`, the last view
 * `cloud-view.json`) and the computer's own settings (who may reach the gateway, Connect, power, resting, voice…).
 * Pairing a phone and Connect need the sign-in (`accountRequired`), so without this a phone would drop off the relay in
 * any workspace but Personal.
 *
 * Only one workspace's core runs at a time, so this state is handed over at each switch: after the old core stopped
 * (its files flushed), before the new one starts. Nothing in AppuBot's core changes. A new workspace starts from a copy
 * of the current one's settings (`seedSettings`), so it opens without onboarding and on the same agents.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const ACCOUNT_FILES = ['cloud-account.json', 'cloud-device.json', 'cloud-view.json'] as const;

/** `Settings` keys that are the computer's, handed from workspace to workspace at each switch */
export const COMPUTER_SETTINGS = [
  'theme', 'gateway', 'connect', 'computer', 'notifications', 'launchAtLogin', 'power', 'onboarded', 'cloudOnly', 'voice', 'storage', 'rest', 'usageRailOff', 'agentsPaused', 'dailyOwnRuns',
] as const;

function writeAtomic(path: string, data: string | Buffer, mode: number): void {
  const tmp = `${path}.${process.pid}.carry.tmp`;
  writeFileSync(tmp, data, { mode });
  try { renameSync(tmp, path); } catch (e) { rmSync(tmp, { force: true }); throw e; }
}

function readJson(path: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(readFileSync(path, 'utf8')) as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch { return null; }
}

/** Hands the account files and the computer's settings from one data folder to another (a switch). */
export function carryComputerState(fromDir: string, toDir: string): void {
  if (fromDir === toDir) return;
  mkdirSync(toDir, { recursive: true });
  for (const f of ACCOUNT_FILES) {
    const from = join(fromDir, f);
    const to = join(toDir, f);
    // signed out there: signed out here too
    if (!existsSync(from)) { rmSync(to, { force: true }); continue; }
    writeAtomic(to, readFileSync(from), 0o600);
  }
  const settings = readJson(join(fromDir, 'settings.json'));
  if (!settings) return;
  const target = readJson(join(toDir, 'settings.json')) ?? {};
  for (const k of COMPUTER_SETTINGS) if (k in settings) target[k] = settings[k];
  writeAtomic(join(toDir, 'settings.json'), JSON.stringify(target, null, 2), 0o644);
}

/** A new workspace's settings: a copy of the current workspace's (as the running core holds them). */
export function seedSettings(toDir: string, settings: object): void {
  mkdirSync(toDir, { recursive: true });
  writeAtomic(join(toDir, 'settings.json'), JSON.stringify(settings, null, 2), 0o644);
}

/**
 * The process environment a cloud computer's core and its agents run in. Done once, by `main.ts` (tests build their own).
 *  - `~/.local/bin` first on PATH, and npm's global prefix `~/.local`: agent CLIs are installed on demand there
 *    (`cloudInstall.ts`: "`~/.local/bin` is on the gateway's PATH (headless.ts)"), on the disk that survives sleep;
 *  - DISPLAY: computer use (Cua on X11) and the browser the agents open draw on Xvnc's display;
 *  - the backend's tokens leave the environment: the agents are children of this process and must not inherit them.
 */
import { mkdirSync, readFileSync, unlinkSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import type { HeadlessConfig } from './config';

/** names of the variables that hold what only this process may know */
export const SECRET_ENV = ['LABIB_CLOUD_CONTROL_TOKEN', 'LABIB_CLOUD_BACKEND_TOKEN'] as const;

export function agentBin(home: string): string { return join(home, '.local', 'bin'); }

export function applyEnvironment(cfg: HeadlessConfig, env: NodeJS.ProcessEnv = process.env): void {
  const bin = agentBin(cfg.home);
  try { mkdirSync(bin, { recursive: true }); } catch { /* read-only home: installs will say so */ }
  const path = (env.PATH ?? '').split(delimiter).filter(Boolean);
  env.PATH = [bin, ...path.filter((p) => p !== bin)].join(delimiter);
  env.HOME = cfg.home;
  env.NPM_CONFIG_PREFIX ??= join(cfg.home, '.local');
  env.DISPLAY ??= cfg.display;
  for (const k of SECRET_ENV) delete env[k];
}

/**
 * The variables the start script hands over in a file (`LABIB_ENV_FILE`: `KEY=VALUE` lines of `LABIB_*`, mode 0400) instead of
 * the environment: a process's own environment can be read back from /proc by every program of the same user, the agents'
 * included, and a file is read once here and deleted before any agent exists. Variables already set win. Returns how many were taken.
 */
export function takeEnvFile(env: NodeJS.ProcessEnv = process.env): number {
  const file = env.LABIB_ENV_FILE;
  if (!file) return 0;
  delete env.LABIB_ENV_FILE;
  let text: string;
  try { text = readFileSync(file, 'utf8'); } catch { return 0; }
  try { unlinkSync(file); } catch { /* the folder is the user's own: left for the next start to replace */ }
  let n = 0;
  for (const line of text.split('\n')) {
    const at = line.indexOf('=');
    const key = at > 0 ? line.slice(0, at) : '';
    if (!/^LABIB_[A-Z0-9_]+$/.test(key) || env[key] !== undefined) continue;
    env[key] = line.slice(at + 1);
    n++;
  }
  return n;
}

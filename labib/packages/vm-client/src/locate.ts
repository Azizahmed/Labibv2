/**
 * Where labib-vmd is. Packages carry it in `lib/labib/` beside the app (labib/vmd/README.md, "Packaging layout"); a
 * development tree has it in labib/vmd/target. Never from $PATH: a program found there is not the one we shipped.
 */
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

export interface LocateOptions {
  /** an explicit path (a setting, a test) */
  binary?: string;
  /** the environment; `LABIB_VMD` names the program */
  env?: Record<string, string | undefined>;
  /** the running program (`process.execPath`) */
  execPath?: string;
  /** Electron's resources folder (`process.resourcesPath`) */
  resourcesPath?: string;
  /** a checkout's labib/vmd folder, for development builds */
  devRoot?: string;
  platform?: string;
  /** replaceable in tests */
  exists?: (path: string) => boolean;
}

export const VMD_NAME = 'labib-vmd';

/** The candidate paths, best first. */
export function vmdCandidates(o: LocateOptions = {}): string[] {
  const exe = (o.platform ?? process.platform) === 'win32' ? `${VMD_NAME}.exe` : VMD_NAME;
  const env = o.env ?? process.env;
  const out: string[] = [];
  if (o.binary) out.push(o.binary);
  if (env.LABIB_VMD) out.push(env.LABIB_VMD);
  const execPath = o.execPath ?? process.execPath;
  const resources = o.resourcesPath ?? (process as { resourcesPath?: string }).resourcesPath;
  const dirs = [
    resources && join(resources, 'lib', 'labib'),
    resources && join(resources, 'labib'),
    execPath && join(dirname(execPath), 'lib', 'labib'),
    execPath && join(dirname(execPath), '..', 'lib', 'labib'),
    execPath && dirname(execPath),
  ];
  for (const d of dirs) if (d) out.push(join(d, exe));
  if (o.devRoot) for (const profile of ['release', 'debug']) out.push(join(o.devRoot, 'target', profile, exe));
  return out;
}

/** The first candidate that is a file; undefined when labib-vmd is not with this copy of Labib. */
export function locateVmd(o: LocateOptions = {}): string | undefined {
  const exists = o.exists ?? existsSync;
  return vmdCandidates(o).find((p) => exists(p));
}

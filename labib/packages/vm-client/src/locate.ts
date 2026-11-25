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

/** The macOS helper that drives Virtualization.framework (labib/vmd/macos/labib-vz); only Macs have it. */
export const VZ_NAME = 'labib-vz';

/**
 * Where `labib-vz` is, on a Mac, best first: nowhere else has one (the list is empty on other systems). labib-vmd finds it
 * by itself beside its own program; this list lets the app tell it exactly (`LABIB_VZ`), also for a development build
 * (`macos/labib-vz/.build/labib-vz` is the signed copy `build.sh` makes, `.build/release/labib-vz` the unsigned build).
 */
export function vzCandidates(o: LocateOptions = {}): string[] {
  if ((o.platform ?? process.platform) !== 'darwin') return [];
  const env = o.env ?? process.env;
  const out: string[] = [];
  if (env.LABIB_VZ) out.push(env.LABIB_VZ);
  const execPath = o.execPath ?? process.execPath;
  const resources = o.resourcesPath ?? (process as { resourcesPath?: string }).resourcesPath;
  const dirs = [
    resources && join(resources, 'lib', 'labib'),
    resources && join(resources, 'labib'),
    execPath && join(dirname(execPath), 'lib', 'labib'),
    execPath && join(dirname(execPath), '..', 'lib', 'labib'),
    execPath && dirname(execPath),
  ];
  for (const d of dirs) if (d) out.push(join(d, VZ_NAME));
  if (o.devRoot) for (const rel of [['.build', VZ_NAME], ['.build', 'release', VZ_NAME]]) out.push(join(o.devRoot, 'macos', 'labib-vz', ...rel));
  return out;
}

/** The first candidate that is a file; undefined off a Mac or when labib-vz is not with this copy of Labib. */
export function locateVz(o: LocateOptions = {}): string | undefined {
  const exists = o.exists ?? existsSync;
  return vzCandidates(o).find((p) => exists(p));
}

/** The first candidate that is a file; undefined when labib-vmd is not with this copy of Labib. */
export function locateVmd(o: LocateOptions = {}): string | undefined {
  const exists = o.exists ?? existsSync;
  return vmdCandidates(o).find((p) => exists(p));
}
